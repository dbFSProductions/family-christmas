// Checks the "How to play" card (RulesCard in js/host.js): with the TV's voice off nobody
// hears the rules, so a game picked from the menu shows them first, on the TV and the
// phones, until someone presses Ready. With the voice on, games start straight away.
// Run: python3 -m http.server 8080 (in this folder), then node tests/rulescard.js [screenshot-folder]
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
  await tv.goto(`${BASE}?host&local&code=RULE`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const phones = [];
  for (const name of ['Gran', 'Ben']) {
    const p = await page({ width: 390, height: 760 });
    await p.goto(`${BASE}?join=RULE&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    phones.push(p);
  }
  const [gran, ben] = phones;
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 2)), '2 players join');
  const G = fn => tv.evaluate(fn);

  // The full screen button: corners pointing out to go in, and in to leave, in the lobby
  // and in a game, however full screen is left.
  const fsButton = async where => {
    const look = () => G(() => { const b = document.querySelector('[data-act=fullscreen]'), r = b.querySelector('svg').getBoundingClientRect();
      return { label: b.getAttribute('aria-label'), icon: b.querySelector('path').getAttribute('d'), full: !!document.fullscreenElement, ok: r.width > 8 && r.height < b.getBoundingClientRect().height }; });
    const is = (full, label) => waitFor(async () => { const l = await look(); return l.full === full && l.label === label; }, 5000);
    const before = await look();
    await shot(tv, `fullscreen-${where}-off`);
    await tv.click('[data-act=fullscreen]');
    const on = await is(true, 'Leave full screen'), during = await look();
    await shot(tv, `fullscreen-${where}-on`);
    await tv.click('[data-act=fullscreen]');
    const off = await is(false, 'Full screen'), after = await look();
    await tv.click('[data-act=fullscreen]');
    await is(true, 'Leave full screen');
    await G(() => document.exitFullscreen());   // as Esc does: without the button
    const esc = await is(false, 'Full screen');
    check(before.label === 'Full screen' && on && off && esc && during.icon !== before.icon && after.icon === before.icon && before.ok && during.ok,
      `${where}: the full screen button shows its other icon while full screen, and goes back`);
  };
  await fsButton('lobby');

  // Every game on the menu has its rules written down, except Name That Tune, whose
  // own first screen explains how it's played.
  check(await G(() => GAME_LIST.filter(g => g.id !== 'music').every(g => Array.isArray(g.rules) && g.rules.length >= 3)),
    'every game but Name That Tune has its rules written down');

  // Voice off: picking a game on the TV shows "How to play" first.
  await tv.click('[data-act=startGame][data-val=trivia-quick]');
  check(await waitFor(() => G(() => Host.game instanceof RulesCard)), 'voice off: the game waits on "How to play"');
  check(await waitFor(() => G(() => {
    const t = document.querySelector('.rules-card')?.innerText || '';
    return t.includes('How to play') && t.includes('6 points wins its') && t.includes('first to win 3');
  })), 'the TV shows the rules');
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('How to play') && document.body.innerText.includes('Take turns to choose a category'))),
    "Gran's phone shows the rules too");
  await shot(tv, 'rules-tv');
  await fsButton('game');
  await shot(gran, 'rules-phone');
  // The TV fits the card without scrolling.
  check(await G(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; }), 'the card fits on the TV');
  await sleep(1500);
  check(await G(() => Host.game instanceof RulesCard), 'and it waits: the game does not start by itself');

  // Ready on a phone starts the game.
  await ben.click('.pbig.good');
  check(await waitFor(() => G(() => Host.game instanceof TriviaGame)), 'Ready on a phone starts the game');
  check(await waitFor(() => gran.evaluate(() => !document.body.innerText.includes('How to play'))), "and Gran's phone moves on from the rules");

  // The menu from the card goes straight back, without "Stop this game?".
  await G(() => Host.onAction(HOST_ACTOR, 'menu'));
  await tv.click('[data-act=startGame][data-val=bluff-5]');
  check(await waitFor(() => G(() => Host.game instanceof RulesCard)), 'Bluff shows its rules too');
  let asked = false;
  tv.once('dialog', () => { asked = true; });
  await tv.click('[data-act=menu]');
  check(await waitFor(() => G(() => !Host.game)) && !asked, 'Menu from the rules goes back without asking');

  // Ready on the TV (the button, or Enter) starts it.
  await tv.click('[data-act=startGame][data-val=snakes-quick]');
  await waitFor(() => G(() => Host.game instanceof RulesCard));
  await tv.click('[data-act=rulesReady]');
  check(await waitFor(() => G(() => Host.game instanceof SnakesGame)), 'Ready on the TV starts the game');

  // Play again skips the rules: everyone has just played.
  await G(() => { Host.game.over = true; Host.onAction(HOST_ACTOR, 'again'); });
  check(await G(() => Host.game instanceof SnakesGame), 'Play again skips the rules');

  // Name That Tune has no card: it goes straight to its own first screen.
  await G(() => { Host.endGame(); Host.onAction(HOST_ACTOR, 'startGame', 'music'); });
  check(await G(() => Host.game instanceof MusicGame), 'Name That Tune starts straight away');

  // Every game's card fits on the TV and on a phone, the longest (Snakes) too.
  for (const id of await G(() => GAME_LIST.filter(g => g.rules).map(g => g.id))) {
    await tv.evaluate(id => { Host.endGame(); Host.onAction(HOST_ACTOR, 'startGame', id); }, id);
    await sleep(300);
    const tvFits = await G(() => { const m = document.querySelector('.host main'); return !!document.querySelector('.rules-card') && m.scrollHeight <= m.clientHeight + 2; });
    const phoneFits = await waitFor(() => gran.evaluate(() => {
      const b = document.querySelector('.pbig.good'); return !!document.querySelector('.bigmsg .rules-list') && !!b && b.getBoundingClientRect().bottom <= innerHeight;
    }), 3000);
    check(tvFits && phoneFits, `${id}: the rules fit on the TV and the phone`);
    if (id === 'snakes') { await shot(tv, 'rules-tv-snakes'); await shot(gran, 'rules-phone-snakes'); }
  }

  // With the voice on (any of the other three settings), the rules are read out instead.
  for (const mode of ['rules', 'question', 'all']) {
    await G(() => { Host.endGame(); Speech.say = () => {}; });
    await tv.evaluate(m => { Speech.mode = m; Host.onAction(HOST_ACTOR, 'startGame', 'trivia-quick'); }, mode);
    check(await G(() => Host.game instanceof TriviaGame), `voice "${mode}": no card, the game starts straight away`);
  }

  // Mid-game (beta test: some still weren't sure how to play): 📖 Rules on the TV and
  // on each phone shows them again over the game, which carries on underneath.
  await G(() => { Host.endGame(); Speech.mode = 'off'; Host.startGame('snakes-quick'); });
  check(await waitFor(() => G(() => Host.game instanceof SnakesGame && !!document.querySelector('#hostHeader [data-act=rules]'))), 'mid-game: a 📖 Rules button on the TV');
  await tv.click('#hostHeader [data-act=rules]');
  check(await waitFor(() => G(() => {
    const t = document.getElementById('rulesOverlay')?.innerText || '';
    return t.includes('How to play') && t.includes('Snakes & Questions') && t.includes('Snakes slide you down');
  })), 'the TV shows the rules of the game being played');
  await shot(tv, 'rules-again-tv');
  await G(() => Host.update());
  await sleep(300);
  check(await G(() => !!document.getElementById('rulesOverlay') && Host.game instanceof SnakesGame), 'they stay open while the game redraws, and the game carries on');
  check(await G(() => { const b = document.querySelector('#rulesOverlay .rules-box').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), 'they fit on the TV');
  await tv.click('#rulesOverlay [data-close-rules]');
  check(await waitFor(() => G(() => !document.getElementById('rulesOverlay'))), '"Got it" closes them');
  await tv.click('#hostHeader [data-act=rules]');
  await tv.keyboard.press('Escape');
  check(await waitFor(() => G(() => !document.getElementById('rulesOverlay'))), 'so does Escape');
  // Each phone has its own 📖, which only opens the rules on that phone.
  check(await waitFor(() => gran.evaluate(() => !!document.querySelector('.bar [data-rules]'))), "a 📖 button on Gran's phone");
  // A narrow phone with a long name, trophies and a score: the 📖 still leaves room for the name.
  await gran.setViewportSize({ width: 375, height: 760 });
  await G(() => { const g = Host.players.find(p => p.name === 'Gran'); g.name = 'Bartholomew'; Host.trophies = { Bartholomew: 12 }; Host.game.scoreFor = () => 120; Host.update(); });
  check(await waitFor(() => gran.evaluate(() => {
    const bar = document.querySelector('.bar'), name = bar?.querySelector('.name');
    return /Bartholomew/.test(name?.textContent) && !!bar.querySelector('[data-rules]') && name.getBoundingClientRect().width >= 40 && bar.scrollWidth <= bar.clientWidth + 1;
  })), 'on a narrow phone the bar fits, with room for the name');
  await G(() => { Host.players.find(p => p.name === 'Bartholomew').name = 'Gran'; Host.trophies = {}; delete Host.game.scoreFor; Host.update(); });
  await gran.setViewportSize({ width: 390, height: 760 });
  await gran.click('.bar [data-rules]');
  check(await waitFor(() => gran.evaluate(() => (document.getElementById('rulesOverlay')?.innerText || '').includes('Snakes slide you down'))), "Gran's phone shows the rules");
  check(await gran.evaluate(() => { const b = document.querySelector('#rulesOverlay [data-close-rules]').getBoundingClientRect(); return b.bottom <= innerHeight; }), '…and they fit on the phone');
  await shot(gran, 'rules-again-phone');
  check(await ben.evaluate(() => !document.getElementById('rulesOverlay')) && await G(() => !document.getElementById('rulesOverlay')), "…but not on Ben's phone or the TV");
  await G(() => Host.update());
  await sleep(500);
  check(await gran.evaluate(() => !!document.getElementById('rulesOverlay')), "…and stay open when the game sends Gran's phone a new screen");
  await gran.click('#rulesOverlay [data-close-rules]');
  check(await waitFor(() => gran.evaluate(() => !document.getElementById('rulesOverlay'))), '"Got it" closes them on the phone');
  // Back to the menu: the rules close, and there's no 📖 on the menu.
  await tv.click('#hostHeader [data-act=rules]');
  await gran.click('.bar [data-rules]');
  await G(() => Host.endGame());
  check(await waitFor(() => G(() => !document.getElementById('rulesOverlay') && !document.querySelector('#hostHeader [data-act=rules]'))), 'back at the menu: the TV closes the rules, and has no 📖');
  check(await waitFor(() => gran.evaluate(() => !document.getElementById('rulesOverlay') && !document.querySelector('.bar [data-rules]'))), '…and so does the phone');

  await browser.close();
  console.log(failures ? `${failures} failed` : 'All passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
