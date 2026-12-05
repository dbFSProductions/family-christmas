// Checks Snakes & Questions in ?local mode (no internet or PeerJS server needed).
// Run: python3 -m http.server 8080 (in this folder), then node tests/snakes.js [screenshot-folder]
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

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
  const page = async vp => {
    const p = await ctx.newPage();
    if (vp) await p.setViewportSize(vp);
    p.on('dialog', d => d.accept());
    p.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

  const tv = await page();
  await tv.goto(`${BASE}?host&local&code=SNAK`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const phones = [];
  for (const name of ['Gran', 'Ben', 'Lily']) {
    const p = await page({ width: 390, height: 760 });
    await p.goto(`${BASE}?join=SNAK&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    phones.push(p);
  }
  const [gran, ben, lily] = phones;
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 3)), '3 players join');
  await shot(tv, 'snakes-tv-lobby');
  const fits = await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; });
  check(fits, 'TV menu still fits with the new game tile');
  await tv.click('[data-act=startGame][data-val=snakes]');
  const id = n => tv.evaluate(n => Host.players.find(p => p.name === n).pid, n);
  const G = (fn, arg) => tv.evaluate(fn, arg);
  const phase = () => G(() => Host.game.phase);
  check(await waitFor(() => G(() => Host.game.phase === 'roll')), 'game starts with a roll');
  check(await G(() => Host.game.turnPid === Host.players.find(p => p.name === 'Gran').pid), "it's Gran's turn first");
  check(await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]'))), "Gran's phone shows the roll button");
  check(await ben.evaluate(() => document.body.innerText.includes("Gran's turn")), "Ben's phone says it's Gran's turn");
  await shot(tv, 'snakes-tv-start');
  await shot(gran, 'snakes-phone-roll');

  // A 5 can't get a piece out of home: the turn passes.
  await G(() => { Host.game.nextDice = [5]; });
  await gran.click('[data-roll]');
  check(await waitFor(() => G(() => Host.game.phase === 'nomove')), 'a 5 with both pieces at home: no move');
  check(await waitFor(() => G(() => Host.game.turnPid === Host.players.find(p => p.name === 'Ben').pid && Host.game.phase === 'roll'), 6000), "…and it's Ben's turn");

  // Ben rolls a 2: piece 1 leaves home onto square 1.
  await G(() => { Host.game.nextDice = [2]; });
  await waitFor(() => ben.evaluate(() => !!document.querySelector('[data-roll]')));
  await ben.click('[data-roll]');
  check(await waitFor(() => G(() => Host.game.phase === 'choose')), 'a 2: Ben chooses a piece');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  check(await ben.evaluate(() => document.body.innerText.includes('Leaves home')), 'the piece buttons say what the move does');
  await shot(ben, 'snakes-phone-choose');
  await shot(tv, 'snakes-tv-choose');
  await ben.click('[data-opt="0"]');
  check(await waitFor(() => G(() => Host.game.P(Host.players.find(p => p.name === 'Ben').pid)[0] === 1)), "Ben's piece 1 is on square 1");
  await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players.find(p => p.name === 'Lily').pid), 6000);

  // Set up a question: Lily's piece on 1 rolls a 1 to square 2 (Geography).
  const lid = await id('Lily');
  await G(lid => { Host.game.P(lid)[0] = 1; Host.game.nextDice = [1]; Host.update(); }, lid);
  await waitFor(() => lily.evaluate(() => !!document.querySelector('[data-roll]')));
  await lily.click('[data-roll]');
  await waitFor(() => lily.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  await lily.click('[data-opt="0"]');
  check(await waitFor(() => G(() => Host.game.phase === 'question')), 'landing on square 2 asks a Geography question');
  const ans = await G(() => Host.game.q.answer);
  check(await waitFor(() => gran.evaluate(a => document.body.innerText.includes(a) && document.querySelectorAll('[data-btn]').length === 2, ans)), "Gran's phone shows the question, its answer, and Correct / Wrong");
  check(!(await lily.evaluate(a => document.body.innerText.includes('Answer: ' + a), ans)), "Lily's phone doesn't show the answer");
  check(!(await tv.evaluate(a => document.querySelector('.sl-side').innerText.includes(a), ans)), "the TV doesn't show the answer");
  await shot(gran, 'snakes-phone-judge');
  await shot(lily, 'snakes-phone-answering');
  await shot(tv, 'snakes-tv-question');
  await gran.click('[data-btn="1"]'); // Wrong
  check(await waitFor(() => G(lid => Host.game.P(lid)[0] === 1 && Host.game.phase === 'roll', lid), 8000), 'wrong answer: the piece goes back to where it was');

  // Bump: Gran lands on a plain square where Ben is.
  const gid = await id('Gran'), bid = await id('Ben');
  await G(([gid, bid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 1; g.P(bid)[1] = 3; g.nextDice = [2]; g.phase = 'roll'; Host.update(); }, [gid, bid]);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  check(await gran.evaluate(() => document.body.innerText.includes('Sends Ben home')), 'the button warns that it sends Ben home');
  await gran.click('[data-opt="0"]');
  check(await waitFor(() => G(bid => Host.game.P(bid)[1] === 0, bid), 6000), "Gran lands on Ben's square and Ben's piece goes home");

  // Snake: square 15 slides to 3.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 13; g.nextDice = [2]; g.phase = 'roll'; Host.update(); }, [gid]);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(gid => Host.game.P(gid)[0] === 3, gid), 6000), 'the snake on 15 slides down to 3');

  // Bounce: from 44, a 5 goes up to 48 and back 1 to 47… which is a snake down to 35.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 44; g.nextDice = [5]; g.phase = 'roll'; Host.update(); }, [gid]);
  await G(() => Host.onAction(HOST_ACTOR, 'roll'));
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  check(await G(() => Host.game.moves[0].to === 47 && Host.game.moves[0].note.includes('bounces')), 'an overshoot bounces back from the finish');
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(gid => Host.game.P(gid)[0] === 35, gid), 8000), '…and the snake on 47 takes it to 35');

  // Win: piece 2 already finished, piece 1 on 44 rolls a 4.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 44; g.P(gid)[1] = 48; g.nextDice = [4]; g.phase = 'roll'; Host.update(); }, [gid]);
  await G(() => Host.onAction(HOST_ACTOR, 'roll'));
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  check(await G(() => !Host.game.moves[1].ok), "a finished piece can't move");
  await shot(tv, 'snakes-tv-late');
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(() => Host.game.over && Host.game.winners.length === 1), 6000), 'both pieces at the finish: Gran wins');
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('You won'))), "Gran's phone says she won");

  // Fit check at common TV sizes, with the board drawn mid-game.
  await tv.click('[data-act=again]');
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  for (const [w, h] of [[1366, 768], [1280, 720], [1920, 1080]]) {
    await tv.setViewportSize({ width: w, height: h });
    await sleep(250);
    const r = await tv.evaluate(() => {
      const m = document.querySelector('.host main'), s = document.querySelector('.sl-side');
      return { main: m.scrollHeight <= m.clientHeight + 2, side: s.scrollHeight <= s.clientHeight + 2 };
    });
    check(r.main && r.side, `${w}×${h}: the board and side panel fit`);
  }
  // 8 players, with all 16 pieces piled on square 1 (where everyone comes in).
  for (const name of ['Grandad', 'Auntie Sue', 'Tom', 'Uncle Bob', 'Mia']) {
    const p = await page({ width: 390, height: 760 });
    await p.goto(`${BASE}?join=SNAK&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
  }
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 8)), '8 players');
  const fit = () => tv.evaluate(() => {
    const m = document.querySelector('.host main'), s = document.querySelector('.sl-side');
    const cell = [...document.querySelectorAll('.sl-cell')].find(c => c.querySelectorAll('.sl-piece').length > 10);
    const spill = cell ? cell.querySelector('.sl-stack').getBoundingClientRect().height > cell.getBoundingClientRect().height + 2 : true;
    return m.scrollHeight <= m.clientHeight + 2 && s.scrollHeight <= s.clientHeight + 2 && !spill;
  });
  for (const ph of ['choose', 'question']) {
    for (const [w, h] of [[1366, 768], [1280, 720]]) {
      await tv.setViewportSize({ width: w, height: h });
      await G(ph => {
        const g = Host.game;
        clearTimeout(g.timer);
        for (const p of Host.players) g.pieces[p.pid] = [1, 1];
        g.turnPid = Host.players[0].pid;
        g.dice = 3;
        g.moves = [0, 1].map(i => g.planMove(g.turnPid, i, 3));
        if (ph === 'question') g.q = g.draw('hist');
        g.phase = ph;
        Host.update();
      }, ph);
      await sleep(300);
      await shot(tv, `snakes-tv-8-${ph}-${w}`);
      check(await fit(), `8 players, ${ph}, ${w}×${h}: everything fits, and 16 pieces stay inside square 1`);
    }
  }

  // Quick game: the first piece to the finish wins.
  await tv.evaluate(() => Host.startGame('snakes-quick'));
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  await G(() => { const g = Host.game; g.P(g.turnPid)[0] = 44; g.nextDice = [4]; Host.onAction(HOST_ACTOR, 'roll'); });
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(() => Host.game.over && Host.game.winners.length === 1), 6000), 'quick game: one piece at the finish wins');

  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
