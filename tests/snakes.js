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

/* Which kind of question comes up is a draw: about half show four answers. For the checks on
   how one of the others looks (no answers to pick from), only draw those. */
const onlyOpen = page => page.evaluate(() => {
  const real = FourAnswers.draw;
  window.__drawAny = () => { FourAnswers.draw = real; };
  FourAnswers.draw = (cat, want) => { let q; do q = real.call(FourAnswers, cat, 'easy'); while (q.opts); return { ...q, level: want, easier: want === 'easy' }; };
});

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
    // Lily's phone has no WebGL, so it must fall back to the flat dice.
    if (name === 'Lily') {
      await p.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : get.call(this, kind, ...a); };
      });
    }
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
  await tv.evaluate(() => { window.__said = []; Speech.say = t => window.__said.push(t); });
  await tv.click('[data-act=startGame][data-val=snakes]');
  await tv.click('[data-act=rulesReady]');   // the voice is off: "How to play" first
  const id = n => tv.evaluate(n => Host.players.find(p => p.name === n).pid, n);
  const G = (fn, arg) => tv.evaluate(fn, arg);
  const phase = () => G(() => Host.game.phase);
  check(await waitFor(() => G(() => Host.game.phase === 'roll')), 'game starts with a roll');
  check(await G(() => Host.game.turnPid === Host.players.find(p => p.name === 'Gran').pid), "it's Gran's turn first");
  check(await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]'))), "Gran's phone shows the roll button");
  check(await ben.evaluate(() => document.body.innerText.includes("Gran's turn")), "Ben's phone says it's Gran's turn");

  // 🌱 Young player can be switched during the game, from the TV's header.
  check(await tv.evaluate(() => !document.querySelector('.young-panel') && !!document.querySelector('[data-act=youngPanel]')),
    'during the game the TV header has a 🌱 button (its panel closed)');
  await tv.click('[data-act=youngPanel]');
  check(await waitFor(() => tv.evaluate(() => document.querySelectorAll('.young-panel [data-act=easy]').length === 3)),
    'the 🌱 button opens a panel with a switch for each player');
  await shot(tv, 'snakes-tv-young-panel');
  const lilyId = await id('Lily');
  await tv.click(`.young-panel [data-act=easy][data-val="${lilyId}"]`);
  check(await G(pid => Host.player(pid).easy === true && Host.game?.phase === 'roll' && !Host.game.over, lilyId),
    "tapping Lily's 🌱 makes her a young player, and the game carries on");
  check(await G(pid => {   // her next question comes from the easier questions
    const g = Host.game, turn = g.turnPid, q = g.q, ph = g.phase, form = g.form;
    g.turnPid = pid; g.form = {}; g.ask('geo');
    const easy = g.q.level === 'easy';
    g.turnPid = turn; g.q = q; g.phase = ph; g.form = form; Host.update();
    return easy;
  }, lilyId), "…and her next question is an easier one");
  check(await tv.evaluate(() => document.querySelector('.young-panel [aria-pressed=true]') !== null), "…and the panel shows her 🌱 switched on");
  await tv.click(`.young-panel [data-act=easy][data-val="${lilyId}"]`);
  check(await G(pid => Host.player(pid).easy === false, lilyId), 'tapping it again switches it off');
  await tv.click('.young-panel [data-act=youngPanel]');
  check(await waitFor(() => tv.evaluate(() => !document.querySelector('.young-panel'))), '✓ Done closes the panel');
  await shot(tv, 'snakes-tv-start');
  await shot(gran, 'snakes-phone-roll');

  check(await G(() => Host.players.every(p => Host.game.P(p.pid).every(x => x === 1))), 'every piece starts on square 1');
  check(await tv.evaluate(() => document.querySelectorAll('.sl-piece').length === 6), '…and the TV shows all 6 there');
  check(await tv.evaluate(() => !document.querySelector('.sl-side')), 'the board has the whole screen (no side panel)');

  // The phones load the 3D dice when the game starts (Lily's has no WebGL).
  check(await waitFor(() => Promise.all(phones.map(p => p.evaluate(() => Dice3D.state))).then(s => s.join() === 'ready,ready,failed'), 20000),
    'the phones load the 3D dice, and the one without WebGL gives up');
  check(await waitFor(() => gran.evaluate(() => Dice3D.showing() && Dice3D.roll_.idle)), "Gran's turn: a 3D dice waits on her phone to be rolled");
  check(!(await ben.evaluate(() => Dice3D.showing())), "…but not on Ben's");

  // Gran rolls a 5: piece 1 goes from 1 to 6.
  await G(() => { Host.game.nextDice = [5]; });
  // The TV moves the piece 2.7s after the roll, by the clock, and that takes the dice away.
  // The phone's dice only lands once it has drawn enough frames, and a test computer with
  // no graphics chip (like GitHub's) may draw just a few a second. So hold the TV's move
  // until the dice has been checked, or the check races the clock rather than the dice.
  await G(() => {
    const g = Host.game;
    g.__later = g.later;
    window.__delays = [];   // the TV's real waits, from the roll to moving the piece
    g.later = function (ms, fn) { window.__delays.push(ms); if (this.phase === 'choose') { window.__heldMove = fn; return; } return this.__later(ms, fn); };
  });
  // Watch Gran's phone for the whole roll: the screens go by faster than the checks below.
  await gran.evaluate(() => {
    window.__seen = { moving: false, buttons: false };
    new MutationObserver(() => {
      if (/Moving to square 6/.test(document.body.innerText)) window.__seen.moving = true;
      if (document.querySelector('[data-opt]')) window.__seen.buttons = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  // …and note whether the 3D dice stays up showing the result (it goes by quickly).
  await gran.evaluate(() => { window.__held = false; setInterval(() => {
    if (Player.view?.dice3d?.show === 5 && Dice3D.showing() && Dice3D.roll_.value === 5 && !Dice3D.roll_.hiding) window.__held = true; }, 30); });
  await gran.click('[data-roll]');
  const on3d = p => p.evaluate(() => !!document.querySelector('.dice3d.on'));
  check(await waitFor(() => Promise.all([gran, ben].map(on3d)).then(a => a.every(Boolean)), 2000, 30), "the 3D dice rolls on Gran's and Ben's phones");
  check(!(await on3d(lily)), "Lily's phone (no WebGL) has no 3D dice");
  await sleep(500);
  await shot(gran, 'snakes-phone-3d-rolling');
  await shot(ben, 'snakes-phone-3d-rolling-other');
  // What the dice is doing: its tumble clock (t of ms), and the face on top.
  const diceState = () => gran.evaluate(() => {
    const r = Dice3D.roll_, q = Dice3D.die?.quaternion, T = Dice3D.T;
    const top = q ? Dice3D.FACES[Dice3D.NORMALS.findIndex(v => new T.Vector3(...v).applyQuaternion(q).y > 0.99)] : undefined;
    return r ? { id: r.id, idle: !!r.idle, hiding: !!r.hiding, value: r.value, t: Math.round(r.t), ms: r.ms, top, showing: Dice3D.showing() } : { roll: null, top };
  });
  const landStart = Date.now();
  const landed = await waitFor(() => diceState().then(d => !d.idle && d.t >= d.ms && d.top === 5), 15000, 50);
  check(landed, "the 3D dice on Gran's phone lands showing a 5");
  // With the move held, check by the numbers that a phone drawing normally lands it in time:
  // its tumble is shorter than the TV's real wait before moving the piece (the delays the
  // game actually asked for, from the roll to the move: 1.1s + 1.6s today).
  const tumble = (await diceState()).ms, wait = await G(() => window.__delays.reduce((a, b) => a + b, 0));
  check(tumble < wait, `…and its tumble (${tumble} ms) is shorter than the TV's wait before moving the piece (${wait} ms)`);
  if (!landed || process.env.DICE_DEBUG) console.log('  dice after', Date.now() - landStart, 'ms:', JSON.stringify(await diceState()));
  check(await waitFor(() => gran.evaluate(() => window.__held), 4000),
    '…and stays up showing the 5 on the result screen, instead of the flat dice');
  // Now let the TV move the piece.
  check(await G(() => { const g = Host.game; delete g.later; delete g.__later; const f = window.__heldMove; window.__heldMove = null; if (f) g.later(0, f); return !!f; }),
    "…(the TV was holding Gran's move until then)");
  // Both of Gran's pieces are on square 1, so there's nothing to choose: it just moves.
  check(await waitFor(() => gran.evaluate(() => window.__seen.moving)), "both pieces on one square: Gran's phone says where it's moving");
  check(!(await gran.evaluate(() => window.__seen.buttons)), '…with no piece buttons to choose from');
  const gid0 = await id('Gran');
  check(await waitFor(() => G(g => Host.game.P(g)[0] === 6, gid0)), "Gran's piece 1 is on square 6");
  // (Ben's phone then shows the dice waiting for his turn, so only Gran's is checked.)
  check(await waitFor(() => on3d(gran).then(x => !x), 2000), 'once a piece moves, the phone clears the 3D dice away');

  // Ben's piece 1 is on 3: a 6 takes it to 9, roll again. Then a 5 takes piece 2 onto Gran on square 6.
  await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players.find(p => p.name === 'Ben').pid), 6000);
  await G(() => { Host.game.nextDice = [6, 5]; Host.game.P(Host.players.find(p => p.name === 'Ben').pid)[0] = 3; Host.update(); });
  await waitFor(() => ben.evaluate(() => !!document.querySelector('[data-roll]')));
  await ben.click('[data-roll]');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  await ben.click('[data-opt="0"]');
  check(await waitFor(() => ben.evaluate(() => document.body.innerText.includes('Roll again')), 8000), 'square 9: Ben rolls again');
  await ben.click('[data-roll]');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  check(await ben.evaluate(() => document.body.innerText.includes('Sends Gran back to the start')), 'the button warns that it sends Gran back to the start');
  await ben.click('[data-opt="1"]');
  check(await waitFor(() => G(g => Host.game.P(g)[0] === 1, gid0), 6000), "Ben lands on Gran's square 6 and her piece goes back to square 1");
  await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players.find(p => p.name === 'Lily').pid), 6000);

  // Set up a question: Lily's piece on 1 rolls a 1 to square 2 (Geography).
  await onlyOpen(tv);
  const lid = await id('Lily');
  await G(lid => { Host.game.P(lid)[0] = 1; Host.game.nextDice = [1]; Host.update(); }, lid);
  await waitFor(() => lily.evaluate(() => !!document.querySelector('[data-roll]')));
  await lily.click('[data-roll]');
  check(await waitFor(() => lily.evaluate(() => Player.view?.rolling && !!document.querySelector('.rollbtn.rolling .pdie svg circle')), 2000, 30)
    && !(await on3d(lily)), "Lily's phone (no WebGL) rolls the flat dice instead");
  check(await waitFor(() => G(() => Host.game.phase === 'question')), 'landing on square 2 asks a Geography question');
  const ans = await G(() => Host.game.q.answer);
  check(await waitFor(() => gran.evaluate(a => document.body.innerText.includes(a) && document.querySelectorAll('[data-btn]').length === 2, ans)), "Gran's phone shows the question, its answer, and Correct / Wrong");
  const qtext = await G(() => Host.game.q.q);
  // This TV has speech off: nothing reads the question (the phones say to read it out).
  check(await tv.evaluate(q => !window.__said.some(t => t.includes(q)), qtext), "speech off: the TV doesn't read the question");
  check(await gran.evaluate(() => /Read this out/.test(document.body.innerText)), "…and Gran's phone says to read it out");
  // With questions read aloud, it does.
  check(await tv.evaluate(() => { const g = Host.game, q = g.q; Speech.mode = 'question'; g.ask(q.cat); const ok = window.__said.some(t => t.includes(g.q.q)); Speech.mode = 'off'; g.q = q; Host.update(); return ok; }), 'speech on: the TV reads the question out');
  // Beta test: the question should be on every phone, even while someone reads it out.
  check(await lily.evaluate(([a, q]) => !document.body.innerText.includes(a) && document.body.innerText.includes(q) && document.body.innerText.includes('Geography'), [ans, qtext]),
    "Lily's phone says it's a Geography question and shows it, but not the answer");
  const lilyUi = await lily.evaluate(async () => {
    const badge = document.querySelector('.bar .token.portrait');
    const img = badge?.querySelector('img[src*="icons/lobby/player-"]');
    if (img) await img.decode().catch(() => {});
    const br = badge?.getBoundingClientRect();
    const qtag = document.querySelector('.bigmsg.qcard .qtag');
    const q = document.querySelector('.bigmsg.qcard .sl-pq');
    const txt = document.querySelector('.bigmsg.qcard .text');
    const card = document.querySelector('.bigmsg.qcard')?.getBoundingClientRect();
    return {
      hasImg: !!(img && img.naturalWidth > 0),
      badgeW: br?.width || 0, badgeH: br?.height || 0,
      qSize: parseFloat(getComputedStyle(q).fontSize),
      tagSize: parseFloat(getComputedStyle(qtag).fontSize),
      txtSize: parseFloat(getComputedStyle(txt).fontSize),
      fits: !!(card && card.top >= 0 && card.bottom <= innerHeight),
    };
  });
  check(lilyUi.hasImg && lilyUi.badgeW >= 80 && lilyUi.badgeH >= 80,
    `phone top bar shows a clear piece portrait (${Math.round(lilyUi.badgeW)}×${Math.round(lilyUi.badgeH)}px)`);
  check(lilyUi.qSize >= lilyUi.tagSize * 1.35 && lilyUi.qSize >= lilyUi.txtSize * 1.5 && lilyUi.fits,
    `answering phone makes the question stand out (${lilyUi.qSize.toFixed(1)}px vs tag ${lilyUi.tagSize.toFixed(1)}px, help ${lilyUi.txtSize.toFixed(1)}px) and fits`);
  const granUi = await gran.evaluate(() => {
    const qtag = document.querySelector('.bigmsg.qcard .qtag');
    const q = document.querySelector('.bigmsg.qcard .sl-pq');
    const txt = document.querySelector('.bigmsg.qcard .text');
    const b1 = document.querySelector('[data-btn="1"]')?.getBoundingClientRect();
    return {
      qSize: parseFloat(getComputedStyle(q).fontSize),
      tagSize: parseFloat(getComputedStyle(qtag).fontSize),
      txtSize: parseFloat(getComputedStyle(txt).fontSize),
      fits: !!(b1 && b1.bottom <= innerHeight),
    };
  });
  check(granUi.qSize >= granUi.tagSize * 1.35 && granUi.qSize >= granUi.txtSize * 1.5 && granUi.fits,
    `judge phone makes the question stand out (${granUi.qSize.toFixed(1)}px vs tag ${granUi.tagSize.toFixed(1)}px, help ${granUi.txtSize.toFixed(1)}px) and buttons fit`);
  check(await tv.evaluate(([a, q]) => !document.body.innerText.includes(a) && !document.body.innerText.includes(q), [ans, qtext]), "the TV shows neither the question nor the answer");
  await shot(gran, 'snakes-phone-judge');
  await shot(lily, 'snakes-phone-answering');
  await shot(tv, 'snakes-tv-question');
  // Beta test: a mis-tap of Correct / Wrong can be undone.
  const at = await G(lid => Host.game.P(lid)[0], lid);
  await gran.click('[data-btn="1"]'); // Wrong
  check(await waitFor(() => gran.evaluate(() => /Wrong/.test(document.body.innerText) && [...document.querySelectorAll('[data-btn]')].some(b => /Undo/.test(b.innerText)))), "after pressing Wrong, Gran's phone offers ↩ Undo");
  check(await tv.evaluate(() => !!document.querySelector('[data-act=undoJudge]')), '…and so does the TV');
  check(await waitFor(() => lily.evaluate(([a, q]) => /Wrong/.test(document.body.innerText) && document.body.innerText.includes(q) && !document.body.innerText.includes(a), [ans, qtext])),
    "…and Lily's phone shows the verdict and the question, but still not the answer (it might be undone)");
  check(await G(([lid, at]) => Host.game.phase === 'question' && Host.game.P(lid)[0] === at, [lid, at]), "…and nothing has happened yet: Lily's piece hasn't moved");
  await gran.click('[data-btn]:has-text("Undo")');
  check(await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-btn]').length === 2 && /Correct/.test(document.body.innerText))), 'Undo: back to Correct / Wrong');
  await sleep(3500);
  check(await G(([lid, at]) => Host.game.phase === 'question' && !Host.game.judging && Host.game.P(lid)[0] === at, [lid, at]), '…and the undone Wrong never counts');
  check(await G(lid => !Host.game.form?.[lid]?.wrong, lid), '…not even towards easier questions (catch-up)');
  // Someone else going to press the same button a moment later must not hit Undo: nothing
  // moves, so a tap (at the same place on the screen) does nothing. In both board games,
  // with and without four answers, on a small phone, and on the TV.
  const sameSpot = await (async () => {
    const bad = [], size = gran.viewportSize();
    const spots = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(b => /Correct|Wrong|✅|❌/.test(b.innerText)).slice(0, 2)
      .map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }), sel);
    const inside = ([l, t, r, b]) => [[(l + r) / 2, (t + b) / 2], [(l + r) / 2, t + 5], [(l + r) / 2, b - 5]];
    const held = () => G(() => !!Host.game.judging);
    await G(() => { window.__hold = Judging.HOLD_MS; Judging.HOLD_MS = 60000; window.__q = Host.game.q; });
    for (const vp of [size, { width: 320, height: 568 }]) for (const four of [false, true, 'long']) for (const verdict of ['right', 'wrong']) {
      const name = `${vp.width}px ${four === 'long' ? 'long question' : four ? 'four answers' : 'one answer'} ${verdict}`;
      await gran.setViewportSize(vp);
      await G(four => { const g = Host.game; g.judging = null; g.q = { ...window.__q, ...(four === 'long' ? { q: 'A long question that goes on and on for a while, '.repeat(6) } : {}), opts: four ? [window.__q.answer, 'One', 'Two', 'Three'] : null }; Host.update(); }, four);
      await waitFor(() => gran.evaluate(four => !!document.querySelector('.sl-opts') === !!four && (four !== 'long' || /on and on/.test(document.body.innerText)) && !/Undo/.test(document.body.innerText), four));
      await sleep(150);
      await gran.evaluate(() => { const c = document.querySelector('.content'); c.scrollTop = c.scrollHeight; });   // a long question: scroll down to the buttons
      const phone = await spots(gran, '[data-btn]'), screen = await spots(tv, '#hostHeader [data-act=judge]');
      await G(v => Host.game.judge(v === 'right', Host.players.find(p => p.name === 'Ben').pid), verdict);
      await waitFor(() => gran.evaluate(() => /Undo/.test(document.body.innerText)));
      await waitFor(() => tv.evaluate(() => !!document.querySelector('[data-act=undoJudge]')));
      await sleep(150);
      if (four === 'long' && !(await gran.evaluate(() => document.querySelector('.content').scrollTop > 0)) && vp.width === 320) bad.push(`${name}: not long enough to scroll`);
      if (four) { await shot(gran, `judged-phone-${vp.width}-${four}-${verdict}`); await shot(tv, `judged-tv-${verdict}`); }
      if (JSON.stringify(await spots(gran, '[data-btn]')) !== JSON.stringify(phone)) bad.push(`${name}: the phone's buttons moved`);
      if (JSON.stringify(await spots(tv, '#hostHeader [data-act=judge]')) !== JSON.stringify(screen)) bad.push(`${name}: the TV's buttons moved`);
      for (const [p, list] of [[gran, phone], [tv, screen]]) for (const at of list.flatMap(inside)) {
        await p.mouse.click(...at);
        await sleep(40);
        if (!(await held())) { bad.push(`${name}: a tap at ${at} on the ${p === tv ? 'TV' : 'phone'} undid it`); break; }
      }
      const undo = await gran.evaluate(() => { const b = [...document.querySelectorAll('[data-btn]')].find(b => /Undo/.test(b.innerText)), r = b?.getBoundingClientRect(); return !!r && r.top >= Math.max(innerHeight - 80, document.querySelector('.content').getBoundingClientRect().bottom) && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b; });
      if (!undo) bad.push(`${name}: Undo isn't along the bottom of the phone, clear of the buttons`);
    }
    // The TV's own Undo still works.
    await tv.click('[data-act=undoJudge]', { timeout: 3000 }).catch(() => {});
    if (await held()) bad.push("the TV's Undo does nothing");
    await gran.setViewportSize(size);
    await G(() => { const g = Host.game; clearTimeout(g.timer); g.judging = null; Judging.HOLD_MS = window.__hold; g.q = window.__q; Host.update(); });
    return bad;
  })();
  check(!sameSpot.length, `a second person pressing the same button doesn't press Undo: nothing moves, on the phones or the TV${sameSpot.length ? ` (${sameSpot.length}): ` + sameSpot.slice(0, 6).join(' | ') : ''}`);
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-btn]').length === 2));
  await gran.click('[data-btn="1"]'); // Wrong, for real
  check(await waitFor(() => G(lid => Host.game.P(lid)[0] === 1 && Host.game.phase === 'roll', lid), 10000), 'wrong answer (after a moment to undo): the piece goes back to where it was');
  check(await G(lid => Host.game.form?.[lid]?.wrong === 1 && Catchup.level(Host.game, lid) === 'medium', lid), 'catch-up: one wrong answer counts, but the questions stay as they were');

  // Bump: Gran lands on a plain square where Ben is.
  const gid = await id('Gran'), bid = await id('Ben');
  await G(([gid, bid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 1; g.P(gid)[1] = 30; g.P(bid)[1] = 6; g.nextDice = [5]; g.phase = 'roll'; Host.update(); }, [gid, bid]);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  check(await gran.evaluate(() => document.body.innerText.includes('Sends Ben back to the start')), 'the button warns that it sends Ben back');
  check(await gran.evaluate(() => document.body.innerText.includes('1 → 6')), 'the piece buttons say where it goes');
  await shot(gran, 'snakes-phone-choose');
  await shot(tv, 'snakes-tv-choose');
  await gran.click('[data-opt="0"]');
  check(await waitFor(() => G(bid => Host.game.P(bid)[1] === 1, bid), 6000), "Gran lands on Ben's square and Ben's piece goes back to the start");

  // Two players' pieces on square 6: Gran chooses who goes back (Lily), and only one goes.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid, bid, lid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 1; g.P(gid)[1] = 30; g.P(bid)[0] = 6; g.P(lid)[1] = 6; g.nextDice = [5]; g.phase = 'roll'; Host.update(); }, [gid, bid, lid]);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('[data-opt]').length === 2));
  check(await gran.evaluate(() => document.body.innerText.includes('Ben or Lily (you choose)')), 'the button says it sends Ben or Lily back, and you choose');
  await gran.click('[data-opt="0"]');
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('Who goes back to the start'))), "Gran's phone asks who goes back");
  check(await lily.evaluate(() => document.body.innerText.includes('Gran is choosing')), "the others see that Gran is choosing");
  await shot(gran, 'snakes-phone-bump');
  const lilyBtn = await gran.evaluate(() => [...document.querySelectorAll('[data-opt]')].findIndex(b => b.innerText.includes('Lily')));
  await gran.click(`[data-opt="${lilyBtn}"]`);
  check(await waitFor(() => G(([bid, lid]) => Host.game.P(lid)[1] === 1 && Host.game.P(bid)[0] === 6, [bid, lid]), 6000), 'Lily goes back to the start and Ben stays: 2 pieces on the square');

  // Two of Ben's pieces on square 6: just one goes back.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid, bid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 1; g.P(bid)[0] = 6; g.P(bid)[1] = 6; g.nextDice = [5]; g.phase = 'roll'; Host.onAction(HOST_ACTOR, 'roll'); }, [gid, bid]);
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(bid => Host.game.phase !== 'moving' && Host.game.P(bid).filter(x => x === 6).length === 1 && Host.game.P(bid).includes(1), bid), 6000), "both of Ben's pieces there: only one goes back");

  // Safe square 22 with 2 pieces on it is full.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid, bid, lid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 20; g.P(gid)[1] = 1; g.P(bid)[0] = 22; g.P(lid)[0] = 22; g.nextDice = [2]; g.phase = 'roll'; Host.onAction(HOST_ACTOR, 'roll'); }, [gid, bid, lid]);
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  check(await G(() => !Host.game.moves[0].ok && /full/.test(Host.game.moves[0].note) && Host.game.moves[1].ok), "a full safe square can't be moved onto");
  await G(() => Host.onAction(HOST_ACTOR, 'skip'));

  // Ladder: 4 climbs to 18, a question. Wrong slides back down and returns to 1; right stays on 18.
  for (const right of [false, true]) {
    await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
    await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 1; g.P(gid)[1] = 1; g.nextDice = [3]; g.phase = 'roll'; Host.onAction(HOST_ACTOR, 'roll'); }, [gid]);
    await waitFor(() => G(() => Host.game.phase === 'choose'));
    if (!right) check(await G(() => /Ladder up to 18, if you answer/.test(Host.game.moves[0].note)), 'the button says the ladder needs a right answer');
    await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
    check(await waitFor(() => G(gid => Host.game.phase === 'question' && Host.game.P(gid)[0] === 18, gid), 8000), 'a ladder climbs to 18 and asks a question');
    await G(r => Host.onAction(HOST_ACTOR, 'judge', r ? 'right' : 'wrong'), right);
    check(await waitFor(() => G(([gid, want]) => Host.game.phase === 'roll' && Host.game.P(gid)[0] === want, [gid, right ? 18 : 1]), 10000 + 3000),  // + the Undo wait
      right ? '…right: the piece stays at the top' : '…wrong: the piece goes back to square 1');
  }

  // Snake: square 16 slides to 6.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 14; g.nextDice = [2]; g.phase = 'roll'; Host.update(); }, [gid]);
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-roll]')));
  await gran.click('[data-roll]');
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(gid => Host.game.P(gid)[0] === 6, gid), 6000), 'the snake on 16 slides down to 6');

  // No exact roll needed: from 46, a 6 (or a 4) stops at the finish, 50.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 46; g.nextDice = [6]; g.phase = 'roll'; Host.update(); }, [gid]);
  await G(() => Host.onAction(HOST_ACTOR, 'roll'));
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  check(await G(() => { const m = Host.game.moves[0]; return m.to === 50 && m.path.join() === '47,48,49,50' && m.note.includes('finish'); }), 'a roll bigger than needed stops at the finish');
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(gid => Host.game.P(gid)[0] === 50 && Host.game.phase === 'roll', gid), 8000), '…and the piece stays there');

  // Full game, the first piece home: no final question, it just waits at the finish.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 6000);
  await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 46; g.P(gid)[1] = 1; g.nextDice = [4]; g.phase = 'roll'; Host.update(); }, [gid]);
  await G(() => Host.onAction(HOST_ACTOR, 'roll'));
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
  check(await waitFor(() => G(gid => Host.game.phase === 'roll' && Host.game.turnPid !== gid && Host.game.P(gid)[0] === 50, gid), 8000),
    'full game: the first piece home needs no final question');

  // Win: piece 2 already finished, piece 1 on 46 rolls a 4. The others choose a final
  // question: wrong sends the piece back to 46, right wins.
  for (const right of [false, true]) {
    await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
    await G(([gid]) => { const g = Host.game; g.turnPid = gid; g.P(gid)[0] = 46; g.P(gid)[1] = 50; g.nextDice = [4]; g.phase = 'roll'; Host.update(); }, [gid]);
    await G(() => Host.onAction(HOST_ACTOR, 'roll'));
    await waitFor(() => G(() => Host.game.phase === 'choose'));
    if (!right) {
      check(await G(() => !Host.game.moves[1].ok), "a finished piece can't move");
      check(await G(() => /final question/.test(Host.game.moves[0].note)), 'the move says the finish needs a final question');
      await shot(tv, 'snakes-tv-late');
    }
    await G(() => Host.onAction(HOST_ACTOR, 'piece', '0'));
    check(await waitFor(() => G(() => Host.game.phase === 'finalpick'), 8000) && !(await G(() => Host.game.over)),
      'the winning move stops at the finish for the others to choose a final question');
    check(await waitFor(() => ben.evaluate(() => document.querySelectorAll('.pbtn').length === 6 && document.body.innerText.includes('final question'))),
      "Ben's phone offers the 6 categories");
    check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('The others are choosing'))),
      "Gran's phone says the others are choosing");
    if (!right) { await shot(tv, 'snakes-tv-finalpick'); await shot(ben, 'snakes-phone-finalpick'); }
    // Gran can't choose her own question.
    await G(gid => Host.onAction(Host.player(gid), 'finalCat', 'geo'), gid);
    check(await G(() => Host.game.phase === 'finalpick'), "the player who reached the finish can't choose the category");
    await ben.click('.pbtn >> nth=3');   // Music
    check(await waitFor(() => G(() => Host.game.phase === 'question' && Host.game.q.final && Host.game.q.cat === 'music'), 6000),
      "Ben chooses Music, and Gran gets a final Music question");
    check(await waitFor(() => lily.evaluate(() => !!document.querySelector('.sl-pa, .sl-opts .right'))), "Lily's phone has the question and its answer");
    await G(r => Host.onAction(HOST_ACTOR, 'judge', r ? 'right' : 'wrong'), right);
    if (right) {
      check(await waitFor(() => G(() => Host.game.over && Host.game.winners.length === 1), 6000 + 3000), '…right: both pieces at the finish, Gran wins');
    } else {
      check(await waitFor(() => G(gid => Host.game.phase === 'roll' && Host.game.turnPid !== gid && Host.game.P(gid)[0] === 46 && !Host.game.over, gid), 10000 + 3000),
        '…wrong: the piece goes back to 46 and the game carries on');
    }
  }
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('You won'))), "Gran's phone says she won");

  // Fit check at common TV sizes, with the board drawn mid-game.
  await tv.click('[data-act=again]');
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  for (const [w, h] of [[1366, 768], [1280, 720], [1920, 1080]]) {
    await tv.setViewportSize({ width: w, height: h });
    await sleep(250);
    const r = await tv.evaluate(() => {
      const m = document.querySelector('.host main'), hd = document.querySelector('.host header');
      return { main: m.scrollHeight <= m.clientHeight + 2, side: hd.scrollWidth <= hd.clientWidth + 2 };
    });
    check(r.main && r.side, `${w}×${h}: the board and the header's status line fit`);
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
    const m = document.querySelector('.host main'), hd = document.querySelector('.host header');
    const cell = [...document.querySelectorAll('.sl-cell')].find(c => c.querySelectorAll('.sl-piece').length > 10);
    const spill = cell ? cell.querySelector('.sl-stack').getBoundingClientRect().height > cell.getBoundingClientRect().height + 2 : true;
    return m.scrollHeight <= m.clientHeight + 2 && hd.scrollWidth <= hd.clientWidth + 2 && !spill;
  });
  for (const ph of ['choose', 'question', 'finalpick']) {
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

  await G(() => window.__drawAny());

  // Hard questions (someone on a streak): four answers on every phone, the right one marked
  // on everyone's but the player answering's, and it all fits. Tried with the longest.
  const hardQ = await G(gid => {
    const g = Host.game;
    clearTimeout(g.timer);
    g.turnPid = gid; Host.player(gid).easy = false; g.judging = null;
    g.form = { [gid]: { down: 0, wrong: 0, right: 0 } };
    g.move = { i: 0, from: 1, to: 2, path: [2] };
    g.ask('geo');
    const drawn = g.q.level === 'hard' && g.q.opts.length === 4 && g.q.opts.includes(g.q.answer);
    const len = r => r.join('').length, all = [TRIVIA_HARD, TRIVIA_MEDIUM, TRIVIA_EASY].flatMap(b => Object.values(b).flat());
    const row = [TRIVIA_HARD, TRIVIA_MEDIUM, TRIVIA_CATALAN.hard, TRIVIA_CATALAN.medium].flatMap(b => Object.values(b).flat()).concat(all.filter(r => Blind.needsChoices(r[0]))).sort((a, b) => len(b) - len(a))[0];
    g.q = { ...g.q, q: row[0], answer: row[1], opts: row.slice(1) };
    Host.update(); Host.render();
    return { drawn, tv: /🔥 harder/.test(document.querySelector('.sl-status').innerText), opts: row.slice(1), said: document.querySelector('.sl-status').innerText, clean: !row.slice(1).some(o => document.body.innerText.includes(o)) };
  }, await id('Gran'));
  check(hardQ.drawn && hardQ.tv && hardQ.clean, 'on a streak: a hard question with four answers, marked 🔥 on the TV (which shows no answers)' + (hardQ.drawn && hardQ.tv && hardQ.clean ? '' : ': ' + JSON.stringify(hardQ)));
  const optsOn = p => p.evaluate(() => ({ n: [...document.querySelectorAll('.sl-opts span')].map(s => s.innerText.replace(/^\S+\s*/, '').trim()), right: document.querySelectorAll('.sl-opts .right').length, ticks: document.querySelectorAll('.sl-opts')[0]?.innerText.includes('✅') }));
  await waitFor(() => lily.evaluate(() => document.querySelectorAll('.sl-opts span').length === 4));
  const granO = await optsOn(gran), lilyO = await optsOn(lily);
  check(granO.n.join() === hardQ.opts.join() && !granO.right && !granO.ticks, "…Gran's phone shows the four answers, without saying which is right");
  check(lilyO.n.join() === hardQ.opts.join() && lilyO.right === 1 && lilyO.ticks, "…Lily's shows the same four, with the right one marked");
  const sizes = [gran.viewportSize(), lily.viewportSize()];
  for (const [w, h] of [[390, 664], [360, 640]]) for (const [n, p] of [['answering', gran], ['judging', lily]]) {
    await p.setViewportSize({ width: w, height: h });
    await sleep(200);
    check(await p.evaluate(() => { const b = [...document.querySelectorAll('.bigmsg, [data-btn]')].map(e => e.getBoundingClientRect()); return Math.max(...b.map(r => r.bottom)) <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }),
      `…and the longest one fits a ${w}×${h} phone (${n})`);
    await shot(p, `snakes-phone-four-${n}-${w}`);
  }
  await gran.setViewportSize(sizes[0]); await lily.setViewportSize(sizes[1]);
  check(await tv.evaluate(() => {
    const q = Host.game.q, was = Speech.mode, said = ['question', 'all'].map(m => { Speech.mode = m; return FourAnswers.spoken(q); });
    Speech.mode = was;
    return said[0] === q.q && q.opts.every(o => said[1].includes(o));
  }), '…and the TV reads the four answers out when it is set to read them');

  // An ordinary medium question has four answers too, and while a ✅ / ❌ can still be undone
  // the player answering isn't shown which was right.
  const medQ = await G(gid => {
    const g = Host.game, keepHold = Judging.HOLD_MS;
    g.form = {}; g.judging = null;
    do g.ask('geo'); while (!TRIVIA_MEDIUM.geo.some(r => r[0] === g.q.q));
    Judging.HOLD_MS = 60000; window.__hold = keepHold;
    return { opts: g.q.opts, level: g.q.level, answer: g.q.answer, q: g.q.q };
  }, await id('Gran'));
  check(medQ.level === 'medium' && medQ.opts?.length === 4 && medQ.opts.includes(medQ.answer), 'a medium question comes with four answers');
  await waitFor(() => lily.evaluate(q => document.body.innerText.includes(q) && !!document.querySelector('.sl-opts'), medQ.q));
  await waitFor(() => gran.evaluate(q => document.body.innerText.includes(q) && !!document.querySelector('.sl-opts'), medQ.q));
  const granM = await optsOn(gran), lilyM = await optsOn(lily);
  check(granM.n.join() === medQ.opts.join() && !granM.right && !granM.ticks && lilyM.n.join() === medQ.opts.join() && lilyM.right === 1, "…on Gran's phone with none marked, and on Lily's with the right one marked");
  check(await lily.evaluate(() => /Read it all out/.test(document.body.innerText)), "…and Lily's phone says to read it all out");
  await lily.click('[data-btn="1"]');   // Wrong
  check(await waitFor(() => gran.evaluate(q => /Wrong/.test(document.body.innerText) && document.body.innerText.includes(q), medQ.q))
    && await gran.evaluate(() => !document.querySelector('.sl-opts .right, .sl-pa')) , "…and after Wrong is pressed, Gran's phone still doesn't say which was right");
  await G(() => { Judging.undo(Host.game); Judging.HOLD_MS = window.__hold; });

  const heard = await tv.evaluate(() => [...new Set(Sfx.log)].sort().join(','));
  check(heard === 'bump,dice,ladder,right,snake,step,wrong', `the TV played every sound effect (${heard})`);
  check(await gran.evaluate(() => !Sfx.log.includes('dice')), "the phone doesn't rattle the dice too (the TV does)");

  // Quick game: one piece each (Christmas 2026: two took too long), so nothing to choose.
  await tv.evaluate(() => { window.__said = []; Host.startGame('snakes-quick'); });
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  check(await G(() => Host.players.length === 8 && Host.players.every(p => Host.game.P(p.pid).join() === '1') && document.querySelectorAll('.sl-piece').length === 8 && !document.querySelector('.sl-token b')),
    'quick game: 8 players have one piece each, with no piece numbers');
  check(await G(() => /move your piece/.test(window.__said[0]) && !/two pieces/.test(window.__said[0])), '…and the introduction says so');
  check(await G(() => Host.game.whereText(Host.game.turnPid) === 'square 1' && !/Piece 1/.test(JSON.stringify(Host.players.map(p => Host.game.viewFor(p))))), '…and the phones just say which square');
  await G(() => { const g = Host.game; window.__p1 = g.turnPid; g.nextDice = [5]; Host.onAction(HOST_ACTOR, 'roll'); });
  await waitFor(() => G(() => Host.game.phase === 'choose'));
  check(await G(() => Host.game.moves.length === 1 && Host.game.auto === 0 && Host.game.viewFor(Host.player(window.__p1)).kind === 'message'), 'a roll offers no choice of piece…');
  check(await waitFor(() => G(() => Host.game.P(window.__p1).join() === '6' && Host.game.phase === 'roll' && Host.game.turnPid !== window.__p1), 8000), '…the piece moves by itself, and the next player rolls');
  // Landing on that piece sends it back.
  await G(() => { Host.game.nextDice = [5]; Host.onAction(HOST_ACTOR, 'roll'); });
  check(await waitFor(() => G(() => Host.game.P(window.__p1).join() === '1'), 8000), '…and landing on someone sends their only piece back to the start');

  // Quick game: the first to the finish wins.
  await tv.evaluate(() => Host.startGame('snakes-quick'));
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  await G(() => { const g = Host.game; g.P(g.turnPid)[0] = 46; g.nextDice = [4]; Host.onAction(HOST_ACTOR, 'roll'); });
  check(await waitFor(() => G(() => Host.game.phase === 'finalpick'), 8000), 'quick game: the first piece at the finish gets a final question');
  await G(() => Host.onAction(HOST_ACTOR, 'finalCat', 'sport'));   // the TV's buttons choose too
  check(await waitFor(() => G(() => Host.game.phase === 'question' && Host.game.q.cat === 'sport')), "…the TV's buttons can choose it");
  await G(() => Host.onAction(HOST_ACTOR, 'judge', 'right'));
  check(await waitFor(() => G(() => Host.game.over && Host.game.winners.length === 1), 6000 + 3000), '…and a right answer wins');

  // The player at the finish is removed while the others choose: the game moves on.
  await tv.evaluate(() => Host.startGame('snakes-quick'));
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  const gone = await G(() => { const g = Host.game; clearTimeout(g.timer); g.move = { i: 0, from: 46, to: 50, path: [47, 48, 49, 50] }; g.P(g.turnPid)[0] = 50; g.finalPick(); return g.turnPid; });
  await G(pid => Host.removePlayer(pid), gone);
  check(await waitFor(() => G(pid => Host.game.phase === 'roll' && Host.game.turnPid && Host.game.turnPid !== pid, gone), 6000),
    'the player at the finish is removed while the others choose: the next player rolls');

  // A removed bump victim must not stay in the choice (and must not be bumpable).
  await tv.evaluate(() => Host.startGame('snakes-quick'));
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  const bumpPids = await G(() => Host.players.slice(0, 3).map(p => p.pid));
  await G(([a, b, c]) => {
    const g = Host.game;
    g.turnPid = a; g.move = { i: 0 };
    g.P(a)[0] = 10; g.P(b)[0] = 10; g.P(c)[0] = 10;
    g.pending = { said: '', again: false, victims: [{ pid: b, i: 0 }, { pid: c, i: 0 }] };
    g.phase = 'bump';
  }, bumpPids);
  await G(pid => Host.removePlayer(pid), bumpPids[1]);
  check(await G(c => Host.game.pending?.victims.length === 1 && Host.game.pending.victims[0].pid === c, bumpPids[2]),
    'removing a bump victim takes them out of the choice');
  await G(() => Host.game.pickBump(0));
  check(await G(() => /sent .* back to the start/.test(Host.game.msg) && !/Someone/.test(Host.game.msg)),
    'the remaining victim, not the removed player, is bumped');

  // 🌱 Easier questions: the switch in the TV's player list picks the bank for whoever answers.
  check(await tv.evaluate(() => {
    const g = Host.game, me = Host.players[0], was = me.easy, turn = g.turnPid, q = g.q, ph = g.phase;
    g.turnPid = me.pid;
    me.easy = true;
    const inEasy = [...Array(20)].every(() => { g.ask('geo'); return TRIVIA_EASY.geo.some(x => x[0] === g.q.q); });
    me.easy = false;
    const has = (bank, q) => bank.some(x => x[0] === q);
    store.set('bdg-used-medium-geo', []);   // earlier checks may have used them all
    const mix = [...Array(20)].map(() => { g.ask('geo'); return g.q.q; });
    const inMix = mix.every(q => has(TRIVIA_MEDIUM.geo, q) || has(TRIVIA_EASY.geo, q)) && mix.some(q => has(TRIVIA_MEDIUM.geo, q));
    const choices = [...Array(60)].every(() => { g.ask('hist'); return (has(TRIVIA_MEDIUM.hist, g.q.q) || Blind.needsChoices(g.q.q)) === !!g.q.opts && (!g.q.opts || (g.q.opts.length === 4 && g.q.opts.includes(g.q.answer))); });
    me.easy = was; g.turnPid = turn; g.q = q; g.phase = ph; Host.update();
    return inEasy && inMix && choices;
  }), 'a player with easier questions gets the easy bank, and one without gets medium and easy mixed (the medium ones, dates and Prime Ministers with four answers, the easy ones without)');

  // Sent back to the start while everyone else is near the end: easy questions until caught up.
  for (const need of [1, 2]) {
    const bad = await tv.evaluate(need => {
      const [a, b, c] = Host.players.slice(0, 3).map(p => p.pid), was = Host.game, bad = [], say = Speech.say;
      const eq = (got, want, what) => { if (got !== want) bad.push(`${what}: ${got}, not ${want}`); };
      Speech.say = () => {};
      const g = Host.game = new SnakesGame(Host, need);
      const put = (pid, n) => { g.pieces[pid] = Array(need).fill(n); };
      for (const p of Host.players.slice(3)) put(p.pid, 48);   // everyone else: near the end
      const level = () => { g.startTurn(a); g.ask('geo'); return g.q.level; };
      // b lands on a (all of a's pieces, one at a time): the real way to be sent back.
      const bump = () => { g.turnPid = b; g.move = { i: 0 }; for (let i = 0; i < need; i++) g.afterBump('', false, { pid: a, i }); clearTimeout(g.timer); };
      const reset = (x, y, form) => { g.sentBack = {}; g.form = form ? { [a]: { down: form === 'hard' ? 0 : 1, wrong: 0, right: 0 } } : {}; put(a, 40); put(b, x); put(c, y); };

      reset(40, 45, 'hard'); eq(level(), 'hard', 'not sent back');
      bump(); eq(level(), 'easy', 'sent back, others near the end');
      eq([...Array(30)].every(() => { g.ask('geo'); return TRIVIA_EASY.geo.some(x => x[0] === g.q.q); }), true, 'only easy ones');
      // Right answers meanwhile don't move their ordinary level.
      reset(40, 45, 'medium'); bump();
      for (let k = 0; k < 3; k++) { g.startTurn(a); g.move = { i: 0, from: 1, to: 2, path: [2] }; g.ask('geo'); g.judgeNow(true); clearTimeout(g.timer); }
      put(a, 20); eq(level(), 'easy', 'still behind');
      put(b, 25); eq(level(), 'easy', 'still behind, though someone slid down');
      put(a, 25); eq(level(), 'medium', 'caught up with the last of the others: as before');
      put(a, 10); eq(level(), 'medium', 'and it is over, even after a snake');
      reset(20, 45); bump(); eq(level(), 'medium', 'sent back, but someone else is not near the end');
      put(b, 33); eq(level(), 'easy', 'until they are too');
      reset(40, 45); put(a, 5); eq(level(), 'medium', 'behind, but never sent back');
      // Two sent back, one after the other: the second doesn't end the first one's easy questions.
      reset(40, 45); bump(); g.turnPid = b; g.move = { i: 0 };
      for (let i = 0; i < need; i++) g.afterBump('', false, { pid: c, i });
      clearTimeout(g.timer); put(a, 10); eq(level(), 'easy', 'someone else sent back too');
      g.startTurn(c); g.ask('geo'); eq(g.q.level, 'easy', 'and so are theirs');
      // A young player: easy as well, and their own level carries on afterwards.
      const p = Host.player(a), young = p.easy;
      p.easy = true; reset(40, 45); g.form = { [`young:${a}`]: { down: 1, wrong: 0, right: 0 } }; bump();
      eq(level(), 'easy', 'young player'); put(a, 41); eq(level(), 'medium', 'young player, caught up');
      p.easy = young;
      clearTimeout(g.timer); Speech.say = say; Host.game = was; Host.update();
      return bad;
    }, need);
    check(!bad.length, `${need === 1 ? 'quick' : 'full'} game: sent back to the start with everyone else near the end, the questions stay easy until they catch up${bad.length ? ': ' + bad.join(' | ') : ''}`);
  }

  // Catch-up (beta test: the harder questions were too hard for some): two wrong in a row
  // and the questions go down a level (medium to easy), two right in a row back up.
  check(await tv.evaluate(() => {
    const g = {}, L = { hard: 'H', medium: 'm', easy: 'E' };
    const run = answers => answers.map(right => { Catchup.record(g, 'x', right); return L[Catchup.level(g, 'x')]; }).join('');
    const out = [
      run([false, true, false]) === 'mmm',   // not two wrong in a row
      run([false]) === 'E',                  // now two in a row: easy
      run([true, false, true]) === 'EEE',    // not two right in a row
      run([false, false]) === 'EE',          // and no lower than that
      run([true, true]) === 'Em',            // two right: back up to medium
      run([true, true]) === 'mH',            // two more right in a row, on medium: hard
      run([true, true]) === 'HH',            // and there they stay
      run([false]) === 'm',                  // until one wrong: medium
      run([true, false, true]) === 'mmm',    // not two right in a row
      run([true]) === 'H',                   // now two: hard again
      Catchup.level({}, 'x') === 'medium',   // a new game starts on medium
    ];
    return out.every(Boolean) ? true : out.join();
  }) === true, 'catch-up: two wrong in a row goes down to easy, two right in a row back up to medium, two more up to hard, one wrong back');
  // A 🌱 young player starts on the easier questions and can climb to medium, but no higher.
  check(await tv.evaluate(() => {
    const g = {}, L = { hard: 'H', medium: 'm', easy: 'E' };
    const run = answers => answers.map(right => { Catchup.record(g, 'x', right, true); return L[Catchup.level(g, 'x', true)]; }).join('');
    const out = [
      Catchup.level({}, 'x', true) === 'easy',  // starts on the easier questions
      run([true, false, true]) === 'EEE',       // not two right in a row
      run([true]) === 'm',                      // now two right: medium
      run([true, true, true, true]) === 'mmmm', // and no higher
      run([false, true, false]) === 'mmm',      // not two wrong in a row
      run([false]) === 'E',                     // two wrong: back to easier
      run([false, false]) === 'EE',             // and no lower
      Catchup.level(g, 'x') === 'medium',       // their ordinary level is kept apart
    ];
    return out.every(Boolean) ? true : out.join();
  }) === true, 'catch-up for a 🌱 young player: starts easier, two right in a row moves up to medium (never higher), two wrong back down');
  check(await tv.evaluate(() => {
    const g = Host.game, me = Host.players[0], was = me.easy, turn = g.turnPid, q = g.q, ph = g.phase, form = g.form, rec = Catchup.record;
    g.turnPid = me.pid; me.easy = true; g.form = {};
    const easier = [...Array(20)].every(() => { g.ask('geo'); return g.q.level === 'easy' && TRIVIA_EASY.geo.some(x => x[0] === g.q.q); });
    g.form = { [`young:${me.pid}`]: { down: 1, wrong: 0, right: 0 } };
    const medium = [...Array(20)].every(() => { g.ask('geo'); return g.q.level === 'medium' && !g.q.easier; });
    // Judging their answer moves their young level (stopped straight after, so nothing else changes).
    let got = null;
    Catchup.record = (...a) => { got = a; throw 'stop'; };
    try { g.judgeNow(true); } catch (e) { if (e !== 'stop') throw e; }
    Catchup.record = rec;
    const recorded = got && got[1] === me.pid && got[2] === true && got[3] === true;
    me.easy = was; g.turnPid = turn; g.q = q; g.phase = ph; g.form = form; Host.update();
    return easier && medium && recorded;
  }), 'a 🌱 young player gets easier questions to start with, medium once they climb, and their answers count towards it');
  check(await tv.evaluate(() => {
    const g = Host.game, me = Host.players[0], was = me.easy, turn = g.turnPid, q = g.q, ph = g.phase, form = g.form;
    g.turnPid = me.pid; me.easy = false;
    g.form = { [me.pid]: { down: 2, wrong: 0, right: 0 } };
    const easier = [...Array(20)].every(() => { g.ask('geo'); return g.q.level === 'easy' && TRIVIA_EASY.geo.some(x => x[0] === g.q.q); });
    g.ask('geo');
    Host.render();
    const tvSays = /🌱 easier/.test(document.querySelector('.sl-status')?.innerText || '');
    const phoneSays = /🌱/.test(g.viewFor(me).head);
    g.form = {};
    g.ask('geo');
    const normal = g.q.level === 'medium' && !g.q.easier;
    me.easy = was; g.turnPid = turn; g.q = q; g.phase = ph; g.form = form; Host.update();
    return easier && tvSays && phoneSays && normal;
  }), 'catch-up: a player who keeps getting it wrong gets easy questions, marked 🌱 on the TV and their phone');
  check(await tv.evaluate(async () => {
    const p = Host.players[0], was = !!p.easy;
    const click = async () => {
      document.querySelector('#app').insertAdjacentHTML('beforeend', '<div id="__lob">' + Host.renderLobby() + '</div>');
      document.querySelector(`#__lob [data-act=easy][data-val="${p.pid}"]`).click();
      await new Promise(r => setTimeout(r, 50));
      document.getElementById('__lob')?.remove();
    };
    await click();
    const on = Host.player(p.pid).easy === !was && store.get('bdg-host').players[0].easy === !was;
    await click();
    return on && Host.player(p.pid).easy === was;
  }), 'the lobby switch toggles easier questions, and the TV remembers it');

  // stop() must forget the old roll id, so the same roll can be shown again
  // (a WebGL context restore, or a phone leaving and rejoining mid-roll).
  check(await tv.evaluate(async () => {
    if (!Dice3D.ready) return true;
    Dice3D.roll('same-id', 5, 100);
    await new Promise(r => setTimeout(r, 250));
    const first = Dice3D.showing();
    Dice3D.stop();
    Dice3D.roll('same-id', 5, 100);
    await new Promise(r => setTimeout(r, 100));
    return first && Dice3D.showing();
  }), 'the 3D dice can show the same roll again after stop()');

  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  await browser.close();
  process.exit(failures ? 1 : 0);
})();
