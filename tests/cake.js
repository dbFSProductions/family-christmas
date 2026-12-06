// Checks Triv Purs — the board game, in ?local mode (no internet or PeerJS server needed).
// Run: python3 -m http.server 8080 (in this folder), then node tests/cake.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const SHOTS = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 15000, step = 100) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(step); }
  return false;
}
const noWebGL = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : get.call(this, kind, ...a); };
};

(async () => {
  const browser = await chromium.launch();
  const newCtx = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await ctx.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
    return ctx;
  };
  const ctx = await newCtx();
  const page = async (c, vp) => {
    const p = await c.newPage();
    if (vp) await p.setViewportSize(vp);
    p.on('dialog', d => d.accept());
    p.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
  const join = async (c, code, names) => {
    const out = [];
    for (const name of names) {
      const p = await page(c, { width: 390, height: 760 });
      await p.goto(`${BASE}?join=${code}&local`);
      await p.fill('#nameIn', name);
      await p.click('.pbig[type=submit]');
      out.push(p);
    }
    return out;
  };

  const tv = await page(ctx);
  await tv.goto(`${BASE}?host&local&code=CAKE`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const [gran, ben, lily] = await join(ctx, 'CAKE', ['Gran', 'Ben', 'Lily']);
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 3)), '3 players join');
  const fits = await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; });
  check(fits, 'TV menu still fits with the two board-game tiles');
  await shot(tv, 'cake-tv-lobby');

  const G = (fn, arg) => tv.evaluate(fn, arg);
  const pid = n => G(n => Host.players.find(p => p.name === n).pid, n);
  const [granId, benId] = [await pid('Gran'), await pid('Ben')];
  await tv.click('[data-act=startGame][data-val=cake-quick]');
  check(await waitFor(() => G(() => Host.game.phase === 'roll')), 'the game starts with a roll');
  check(await G(id => Host.game.turnPid === id, granId), "it's Gran's turn first");
  check(await G(() => Host.players.every(p => Host.game.at(p.pid) === 'hub')), 'every piece starts in the market square');
  check(await waitFor(() => G(() => Board3D.state === 'ready'), 20000), 'the TV loads the 3D board');
  check(await waitFor(() => tv.evaluate(() => !!document.querySelector('#cbStage .board3d canvas'))), '…and its canvas is on the screen');
  check(await tv.evaluate(() => !document.querySelector('.cb-flat')), '…instead of the flat board');
  check(await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]'))), "Gran's phone shows the roll button");
  check(await gran.evaluate(() => /0 of 3/.test(document.querySelector('.pslices')?.innerText || '')), "Gran's phone shows her slices: 0 of 3");
  await shot(tv, 'cake-tv-start');

  // Gran rolls a 6: from the market square that's out along any lane to its cake-slice square (and more).
  await G(() => { Host.game.nextDice = [6]; });
  await gran.click('[data-roll]');
  check(await waitFor(() => G(() => Host.game.phase === 'choose')), 'after the roll, Gran chooses where to go');
  const opts = await G(() => Host.game.opts.map(o => o.node));
  check(opts.includes('r0') && opts.length === 6, `six places to go, one per lane, including the cake square r0 (${opts})`);
  check(await G(() => Host.game.boardState().markers.length === 6 && Host.game.boardState().focus.kind === 'frame'), 'the TV marks them A–F and zooms in on them');
  check(await G(() => Board3D.markers.children.length > 6), '…drawn on the 3D board');
  check(await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-opt]').length === 6)), "Gran's phone has 6 letters to choose from");
  check(await ben.evaluate(() => !document.querySelector('[data-opt]')), "…Ben's phone doesn't");
  await sleep(1500);
  await shot(tv, 'cake-tv-choose');
  await shot(gran, 'cake-phone-choose');

  const i0 = opts.indexOf('r0');
  await gran.click(`[data-opt="${i0}"]`);
  check(await waitFor(() => G(() => Host.game.phase === 'moving')), 'the piece moves');
  check(await waitFor(() => G(() => Host.game.phase === 'question'), 8000), '…and lands on the cake square: a question');
  check(await G(id => Host.game.at(id) === 'r0' && Host.game.q.kind === 'cake', granId), 'Gran is on r0, going for a slice');
  check(await waitFor(() => ben.evaluate(() => /Read this out to Gran/.test(document.body.innerText))), "Ben's phone has the question and answer to read out");
  check(await gran.evaluate(() => !document.querySelector('.pbig.good')), "Gran's phone has no judging buttons");
  await sleep(1400);
  await shot(tv, 'cake-tv-question');
  await shot(ben, 'cake-phone-judge');
  await ben.click('.pbig.good');
  check(await waitFor(() => G(id => Host.game.W(id).includes(Host.game.q?.cat ?? 0), granId)), 'right: Gran wins the slice');
  check(await waitFor(() => G(id => Host.game.phase === 'roll' && Host.game.turnPid === id, granId), 8000), '…and rolls again');
  check(await waitFor(() => gran.evaluate(() => /1 of 3/.test(document.querySelector('.pslices')?.innerText || ''))), "Gran's phone shows 1 of 3");
  check(await tv.evaluate(() => document.querySelectorAll('.cb-row.turn .cb-cherries i.on').length === 1), 'the TV shows her cherry');

  // A wrong answer ends the turn.
  await G(() => { Host.game.nextDice = [3]; });
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  const i39 = await G(() => Host.game.opts.findIndex(o => o.node === 'r39'));
  check(i39 >= 0, 'a 3 from the cake square can go back round the road');
  await G(i => Host.onAction(HOST_ACTOR, 'go', String(i)), i39);
  check(await waitFor(() => G(() => Host.game.phase === 'question'), 8000), '…to a question square');
  await waitFor(() => lily.evaluate(() => !!document.querySelector('.pbig.bad')));
  await lily.click('.pbig.bad');
  check(await waitFor(() => G(id => Host.game.phase === 'roll' && Host.game.turnPid === id, benId), 8000), "wrong: it's Ben's turn");

  // Ben reaches the market square without enough slices: he picks any category.
  await G(id => { Host.game.pos[id] = 'l0-4'; Host.game.nextDice = [1]; Host.update(); }, benId);
  await ben.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  const hubI = await G(() => Host.game.opts.findIndex(o => o.node === 'hub'));
  check(hubI >= 0, 'a 1 from next to the market square can reach it');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length > 1));
  await ben.click(`[data-opt="${hubI}"]`);
  check(await waitFor(() => G(() => Host.game.phase === 'pickcat'), 8000), 'without enough slices, the market square lets you pick a category');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length === 6));
  await ben.click('[data-opt="3"]');
  check(await waitFor(() => G(() => Host.game.phase === 'question' && Host.game.q.cat === 3)), '…and asks a question in it');
  await G(() => Host.onAction(HOST_ACTOR, 'judge', 'wrong'));
  await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid !== Host.players.find(p => p.name === 'Ben').pid), 8000);

  // Gran with 3 slices reaches the middle: Ben and Lily vote for her final category.
  await G(id => { const g = Host.game; g.won[id] = [0, 1, 2]; g.pos[id] = 'l2-4'; g.turnPid = id; g.phase = 'roll'; g.nextDice = [1]; Host.update(); }, granId);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'go', String(Host.game.opts.findIndex(o => o.node === 'hub'))));
  check(await waitFor(() => G(() => Host.game.phase === 'vote'), 8000), 'with 3 slices in the middle: the others vote');
  check(await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length === 6)), "Ben's phone has the categories to vote for");
  check(await gran.evaluate(() => !document.querySelector('[data-opt]')), "…Gran's doesn't");
  await sleep(1400);
  await shot(tv, 'cake-tv-vote');
  await ben.click('[data-opt="5"]');
  await waitFor(() => lily.evaluate(() => document.querySelectorAll('[data-opt]').length === 6));
  await lily.click('[data-opt="5"]');
  check(await waitFor(() => G(() => Host.game.phase === 'question' && Host.game.q.kind === 'final' && Host.game.q.cat === 5), 8000), 'the final question is in the category they voted for');
  await waitFor(() => ben.evaluate(() => !!document.querySelector('.pbig.good')));
  await ben.click('.pbig.good');
  check(await waitFor(() => G(id => Host.game.over && Host.game.winners[0] === id, granId), 8000), 'right: Gran wins');
  await sleep(500);
  await shot(tv, 'cake-tv-over');
  check(await tv.evaluate(() => /Gran wins/.test(document.body.innerText)), 'the TV says Gran wins');

  // A TV without WebGL draws the flat board instead.
  const ctx2 = await newCtx();
  await ctx2.addInitScript(noWebGL);
  const tv2 = await page(ctx2);
  await tv2.goto(`${BASE}?host&local&code=FLAT`);
  await waitFor(() => tv2.evaluate(() => Host.netStatus === 'ready'));
  await join(ctx2, 'FLAT', ['Ann', 'Bob']);
  await waitFor(() => tv2.evaluate(() => Host.activePlayers().length === 2));
  await tv2.click('[data-act=startGame][data-val=cake]');
  check(await waitFor(() => tv2.evaluate(() => Board3D.state === 'failed'), 20000), 'no WebGL: the 3D board gives up');
  check(await waitFor(() => tv2.evaluate(() => !!document.querySelector('.cb-flat'))), '…and the flat board is drawn instead');
  await tv2.evaluate(() => { Host.game.nextDice = [4]; });
  await waitFor(() => tv2.evaluate(() => Host.game.phase === 'roll'));
  await tv2.evaluate(() => Host.onAction(HOST_ACTOR, 'roll'));
  check(await waitFor(() => tv2.evaluate(() => Host.game.phase === 'choose' && document.querySelectorAll('.cb-flat text.cb-letter').length === 6)), '…with the letters on it');
  await shot(tv2, 'cake-tv-flat');

  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
