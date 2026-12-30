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

/* Which kind of question comes up is a draw: about half show four answers. For the checks on
   how one of the others looks (no answers to pick from), only draw those. */
const onlyOpen = page => page.evaluate(() => {
  const real = FourAnswers.draw;
  window.__drawAny = () => { FourAnswers.draw = real; };
  FourAnswers.draw = (cat, want) => { let q; do q = real.call(FourAnswers, cat, 'easy'); while (q.opts); return { ...q, level: want, easier: want === 'easy' }; };
});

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
  // A slow voice (a cloud voice still reading the introduction): nobody can roll until it's finished.
  await G(() => { window.__real = { say: Speech.say, busy: Speech.busy, mode: Speech.mode }; window.__busy = true;
    Speech.say = () => {}; Speech.busy = () => window.__busy; Speech.mode = 'question'; });
  await onlyOpen(tv);
  await tv.click('[data-act=startGame][data-val=cake-quick]');
  await new Promise(r => setTimeout(r, 7500));
  check(await G(() => Host.game.phase === 'intro' && !Host.game.turnPid), 'the voice is still reading the introduction after 7½ seconds: no turn yet');
  await G(() => { window.__busy = false; });
  check(await waitFor(() => G(() => Host.game.phase === 'roll'), 2000), 'the game starts with a roll as soon as the voice has finished');
  await G(() => { Object.assign(Speech, window.__real); });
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
  check(await G(() => { const m = Board3D.markers.children; return m.filter(x => x.userData.pulse != null).length === 6 && m.filter(x => x.userData.glow != null && x.material.map).length === 6; }),
    '…each with a bright ring and a wide glow in the player\'s colour');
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
  check(await G(() => [Host.game.q.q, Host.game.q.answer]).then(([q, a]) => gran.evaluate(([q, a]) => document.body.innerText.includes(q) && !document.body.innerText.includes(a), [q, a])),
    '…but it shows her the question (not the answer), even while someone reads it out');
  await sleep(1400);
  await shot(tv, 'cake-tv-question');
  await shot(ben, 'cake-phone-judge');
  // Lily goes to press Correct too, just after Ben: she mustn't press Undo instead.
  await waitFor(() => lily.evaluate(() => !!document.querySelector('.pbig.good')));
  const goodAt = await lily.locator('.pbig.good').boundingBox(), tvAt = await tv.locator('#hostHeader [data-act=judge][data-val=right]').boundingBox();
  await ben.click('.pbig.good');
  await waitFor(() => lily.evaluate(() => /Undo/.test(document.body.innerText)));
  await lily.mouse.click(goodAt.x + goodAt.width / 2, goodAt.y + goodAt.height / 2);
  await tv.mouse.click(tvAt.x + tvAt.width / 2, tvAt.y + tvAt.height / 2);
  await sleep(100);
  check(await G(() => Host.game.judging?.right === true) && JSON.stringify(await lily.locator('.pbig.good').boundingBox()) === JSON.stringify(goodAt),
    "Lily and the TV pressing Correct in the same place, just after Ben, doesn't undo it");
  check(await waitFor(() => G(id => Host.game.W(id).includes(Host.game.q?.cat ?? 0), granId)), 'right: Gran wins the slice');
  check(await waitFor(() => G(id => Host.game.phase === 'roll' && Host.game.turnPid === id, granId), 8000), '…and rolls again');
  check(await waitFor(() => gran.evaluate(() => /1 of 3/.test(document.querySelector('.pslices')?.innerText || ''))), "Gran's phone shows 1 of 3");
  check(await tv.evaluate(() => document.querySelectorAll('.cb-row.turn .cb-cherries i.on').length === 1), 'the TV shows her cherry');

  // A 🎲 square: roll again.
  await G(() => { Host.game.nextDice = [3]; });
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  const i3 = await G(() => Host.game.opts.findIndex(o => o.node === 'r3'));
  check(i3 >= 0, 'a 3 from the cake square can reach the 🎲 square r3');
  await G(i => Host.onAction(HOST_ACTOR, 'go', String(i)), i3);
  check(await waitFor(() => G(id => Host.game.phase === 'roll' && Host.game.again && Host.game.turnPid === id && Host.game.at(id) === 'r3', granId), 8000), '🎲 square: Gran rolls again');
  check(await waitFor(() => gran.evaluate(() => /Roll again/.test(document.body.innerText))), "…and her phone says so");

  // A wrong answer ends the turn.
  await G(() => { Host.game.nextDice = [6]; });
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  const i39 = await G(() => Host.game.opts.findIndex(o => o.node === 'r39'));
  check(i39 >= 0, 'a 6 from r3 can go back round the road to r39');
  await G(i => Host.onAction(HOST_ACTOR, 'go', String(i)), i39);
  check(await waitFor(() => G(() => Host.game.phase === 'question'), 8000), '…to a question square');
  await waitFor(() => lily.evaluate(() => !!document.querySelector('.pbig.bad')));
  await lily.click('.pbig.bad');
  // (+3 seconds: a Correct / Wrong now waits that long, for an Undo, before it counts.)
  check(await waitFor(() => G(id => Host.game.phase === 'roll' && Host.game.turnPid === id, benId), 8000 + 3000), "wrong: it's Ben's turn");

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
  await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid !== Host.players.find(p => p.name === 'Ben').pid), 8000 + 3000);  // + the Undo wait
  check(await G(() => Host.game.form?.[Host.players.find(p => p.name === 'Ben').pid]?.wrong >= 1), 'catch-up: the wrong answer counts towards easier questions for Ben');
  await G(() => window.__drawAny());
  // Catch-up: a player who's got two wrong in a row gets easier questions, marked 🌱.
  check(await G(() => {
    const g = Host.game, ben = Host.players.find(p => p.name === 'Ben'), keep = { turnPid: g.turnPid, q: g.q, phase: g.phase, form: g.form };
    g.turnPid = ben.pid;
    g.form = { [ben.pid]: { down: 2, wrong: 0, right: 0 } };
    const easier = [...Array(15)].every(() => { g.ask(0, 'q'); return g.q.level === 'easy' && g.q.easier && TRIVIA_EASY[g.cat(0).id].some(x => x[0] === g.q.q); });
    Host.render();
    const marked = /🌱 easier/.test(document.querySelector('.sl-status')?.innerText || '') && /🌱/.test(g.viewFor(ben).head);
    g.ask(0, 'final');
    const finalNormal = g.q.level === 'medium';   // the final question stays a challenge
    g.form = {};
    g.ask(0, 'q');
    const normal = g.q.level === 'medium' && !g.q.easier && finalNormal &&
      [...Array(60)].every(() => { g.ask(2, 'q'); return g.cat(2).id === 'hist' && (TRIVIA_MEDIUM.hist.some(x => x[0] === g.q.q) || Blind.needsChoices(g.q.q)) === !!g.q.opts; });   // medium ones, dates and PMs come with four answers
    Object.assign(g, keep); Host.update();
    return easier && marked && normal;
  }), 'catch-up: easy questions after two wrong in a row, marked 🌱 on the TV and the phone (but not for the final question); medium questions, dates and Prime Ministers come with four answers');
  // A 🌱 young player: easier questions to start with, medium once they've climbed (the
  // final question too), and their answers count towards it.
  check(await G(() => {
    const g = Host.game, ben = Host.players.find(p => p.name === 'Ben'), was = ben.easy, rec = Catchup.record;
    const keep = { turnPid: g.turnPid, q: g.q, phase: g.phase, form: g.form };
    g.turnPid = ben.pid; ben.easy = true; g.form = {};
    g.ask(0, 'q'); const startEasy = g.q.level === 'easy';
    g.ask(0, 'final'); const finalEasy = g.q.level === 'easy';
    g.form = { [`young:${ben.pid}`]: { down: 1, wrong: 0, right: 0 } };
    g.ask(0, 'q'); const climbed = g.q.level === 'medium';
    g.ask(0, 'final'); const finalMedium = g.q.level === 'medium';
    let got = null;
    Catchup.record = (...a) => { got = a; throw 'stop'; };
    try { g.judgeNow(false); } catch (e) { if (e !== 'stop') throw e; }
    Catchup.record = rec;
    const recorded = got && got[1] === ben.pid && got[2] === false && got[3] === true;
    ben.easy = was; Object.assign(g, keep); Host.update();
    return startEasy && finalEasy && climbed && finalMedium && recorded;
  }), 'a 🌱 young player starts on easier questions and climbs to medium (the final question too), counting their own answers');

  // Four answers (hard questions, dates): the longest fits a small phone, slices strip and all.
  await G(id => {
    const g = Host.game; window.__keep = { turnPid: g.turnPid, q: g.q, phase: g.phase, form: g.form };
    g.turnPid = id; g.form = { [id]: { down: 0, wrong: 0, right: 0 } }; g.ask(0, 'cake');
    window.__hard = g.q.level === 'hard' && g.q.opts.length === 4;
    const row = [TRIVIA_HARD, TRIVIA_MEDIUM, TRIVIA_CATALAN.hard, TRIVIA_CATALAN.medium].flatMap(b => Object.values(b).flat()).sort((a, b) => b.join('').length - a.join('').length)[0];
    g.q = { ...g.q, cat: 4, q: row[0], answer: row[1], opts: row.slice(1) };   // the longest category name
    Host.update();
  }, granId);
  check(await G(() => window.__hard), 'on a streak: a hard question with four answers');
  for (const [p, right, who] of [[gran, 0, 'answering'], [lily, 1, 'judging']]) {
    const size = p.viewportSize();
    await p.setViewportSize({ width: 360, height: 640 });
    check(await waitFor(() => p.evaluate(n => document.querySelectorAll('.sl-opts span').length === 4 && document.querySelectorAll('.sl-opts .right').length === n, right)), `…on the phone of whoever's ${who}${right ? ', with the right one marked' : ", without saying which is right"}`);
    await sleep(200);
    const low = await p.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll('.bigmsg, [data-btn]')].map(e => e.getBoundingClientRect().bottom)) - innerHeight));
    check(low <= 0, `…and the longest one fits a 360×640 phone (${low}px)`);
    await shot(p, `cake-phone-four-${who}`);
    await p.setViewportSize(size);
  }
  await G(() => { Object.assign(Host.game, window.__keep); Host.update(); });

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
  check(await waitFor(() => G(id => Host.game.over && Host.game.winners[0] === id, granId), 8000 + 3000), 'right: Gran wins');  // + the Undo wait
  await sleep(500);
  await shot(tv, 'cake-tv-over');
  check(await tv.evaluate(() => /Gran wins/.test(document.body.innerText)), 'the TV says Gran wins');

  // Play again: the same 3D board, fresh pieces.
  await tv.click('[data-act=again]');
  check(await waitFor(() => G(() => Host.game.phase === 'roll' && !Host.game.over), 10000), 'Play again starts a new game');
  check(await G(() => Host.game.listId === 'cake-quick' && Host.game.need === 3), '…the same (quick) game');
  await sleep(300);
  check(await tv.evaluate(() => !!document.querySelector('#cbStage .board3d canvas')), '…on the 3D board');
  check(await G(() => Board3D.pieces.size === Host.players.length && [...Board3D.pieces.values()].every(pc => pc.node === 'hub')), '…with one piece each, all in the market square');
  check(await G(() => [...Board3D.pieces.values()].every(pc => pc.cherries.every(c => !c.visible)) && Board3D.markers.children.length === 0), '…and no cherries or letters left over');

  // Three pieces sharing a square, side by side.
  await G(() => { const g = Host.game; for (const p of Host.players) g.pos[p.pid] = 'r10'; g.phase = 'question'; g.q = { cat: 1, q: 'Test?', answer: 'Yes', kind: 'q' }; g.rollNo++; Host.update(); });
  await sleep(1600);
  await shot(tv, 'cake-tv-shared');
  const gap = await G(() => { const ps = [...Board3D.pieces.values()].map(pc => pc.anim ? pc.anim.to : pc.g.position); let m = 99; ps.forEach((a, i) => ps.forEach((b, j) => { if (i < j) m = Math.min(m, Math.hypot(a.x - b.x, a.z - b.z)); })); return m; });
  check(gap > 0.9, `pieces sharing a square stand apart (${gap.toFixed(2)} apart)`);

  // The TV's graphics are lost (and come back): the flat board stands in.
  await G(() => { window.__lose = Board3D.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lose.loseContext(); });
  check(await waitFor(() => tv.evaluate(() => Board3D.state === 'lost' && !!document.querySelector('.cb-flat'))), '3D lost: the flat board appears');
  await G(() => window.__lose.restoreContext());
  check(await waitFor(() => tv.evaluate(() => Board3D.state === 'ready' && !!document.querySelector('#cbStage .board3d canvas') && !document.querySelector('.cb-flat'))), '…and the 3D board comes back');
  await G(() => Host.onAction(HOST_ACTOR, 'menu'));

  // A TV without WebGL draws the flat board instead.
  const ctx2 = await newCtx();
  await ctx2.addInitScript(noWebGL);
  const tv2 = await page(ctx2);
  await tv2.goto(`${BASE}?host&local&code=FLAT`);
  await waitFor(() => tv2.evaluate(() => Host.netStatus === 'ready'));
  await join(ctx2, 'FLAT', ['Grandad', 'Auntie Sue', 'Christopher-John', 'Nan', 'Wwwwwwwwwwwwwwww', 'Lily-Rose Smith', 'Ben', 'Granny Pat']);
  await waitFor(() => tv2.evaluate(() => Host.activePlayers().length === 8));
  await tv2.click('[data-act=startGame][data-val=cake]');
  await tv2.click('[data-act=rulesReady]');   // the voice is off: "How to play" first
  check(await waitFor(() => tv2.evaluate(() => Board3D.state === 'failed'), 20000), 'no WebGL: the 3D board gives up');
  check(await waitFor(() => tv2.evaluate(() => !!document.querySelector('.cb-flat'))), '…and the flat board is drawn instead');
  await tv2.evaluate(() => { Host.game.nextDice = [4]; });
  await waitFor(() => tv2.evaluate(() => Host.game.phase === 'roll'));
  await tv2.evaluate(() => Host.onAction(HOST_ACTOR, 'roll'));
  check(await waitFor(() => tv2.evaluate(() => Host.game.phase === 'choose' && document.querySelectorAll('.cb-flat text.cb-letter').length === 6)), '…with the letters on it');
  await shot(tv2, 'cake-tv-flat');
  for (const [w, h] of [[1366, 768], [1280, 720], [1920, 1080]]) {
    await tv2.setViewportSize({ width: w, height: h });
    await sleep(200);
    const fit = await tv2.evaluate(() => { const s = document.querySelector('.cb-side'), m = document.querySelector('.host main'); return s.scrollHeight <= s.clientHeight + 1 && m.scrollHeight <= m.clientHeight + 2; });
    check(fit, `8 players, ${w}×${h}: the side panel and board fit`);
    const cut = await tv2.evaluate(() => [...document.querySelectorAll('.cb-row')].filter(r => {
      const n = r.querySelector('.nm'), c = r.querySelector('.cb-cherries').getBoundingClientRect(), b = r.getBoundingClientRect();
      return n.scrollWidth > n.clientWidth + 1 || c.right > b.right + 1;
    }).map(r => r.querySelector('.nm').textContent));
    check(!cut.length, `…every name and all six slice dots show (${cut.join(', ') || 'none cut'})`);
    await shot(tv2, `cake-tv-8-${w}`);
  }

  // Close the two TVs (and their phones) finished with before timing a move: with them
  // still open, a slow computer (like GitHub's) took over 8 seconds to move the piece.
  await Promise.all([ctx.close(), ctx2.close()]);

  // Questions read aloud (the TV's usual setting).
  const ctx3 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx3.addInitScript(() => { localStorage.setItem('bdg-speech', '"question"'); });
  const tv3 = await page(ctx3);
  await tv3.goto(`${BASE}?host&local&code=TALK`);
  await waitFor(() => tv3.evaluate(() => Host.netStatus === 'ready'));
  await tv3.evaluate(() => { window.__said = []; Speech.say = t => window.__said.push(t); });
  const [ann, bob] = await join(ctx3, 'TALK', ['Ann', 'Bob']);
  await waitFor(() => tv3.evaluate(() => Host.activePlayers().length === 2));
  await onlyOpen(tv3);
  await tv3.click('[data-act=startGame][data-val=cake-quick]');
  check(await tv3.evaluate(() => Host.game.phase === 'intro' && /board game/.test(window.__said.join(' '))), 'speech on: the TV explains the game');
  check(await waitFor(() => tv3.evaluate(() => Host.game.phase === 'roll'), 9000), '…then the first turn starts');
  await tv3.evaluate(() => { Host.game.nextDice = [6]; Host.onAction(HOST_ACTOR, 'roll'); });
  await waitFor(() => tv3.evaluate(() => Host.game.phase === 'choose'));
  await tv3.evaluate(() => Host.onAction(HOST_ACTOR, 'go', String(Host.game.opts.findIndex(o => o.node === 'r0'))));
  check(await waitFor(() => tv3.evaluate(() => Host.game.phase === 'question'), 8000), '…a cake question comes up');
  check(await tv3.evaluate(() => window.__said.some(t => t.includes(Host.game.q.q))), '…and the TV reads it out');
  check(await waitFor(() => bob.evaluate(() => /The TV is reading it out/.test(document.body.innerText))), "…the other phone says the TV is reading it");
  check(await ann.evaluate(() => /Listen to the TV/.test(document.body.innerText)), "…and Ann's says to listen to the TV");

  // Close this TV and its phones too, so a slow computer (like GitHub's) isn't also
  // running them while the next checks run.
  await ctx3.close();

  // Restarting after a single roll: the new game's first roll still shows the dice on the TV.
  const ctx4 = await newCtx();
  const tv4 = await page(ctx4);
  await tv4.goto(`${BASE}?host&local&code=AGIN`);
  await waitFor(() => tv4.evaluate(() => Host.netStatus === 'ready'));
  const [kim, joe, sam] = await join(ctx4, 'AGIN', ['Kim', 'Joe', 'Sam']);
  await waitFor(() => tv4.evaluate(() => Host.activePlayers().length === 3));
  const G4 = (fn, arg) => tv4.evaluate(fn, arg);
  const rollNow = async () => {
    await waitFor(() => G4(() => Host.game.phase === 'roll'));
    await G4(() => { Host.game.nextDice = [6]; Host.onAction(HOST_ACTOR, 'roll'); });
    await sleep(300);
    return G4(() => Dice3D.cv?.classList.contains('on'));
  };
  await G4(() => { Host.onAction(HOST_ACTOR, 'startGame', 'cake-quick'); if (Host.game instanceof RulesCard) Host.onAction(HOST_ACTOR, 'rulesReady'); });
  await waitFor(() => G4(() => Board3D.ready && Dice3D.ready), 20000);
  check(await rollNow(), 'restart test: the first game shows the 3D dice');
  await G4(() => Host.onAction(HOST_ACTOR, 'menu'));
  await G4(() => { Host.onAction(HOST_ACTOR, 'startGame', 'cake-quick'); if (Host.game instanceof RulesCard) Host.onAction(HOST_ACTOR, 'rulesReady'); });
  // On a slow computer (like GitHub's) each step here can take seconds, and the dice's own
  // timers would end the roll before the checks below. So this roll keeps tumbling until the
  // test lands it, and has no safety timer.
  await G4(() => { window.__roll = Dice3D.roll; Dice3D.roll = function (id, v, ms, o) { const r = window.__roll.call(this, id, v, 1e9, o); clearTimeout(this.safety); return r; }; });
  check(await rollNow(), '…and so does the first roll of the same game started again');
  const aimed = await G4(() => { const b = document.querySelector('#cbStage').getBoundingClientRect(); return [Dice3D.ax - (b.left + b.width / 2), Dice3D.ay - (b.top + b.height / 2), Dice3D.ax - innerWidth / 2]; });
  check(Math.abs(aimed[0]) < 2 && Math.abs(aimed[1]) < 2 && Math.abs(aimed[2]) > 20, `the dice lands over the middle of the board, not of the screen (${aimed.map(Math.round)})`);
  check(await waitFor(() => G4(() => Host.game.phase === 'choose')), '…(choosing)');
  // (The test browser draws a few frames a second, so jump the tumble to its last frame.)
  await G4(() => { window.__realSpeaking = Speech.speakingSince; Speech.speakingSince = () => false; Dice3D.roll_.stay = 60000; Dice3D.roll_.t = Dice3D.roll_.ms - 1; });   // a cloud voice still fetching: only the voice starting can fade it
  await sleep(500);
  check(await G4(() => Dice3D.cv.classList.contains('on') && !Dice3D.cv.classList.contains('fade')), 'the dice stays on the TV after it lands while the voice gets ready');
  await G4(() => { Dice3D.roll_.stay = 60000; clearTimeout(Dice3D.safety); Speech.speakingSince = () => true; });   // the voice starts (and only that can fade it now)
  check(await waitFor(() => G4(() => !Dice3D.roll_ || Dice3D.cv.classList.contains('fade') || !Dice3D.cv.classList.contains('on')), 1500), '…and fades as soon as the voice starts');
  await G4(() => { Speech.speakingSince = window.__realSpeaking; Dice3D.roll = window.__roll; });
  check(await G4(() => Host.game.listId === 'cake-quick' && Host.game.gameId !== 'cake-quick'), "…(the host keeps the game's own id)");
  // From a lane square next to the road, a 6 reaches 7 squares: on a laptop, a letter key picks one.
  await waitFor(() => G4(() => Host.game.phase === 'choose'));
  await G4(() => Host.onAction(HOST_ACTOR, 'skip'));
  await waitFor(() => G4(() => Host.game.phase === 'roll'));
  await G4(() => { const g = Host.game; g.pos[g.turnPid] = 'l0-0'; g.nextDice = [6]; Host.onAction(HOST_ACTOR, 'roll'); });
  await waitFor(() => G4(() => Host.game.phase === 'choose'));
  const turn = [kim, joe, sam][await G4(() => Host.players.findIndex(p => p.pid === Host.game.turnPid))];
  check(await waitFor(() => turn.evaluate(() => document.querySelectorAll('[data-opt]').length === 7)), 'seven squares to choose from');
  check(await turn.evaluate(() => document.querySelector('[data-opt="6"]').getBoundingClientRect().bottom <= innerHeight), '…all on the phone screen without scrolling');
  await shot(turn, 'cake-phone-choose7');
  // The 3D board's cost, settled on the choose screen: once with the shadows left alone, once working them out again.
  await sleep(1500);
  // The fewest of a few frames, in case one of them happened to redo the shadows (a TV redraw).
  const calls = await G4(() => new Promise(r => { const seen = []; const f = () => { seen.push(Board3D.renderer.info.render.calls); if (seen.length < 4) requestAnimationFrame(f); else r(Math.min(...seen)); }; requestAnimationFrame(f); }));
  // (the board's own frame runs first, so one frame later the count is that frame's)
  const callsShadow = await G4(() => new Promise(r => { Board3D.shadowsDirty = true; requestAnimationFrame(() => r(Board3D.renderer.info.render.calls)); }));
  console.log(`(3D board: ${calls} draw calls a frame settled, ${callsShadow} when the shadows are redone)`);
  check(calls < 400, `the 3D board draws in fewer goes when nothing moves (${calls} draw calls)`);
  const wantC = await G4(() => Host.game.opts[2].node);
  await turn.keyboard.press('c');
  check(await waitFor(() => G4(() => Host.game.phase === 'moving' || Host.game.phase === 'question' || Host.game.phase === 'pause')), "pressing C on a laptop picks square C");
  check(await G4(n => Host.game.move.node === n, wantC), `…the right one (${wantC} → ${await G4(() => Host.game.move.node)})`);
  // Shadows follow the piece even though they're only worked out when something moves.
  await waitFor(() => G4(() => Host.game.phase !== 'moving'), 8000);
  await sleep(1500);
  await shot(tv4, 'cake-tv-after-move');

  await ctx4.close();

  // "Rules & scores": the TV speaks everything but the questions, which the phones say to read out.
  const ctx5 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx5.addInitScript(() => { localStorage.setItem('bdg-speech', '"rules"'); });
  const tv5 = await page(ctx5);
  await tv5.goto(`${BASE}?host&local&code=RULE`);
  await waitFor(() => tv5.evaluate(() => Host.netStatus === 'ready'));
  await tv5.evaluate(() => { window.__said = []; Speech.say = t => window.__said.push([].concat(t).join(' ')); });
  const [cal, dee] = await join(ctx5, 'RULE', ['Cal', 'Dee']);
  await waitFor(() => tv5.evaluate(() => Host.activePlayers().length === 2));
  await tv5.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  check(await tv5.evaluate(() => /Rules &amp; scores|Rules & scores/.test(document.querySelector('[data-act=speech][data-val=rules]')?.textContent || '') && document.querySelector('[data-act=speech][data-val=rules]').classList.contains('gold')), 'the TV menu has a "Rules & scores" speech setting');
  await tv5.click('#hostHeader [data-act=settings]'); // ✓ Done: back to the games
  await onlyOpen(tv5);
  await tv5.click('[data-act=startGame][data-val=cake-quick]');
  await waitFor(() => tv5.evaluate(() => Host.game.phase === 'roll'), 9000);
  check(await tv5.evaluate(() => /board game/.test(window.__said.join(' '))), 'rules & scores: the TV still explains the game');
  await tv5.evaluate(() => { Host.game.nextDice = [6]; Host.onAction(HOST_ACTOR, 'roll'); });
  await waitFor(() => tv5.evaluate(() => Host.game.phase === 'choose'));
  await tv5.evaluate(() => Host.onAction(HOST_ACTOR, 'go', String(Host.game.opts.findIndex(o => o.node === 'r0'))));
  await waitFor(() => tv5.evaluate(() => Host.game.phase === 'question'), 8000);
  check(await tv5.evaluate(() => window.__said.some(t => /slice of cake/.test(t)) && !window.__said.some(t => t.includes(Host.game.q.q))), "…says whose question it is, but doesn't read the question");
  const reader = (await tv5.evaluate(() => Host.players.find(p => p.pid !== Host.game.turnPid).name)) === 'Cal' ? cal : dee;
  check(await waitFor(() => reader.evaluate(() => /Read this out to/.test(document.body.innerText))), '…and the other phone says to read it out');
  await tv5.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
  check(await tv5.evaluate(() => Speech.readsQuestions() === false && (Speech.question('What is 2 + 2?'), !window.__said.some(t => t.includes('2 + 2')))), 'Speech.question stays quiet in this setting');

  // The Music Quiz waits for its rules to be read out before the first question.
  await tv5.evaluate(() => { window.__busy = true; Speech.busy = () => window.__busy; });
  await tv5.evaluate(() => { Host.onAction(HOST_ACTOR, 'startGame', 'musicquiz-hard'); if (Host.game instanceof RulesCard) Host.onAction(HOST_ACTOR, 'rulesReady'); });
  await sleep(4500);
  check(await tv5.evaluate(() => Host.game.phase === 'intro'), 'Music Quiz (buzz in): no question while the rules are still being read');
  await tv5.evaluate(() => { window.__busy = false; });
  check(await waitFor(() => tv5.evaluate(() => Host.game.phase !== 'intro'), 2000), '…and the first question follows once they finish');
  await tv5.evaluate(() => { window.__busy = true; Host.onAction(HOST_ACTOR, 'menu'); Host.onAction(HOST_ACTOR, 'startGame', 'musicquiz'); if (Host.game instanceof RulesCard) Host.onAction(HOST_ACTOR, 'rulesReady'); });
  await sleep(4500);
  check(await tv5.evaluate(() => Host.game.phase === 'intro'), 'Music Quiz (pick from 4): no question while the rules are still being read');
  await tv5.evaluate(() => { window.__busy = false; });
  check(await waitFor(() => tv5.evaluate(() => Host.game.phase !== 'intro'), 2000), '…and the first question follows once they finish');

  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
