// Checks the buzz-in quizzes, Name That Tune's "quickest wins" ladder and the new
// screens, in ?local mode (no internet or PeerJS server needed).
// Run: python3 -m http.server 8080 (in this folder), then node tests/local.js [screenshot-folder]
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
const speechStub = () => {
  window.__said = [];
  // Ten long voice names, like a real Windows/Edge laptop, to check the TV menu still fits.
  const voices = ['Microsoft Sonia Online (Natural) - English (United Kingdom)', 'Microsoft Ryan Online (Natural) - English (United Kingdom)',
    'Microsoft Libby Online (Natural) - English (United Kingdom)', 'Microsoft Maisie Online (Natural) - English (United Kingdom)',
    'Microsoft Thomas Online (Natural) - English (United Kingdom)', 'Google UK English Female', 'Google UK English Male',
    'Microsoft Aria Online (Natural) - English (United States)', 'Microsoft Guy Online (Natural) - English (United States)', 'Google US English']
    .map((name, i) => ({ name, lang: i < 7 ? 'en-GB' : 'en-US' }));
  const fake = {
    // Each utterance "finishes" shortly after it starts, unless the test holds them.
    speak(u) { window.__said.push(u.text); if (window.__hold) window.__held.push(u); else setTimeout(() => u.onend?.(), 30); },
    cancel() {}, getVoices() { return voices; }, onvoiceschanged: null,
  };
  window.__held = [];
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
};

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(speechStub);
  const page = async (vp) => {
    const p = await ctx.newPage();
    if (vp) await p.setViewportSize(vp);
    p.on('dialog', d => d.accept());
    p.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

  const landing = await page({ width: 375, height: 700 });
  await landing.goto(BASE);
  check(await landing.evaluate(() =>
    !!document.querySelector('#goHost') && !!document.querySelector('#goJoin') &&
    document.documentElement.scrollWidth <= window.innerWidth + 1 &&
    !document.querySelector('.ver, .ver-inline, .ver-pill') &&
    document.querySelector('.landing').getBoundingClientRect().bottom <= window.innerHeight + 1
  ), 'landing screen shows TV and player choices, no version label, and fits a phone screen');
  await shot(landing, 'phone-landing');
  // The Home Screen app opens as a player: its join form leads back to the start screen.
  await landing.goto(`${BASE}?join&local`);
  check(await landing.click('#toStart', { timeout: 5000 }).then(() => landing.waitForSelector('#goHost', { timeout: 5000 })).then(() => true, () => false),
    'the phone join form\'s "← Start screen" goes back to the start screen');
  await landing.close();

  const tv = await page();
  await tv.goto(`${BASE}?host&local&code=TEST`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const phones = [];
  for (const name of ['Gran', 'Ben', 'Auntie Sue', 'Grandad', 'Lily', 'Tom', 'Uncle Bob', 'Mia']) {
    const p = await page({ width: 375, height: 700 });
    await p.goto(`${BASE}?join=TEST&local`);
    if (!phones.length) {
      check(await p.evaluate(() =>
        !!document.querySelector('.phone-entry #joinForm') &&
        document.documentElement.scrollWidth <= window.innerWidth + 1
      ), 'phone join screen uses entry layout and fits a phone width');
      check(await p.evaluate(() => /same Wi-Fi as the TV laptop/.test(document.querySelector('#joinForm').innerText)),
        'the phone join screen says to use the same Wi-Fi as the TV laptop');
      await shot(p, 'phone-join');
    }
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    phones.push(p);
  }
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 8)), '8 players join');
  const [gran, ben] = phones;
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-install]')));
  check(await gran.evaluate(() => !!document.querySelector('[data-install]')), 'phone lobby offers "Put the game on your Home Screen"');
  await gran.click('[data-install]');
  check(await gran.evaluate(() => document.body.innerText.includes('Add to Home Screen')), 'Home Screen steps open');
  const icon = await gran.evaluate(async () => ({ steps: InstallHelp.stepsHtml(), iphone: document.querySelector('meta[name=apple-mobile-web-app-title]').content, android: (await (await fetch('manifest.webmanifest')).json()).short_name }));
  check([icon.iphone, icon.android].every(n => icon.steps.includes(`<b>${n}</b> icon`)), `…and call the icon what the phone will call it (iPhone: ${icon.iphone}, Android: ${icon.android})`);
  await shot(gran, 'phone-install');
  await gran.click('[data-install-close]');
  check(await gran.evaluate(() => !document.getElementById('installHelp')), 'steps close');
  await shot(gran, 'phone-lobby');
  check(await gran.evaluate(() => {
    const cards = [...document.querySelectorAll('.plobby-card')];
    const btns = [...document.querySelectorAll('.plobby-btn')];
    const ids = btns.map(b => b.dataset.gameVal);
    const fits = document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      cards.every(c => c.scrollWidth <= c.clientWidth + 1);
    return cards.length === 7 && btns.length === GAME_LIST.length &&
      GAME_LIST.every(g => ids.includes(g.id)) && fits;
  }), 'phone lobby shows seven game cards, all game versions and fits a phone width');
  await tv.evaluate(() => { Host.trophies = { Gran: 2, Ben: 1 }; Host.update(); });
  await sleep(200);
  check(await tv.evaluate(async () => {
    const images = [...document.querySelectorAll('.game-art, .portrait img')];
    await Promise.all(images.map(img => img.decode()));
    const games = [...document.querySelectorAll('.games button')].map(btn => btn.dataset.val);
    return images.length === 7 + Host.players.length && games.length === GAME_LIST.length &&
      GAME_LIST.every(g => games.includes(g.id)) && !!document.querySelector('#qr svg');
  }), 'the lobby loads seven illustrations, every player portrait, all game versions and the QR code');
  await shot(tv, 'tv-lobby');
  check(await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; }),
    'TV menu fits with 8 players, 10 voices and trophies');
  check(await tv.evaluate(() => /same Wi-Fi/.test(document.querySelector('.join-txt').innerText)), 'the TV\'s join box says phones and the laptop need the same Wi-Fi');
  for (const [w, h] of [[1366, 768], [1280, 720], [1920, 1080]]) {
    await tv.setViewportSize({ width: w, height: h });
    await sleep(200);
    const cut = await tv.evaluate(() => [...document.querySelectorAll('.gamecard .t, .gamecard .d')].filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).map(el => el.innerText.slice(0, 30)));
    const fit = await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; });
    check(!cut.length && fit, `${w}×${h}: every game tile's text fits${cut.length ? ' (cut: ' + cut.join(' | ') + ')' : ''}${fit ? '' : ', but the menu scrolls'}`);
    check(await tv.evaluate(() => { const b = document.querySelector('.joinbox'), w = b.querySelector('.join-wifi').getBoundingClientRect(), r = b.getBoundingClientRect();
      return w.bottom <= r.bottom + 1 && w.height > 0 && w.height < 60; }), `${w}×${h}: the Wi-Fi line fits in the join box`);
    check(await tv.evaluate(() => {
      const list = document.querySelector('.players-list');
      const cards = [...document.querySelectorAll('.gamecard')];
      return list.scrollHeight <= list.clientHeight + 1 && cards.every(card => {
        const art = card.querySelector('.game-art').getBoundingClientRect();
        const text = card.querySelector('.pair-txt').getBoundingClientRect();
        return art.right <= text.left && card.scrollWidth <= card.clientWidth + 1 &&
          card.getBoundingClientRect().bottom <= innerHeight;
      });
    }), `${w}×${h}: all eight players fit and illustrations stay clear of game titles and controls`);
    const codeCheck = await tv.evaluate(() => {
      const jt = document.querySelector('.join-txt');
      const codeEl = document.querySelector('.join-txt .code');
      const jtSize = parseFloat(getComputedStyle(jt).fontSize);
      const codeSize = parseFloat(getComputedStyle(codeEl).fontSize);
      const orig = codeEl.textContent;
      let fitsW = false;
      try {
        codeEl.textContent = 'WWWW';
        fitsW = codeEl.scrollWidth <= jt.clientWidth + 1;
      } finally {
        codeEl.textContent = orig;
      }
      return { ratio: codeSize / jtSize, fitsW, codeSize, jtSize };
    });
    check(codeCheck.ratio >= 2.5 && codeCheck.fitsW,
      `${w}×${h}: join code is large (${codeCheck.ratio.toFixed(2)}× text) and even WWWW fits inside the panel`);
  }
  await tv.setViewportSize({ width: 390, height: 844 });
  check(await tv.evaluate(() => document.querySelector('#hostHeader [data-act=settings]').getBoundingClientRect().right <= innerWidth),
    'Settings stays reachable in a narrow TV window');
  check(await tv.evaluate(() => !document.querySelector('.ver, .ver-inline, .ver-pill')) &&
    await gran.evaluate(() => !document.querySelector('.ver, .ver-inline, .ver-pill')),
    'neither the TV lobby nor the phone shows a version label');
  await tv.setViewportSize({ width: 1366, height: 768 });
  await tv.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  check(await tv.evaluate(() => document.querySelectorAll('#voicePick option').length === 11), 'voice list shows the laptop\'s English voices');
  check(await tv.evaluate(() => document.querySelector('.settings-title .ver-inline')?.textContent.trim() === APP_VERSION),
    'Settings shows the version number');
  for (const [width, height] of [[1280, 720], [1920, 1080], [1366, 768]]) {
    await tv.setViewportSize({ width, height });
    check(await tv.evaluate(() => {
      const panel = document.querySelector('.lobby-right');
      const picker = document.querySelector('#voicePick').getBoundingClientRect();
      const test = document.querySelector('[data-act=testVoice]').getBoundingClientRect();
      const speed = document.querySelector('[data-act=rate]').getBoundingClientRect();
      return panel.scrollHeight <= panel.clientHeight + 1 && panel.scrollWidth <= panel.clientWidth + 1 &&
        picker.width > panel.clientWidth / 3 && test.top === picker.top && speed.top > picker.bottom;
    }), `${width}×${height}: Settings fits with a wide voice picker, preview alongside it and speed below`);
  }
  await tv.setViewportSize({ width: 1280, height: 720 });
  check(await tv.evaluate(() => {
    const ver = document.querySelector('.settings-title .ver-inline');
    const title = document.querySelector('.settings-title');
    const panel = document.querySelector('.lobby-right');
    const orig = ver.textContent;
    try {
      ver.textContent = 'v123 · 15 Dec 2026';
      return title.getBoundingClientRect().height < 80 &&
        panel.scrollWidth <= panel.clientWidth + 1 && panel.scrollHeight <= panel.clientHeight + 1;
    } finally {
      ver.textContent = orig;
    }
  }), '1280×720: Settings title stays single-line even with a full stamped version');
  await shot(tv, 'tv-settings');
  await tv.selectOption('#voicePick', 'Google UK English Male');
  check(await tv.evaluate(() => Speech.voice?.name === 'Google UK English Male' && store.get('bdg-voice') === 'Google UK English Male'), 'choosing a voice uses it and remembers it');
  await tv.click('#hostHeader [data-act=settings]'); // ✓ Done: back to the games
  await tv.evaluate(() => { Host.trophies = {}; Host.save(); Host.update(); });

  // No default mode: clicking outside a grouped card's buttons must leave the lobby open.
  const tile = title => tv.locator('.gamecard', { has: tv.locator('.t', { hasText: title }) });
  for (const title of ['Trivial Pursuit Board Game', 'Triv Purs Questions Only', 'Bluff', 'Music Quiz', 'Snakes & Questions']) {
    for (const part of ['.game-art', '.t', '.d']) {
      await tile(title).locator(part).click();
      const started = await tv.evaluate(() => Host.game?.listId);
      check(!started, `menu: clicking ${title} ${part} leaves the choice of mode open`);
      if (started) await tv.evaluate(() => Host.endGame());
    }
  }

  // Each labelled choice starts its own game. Single-mode tiles still work anywhere.
  for (const [card, sel, want] of [
    ['Music Quiz', 'button:has-text("Pick from 4")', 'musicquiz'], ['Music Quiz', 'button:has-text("Buzz in")', 'musicquiz-hard'],
    ['Trivial Pursuit Board Game', 'button:has-text("Quick")', 'cake-quick'], ['Trivial Pursuit Board Game', 'button:has-text("Full")', 'cake'],
    ['Triv Purs Questions Only', 'button:has-text("Quick")', 'trivia-quick'], ['Triv Purs Questions Only', 'button:has-text("Full")', 'trivia-full'],
    ['Triv Purs Questions Only', 'button:has-text("Buzz in")', 'trivia-hard'],
    ['Bluff', 'button:has-text("5 words")', 'bluff-5'], ['Bluff', 'button:has-text("8 words")', 'bluff-8'],
    ['Snakes & Questions', 'button:has-text("Quick")', 'snakes-quick'], ['Snakes & Questions', 'button:has-text("Full")', 'snakes'],
    ['Brothers… or not Brothers?', '.t', 'brothers'], ['Name That Tune', '.game-art', 'music'],
  ]) {
    await tile(card).locator(sel).click();
    const got = await tv.evaluate(() => Host.game?.listId);
    check(await tv.evaluate(w => Host.game?.listId === w, want), `menu: clicking ${card} ${sel} starts ${want} (${got})`);
    await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
    await sleep(150);
  }

  // Phone lobby: tapping a multi-mode card outside its buttons leaves the menu open;
  // tapping a mode button or a single-mode card starts that game.
  await waitFor(() => gran.evaluate(() => !!document.querySelector('.phone-lobby')));
  await gran.click('.plobby-card[data-art=village] .t');
  await sleep(200);
  check(await tv.evaluate(() => !Host.game), 'phone lobby: tapping a multi-mode card title leaves the choice of mode open');
  await gran.click('.plobby-card[data-art=music-quiz] button[data-game-val=musicquiz-hard]');
  check(await waitFor(() => tv.evaluate(() => Host.game?.listId === 'musicquiz-hard')), 'phone lobby: tapping a mode button starts that version');
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
  await waitFor(() => gran.evaluate(() => !!document.querySelector('.phone-lobby')));
  await gran.click('.plobby-card[data-art=brothers] .t');
  check(await waitFor(() => tv.evaluate(() => Host.game?.listId === 'brothers')), 'phone lobby: tapping a single-mode card starts the game');
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
  await waitFor(() => gran.evaluate(() => !!document.querySelector('.phone-lobby')));

  // Only Gran and Ben take part in the game flows; the rest leave to keep it simple.
  // (Closing a local-mode page alone doesn't tell the TV: leave first, or the game waits for them.)
  for (const p of phones.slice(2, 6)) { await p.evaluate(() => Player.leave()); await p.close(); }
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 4), 20000), 'the players who leave are no longer active');

  /* ---------- Triv Purs, buzz in ---------- */
  const [bob, mia] = phones.slice(6);
  const pts = () => tv.evaluate(() => Object.fromEntries(Host.players.map(p => [p.name, Host.game.points[p.pid] || 0])));
  const press = async (p, L) => { await sleep(450); await p.click(`[data-opt="${L.charCodeAt(0) - 65}"]`); };
  await tv.click('[data-act=startGame][data-val=trivia-hard]');
  // Beta test: people buzzed before the question had been read. Hold the TV's voice mid-question.
  await tv.evaluate(() => { window.__hold = true; window.__held = []; });
  await tv.click('[data-act=pickCat][data-val=hist]');
  check(await tv.evaluate(() => Host.game.phase === 'blind' && !document.querySelector('.answers')), 'buzz-in quiz: TV shows the question with no answers');
  await sleep(2500);
  check(await gran.evaluate(() => !!document.querySelector('[data-buzz][disabled]') && /WAIT/.test(document.querySelector('[data-buzz]').innerText)),
    'while the TV is still reading the question, the phones\' buzzers are off ("WAIT…")');
  check(await tv.evaluate(() => /Listen to the whole question/.test(document.body.innerText)), '…and the TV says to listen to the whole question');
  await tv.evaluate(() => Host.onAction(Host.players.find(p => p.name === 'Gran'), 'buzz'));
  check(await tv.evaluate(() => !Host.game.buzz.cur && !Host.game.buzz.queue.length), '…and a buzz sent anyway is ignored');
  check(await tv.evaluate(() => Host.game.buzz.locked), '(the buzzers are still off just before the voice finishes)');
  await tv.evaluate(() => { window.__hold = false; window.__held.forEach(u => u.onend?.()); window.__openWait = Date.now(); });
  check(await waitFor(() => tv.evaluate(() => !Host.game.buzz.locked), 1500), 'once the question has been read, the buzzers come on straight away');
  check(await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-buzz]:not([disabled])')), 3000), '…on the phones too');
  check(await tv.evaluate(() => {   // With the TV not reading questions: they come on after about the time it takes to read it.
    const was = Speech.mode; Speech.mode = 'rules';
    const b = new BuzzRound(Host.game, 'Paris', { onRight() {}, onWrong() {}, onAllOut() {}, update() {} });
    b.lockUntilRead('Short question?');     // 1.5 s + 60 ms a letter: about 2.5 s
    Speech.mode = was;
    window.__lockTest = b;
    return b.locked;
  }), 'with the TV not reading the question, the buzzers start off…');
  await sleep(1500);
  check(await tv.evaluate(() => window.__lockTest.locked), '…stay off while it is being read…');
  check(await waitFor(() => tv.evaluate(() => !window.__lockTest.locked), 2500), '…and come on after about as long as reading it takes');
  await tv.evaluate(() => window.__lockTest.destroy());
  for (const p of [gran, ben, bob, mia]) await waitFor(() => p.evaluate(() => !!document.querySelector('[data-buzz]:not([disabled])')));
  const halves = await gran.evaluate(() => [document.querySelector('.buzzer'), document.querySelector('.safe-btn')].map(el => Math.round(el.getBoundingClientRect().height)));
  check(halves[0] > 200 && Math.abs(halves[0] - halves[1]) < 10, `the phone is split into BUZZ and Play it safe, the same size (${halves.join(' / ')}px)`);
  await shot(gran, 'phone-buzzer');
  const letters = await tv.evaluate(() => Blind.letters(Host.game.answerText()));
  const wrong = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(L => !letters.includes(L));
  await gran.click('[data-buzz]');
  await sleep(150);
  await ben.click('[data-buzz]');
  check(await waitFor(() => gran.evaluate(() => document.querySelectorAll('.pbtns.letters [data-opt]').length === 26 && !!document.querySelector('.countdown-bar'))), 'first to buzz gets the A–Z keypad and a countdown');
  check(await waitFor(() => ben.evaluate(() => document.body.innerText.includes("You're next"))), 'second to buzz waits in line');
  await shot(gran, 'phone-letters');
  await shot(tv, 'tv-buzzed');
  await press(gran, wrong);
  check(await waitFor(() => ben.evaluate(() => document.querySelectorAll('.pbtns.letters [data-opt]').length === 26)), 'a wrong letter passes it to the next buzzer');
  check((await pts()).Gran === -1, 'wrong letter: −1');
  check(await tv.evaluate(() => Host.game.P(Host.players.find(p => p.name === 'Gran').pid, 'hist') === -1), '…taken from that category, even at 0');
  const t0 = Date.now();
  check(await waitFor(() => ben.evaluate(() => document.body.innerText.includes('Too slow')), 13000), 'no letter within 10 seconds: too slow');
  check(Date.now() - t0 > 9000, `…after about 10 seconds (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  check((await pts()).Ben === -1, 'too slow: −1');
  await bob.click('[data-btn="0"]'); // Play it safe
  await mia.click('[data-btn="0"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'question')), 'when nobody is left to try, the four answers appear');
  check(await waitFor(() => tv.evaluate(() => { const s = window.__said.slice(-3).join(' '); return /pick an answer on your phone/.test(s) && !/Nobody got it/.test(s); }), 3000),
    '…and the TV asks everyone to pick (not "Nobody got it")');
  const correct = await tv.evaluate(() => Host.game.q.correct);
  for (const p of [bob, mia]) await waitFor(() => p.evaluate(() => document.querySelectorAll('.pbtns.grid [data-opt]').length === 4));
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('You sit this one out') && !document.querySelector('.pbtns.grid'))), 'a wrong buzzer sits out the four answers');
  check(await ben.evaluate(() => document.body.innerText.includes('You sit this one out')), '…and so does someone who ran out of time');
  await tv.evaluate(() => Host.onAction(Host.players.find(p => p.name === 'Gran'), 'answer', String(Host.game.q.correct)));
  check(await tv.evaluate(() => !(Host.players.find(p => p.name === 'Gran').pid in Host.game.answers)), '…and the TV ignores an answer from them');
  await shot(tv, 'tv-sitting-out');
  await bob.click(`[data-opt="${correct}"]`);
  await mia.click(`[data-opt="${(correct + 1) % 4}"]`);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'reveals when everyone left has answered');
  check(await tv.evaluate(() => { const g = Host.game, id = n => Host.players.find(p => p.name === n).pid; return g.points[id('Uncle Bob')] === 1 && !g.W(id('Uncle Bob')).length; }),
    'a right answer from the four: +1, no slice of cake');
  await tv.click('[data-act=next]');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'pick'));
  await shot(tv, 'tv-pick-board');
  // Gran already has 3 geography points, so a right buzz (+3) makes 6 and wins the slice of cake.
  await tv.evaluate(() => { const g = Host.game, id = Host.players.find(p => p.name === 'Gran').pid; g.catPts[id].geo = 3; g.points[id] += 3; });
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'pickCat', 'geo'));
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-buzz]:not([disabled])')));
  const L2 = await tv.evaluate(() => Blind.letters(Host.game.answerText())[0]);
  await gran.keyboard.press(' '); // laptop players buzz with the space bar
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('.pbtns.letters [data-opt]').length === 26));
  await sleep(1500);
  const left = await gran.evaluate(() => +document.getElementById('countNum')?.textContent);
  check(left >= 7, `the phone's countdown starts again on the next question (${left} seconds left)`);
  await press(gran, L2);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'a right letter reveals the answer straight away');
  check(await tv.evaluate(() => { const g = Host.game, id = Host.players.find(p => p.name === 'Gran').pid; return g.P(id, 'geo') === 6 && g.W(id).includes('geo'); }), '…+3 makes 6 geography points, which wins the cheese');
  check(await waitFor(() => gran.evaluate(() => document.querySelectorAll('.pprog .pp-cell').length === 6 && document.body.innerText.includes('You won the Geography slice of cake'))), 'the phone shows its 6 categories and the new cheese');
  await shot(gran, 'phone-reveal-progress');
  await shot(tv, 'tv-reveal');
  check(await tv.evaluate(() => document.querySelectorAll('.qboard .qb-name').length === 8 && !!document.querySelector('.qb-cell.won.new')), 'the TV board shows every player, with the new cheese');
  check(await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; }), 'the answer screen with the board fits on the TV (8 players)');
  await tv.setViewportSize({ width: 1280, height: 720 });
  await sleep(300);
  check(await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; }), '…and at 1280×720');
  await shot(tv, 'tv-reveal-720');
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await sleep(500);
  const big = await tv.evaluate(() => { const b = document.querySelector('.qboard'), m = document.querySelector('.host main'); return { fill: b.getBoundingClientRect().height / m.clientHeight, px: parseFloat(getComputedStyle(b).fontSize), fits: m.scrollHeight <= m.clientHeight + 2 }; });
  check(big.fits && big.fill > 0.55, `on a 1080p TV the board grows to fill the screen (${Math.round(big.fill * 100)}% of the height, ${big.px.toFixed(0)}px text)`);
  await shot(tv, 'tv-reveal-1080');
  await tv.setViewportSize({ width: 1366, height: 768 });
  // Everyone buzzes wrong: nobody is left to pick, so the answer is shown straight away.
  await tv.click('[data-act=next]');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'pick'));
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'pickCat', 'sci'));
  const bad = await tv.evaluate(() => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(L => !Blind.letters(Host.game.answerText()).includes(L)));
  for (const p of [gran, ben, bob, mia]) await waitFor(() => p.evaluate(() => !!document.querySelector('[data-buzz]:not([disabled])')));
  for (const p of [gran, ben, bob, mia]) { await p.click('[data-buzz]'); await sleep(100); }
  for (const p of [gran, ben, bob, mia]) {
    await waitFor(() => p.evaluate(() => document.querySelectorAll('.pbtns.letters [data-opt]').length === 26));
    await press(p, bad);
  }
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'everyone buzzed wrong: straight to the answer, no four answers');
  check(await tv.evaluate(() => Host.players.filter(p => Host.game.results[p.pid]?.delta === -1).length === 4), '…and each loses a point');
  await tv.click('[data-act=next]');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'pick'));
  await tv.evaluate(() => { const g = Host.game; Host.players.forEach((p, i) => { g.wedges[p.pid] = TRIVIA_CATEGORIES.slice(0, i % 4).map(c => c.id); g.catPts[p.pid] = Object.fromEntries(TRIVIA_CATEGORIES.map((c, j) => [c.id, j < i % 4 ? 6 : (i + j) % 6])); }); Host.update(); });
  await sleep(200);
  await shot(tv, 'tv-pick-cakes');
  // With 4 players the board's text is bigger than with 8.
  const px8 = await tv.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.qboard')).fontSize));
  // (Measured in one go, so the real player list is never changed.)
  const px4 = await tv.evaluate(() => {
    const g = Host.game;
    g.h = Object.create(Host, { players: { value: Host.players.slice(0, 4) } });
    Host.render();
    const px = parseFloat(getComputedStyle(document.querySelector('.qboard')).fontSize);
    g.h = Host;
    Host.render();
    return px;
  });
  check(px4 > px8, `fewer players, bigger board (${px8.toFixed(0)}px → ${px4.toFixed(0)}px)`);
  for (const [w, h] of [[1366, 768], [1920, 1080], [1024, 768]]) {
    await tv.setViewportSize({ width: w, height: h });
    const spill = await tv.evaluate(() => {
      const g = Host.game;
      g.h = Object.create(Host, { players: { value: Host.players.slice(0, 2) } });
      Host.render();
      const bad = [...document.querySelectorAll('.qb-cat, .qb-name .nm, .qb-cell')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.innerText.trim());
      g.h = Host;
      Host.render();
      return bad;
    });
    check(!spill.length, `2 players at ${w}×${h}: every category name fits in its box${spill.length ? ' (not: ' + spill.join(', ') + ')' : ''}`);
  }
  await tv.setViewportSize({ width: 1366, height: 768 });
  await sleep(500); // the board re-fits after a resize
  const fits = await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; });
  check(fits, 'category screen fits on the TV without scrolling (8 players)');
  await tv.evaluate(() => Host.endGame());

  /* ---------- The ordinary quiz still works as before ---------- */
  await tv.evaluate(() => Host.startGame('trivia-quick'));
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'pickCat', 'geo'));
  check(await tv.evaluate(() => Host.game.phase === 'question' && !!document.querySelector('.answers')), 'ordinary quiz shows the answers straight away');
  const c2 = await tv.evaluate(() => Host.game.q.correct);
  for (const p of [gran, ben, phones[6], phones[7]]) {
    await waitFor(() => p.evaluate(() => document.querySelectorAll('.pbtns.grid [data-opt]').length === 4));
    await p.click(`[data-opt="${p === ben ? (c2 + 1) % 4 : c2}"]`);
  }
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'ordinary quiz reveals');
  check(await tv.evaluate(() => { const g = Host.game, id = n => Host.players.find(p => p.name === n).pid; return g.P(id('Gran'), 'geo') === 2 && g.P(id('Ben'), 'geo') === 0 && !g.W(id('Gran')).length; }),
    'ordinary quiz: a right answer scores 2 in that category (no slice of cake yet)');
  await tv.evaluate(() => Host.endGame());

  /* ---------- 🌱 Easier questions: the chooser's level decides, for everyone ---------- */
  check(await tv.evaluate(() => {
    const out = [];
    for (const hard of [false, true]) {
      Host.startGame(hard ? 'trivia-hard' : 'trivia-quick');
      const g = Host.game, me = Host.player(g.chooser), was = me.easy;
      me.easy = true;
      out.push([...Array(15)].every(() => { const q = g.draw('sport'); return q.easier && TRIVIA_EASY.sport.some(x => x[0] === q.q) && (!hard || Blind.canBuzz(q.opts[q.correct])); }));
      me.easy = false;
      for (const l of ['medium', 'easy']) store.set(triviaUsedKey('sport', l), []);   // the draws above may have used up the easy ones
      const mix = [...Array(20)].map(() => g.draw('sport')), med = q => TRIVIA_MEDIUM.sport.some(x => x[0] === q.q);
      out.push(mix.every(q => !q.easier && (med(q) || TRIVIA_EASY.sport.some(x => x[0] === q.q))) && mix.some(med) && !mix.every(med));
      me.easy = true;
      Host.onAction(HOST_ACTOR, 'pickCat', 'geo');
      out.push(/cat-banner[^>]*>[^<]*🌱 easier/.test(g.renderHost()));
      me.easy = was;
      Host.endGame();
    }
    return out.every(Boolean) ? true : out.join();
  }) === true, "Triv Purs: a 🌱 chooser's pick is an easier question (marked on the TV), anyone else's is medium and easy mixed, in both versions");
  // One of the two used up: carry on with the other, rather than repeat.
  check(await tv.evaluate(() => {
    const keys = ['easy', 'medium'].map(l => triviaUsedKey('sport', l)), saved = keys.map(k => store.get(k, []));
    const only = (used, other) => {
      store.set(triviaUsedKey('sport', used), triviaBank('sport', used).all.map((_, i) => i));
      store.set(triviaUsedKey('sport', other), []);
      const rows = triviaBank('sport', other).all;
      return [...Array(10)].every(() => rows.includes(triviaDraw('sport', 'medium').row));
    };
    const ok = only('easy', 'medium') && only('medium', 'easy');
    keys.forEach((k, i) => store.set(k, saved[i]));
    return ok;
  }), 'with the easy questions used up, the mix carries on with medium ones, and the other way round');
  // Catch-up: everyone answers the same question, so it's the room's: after two questions
  // in a row that most people got wrong, easier ones, until two in a row most got right.
  check(await tv.evaluate(() => {
    Host.startGame('trivia-quick');
    const g = Host.game, ps = Host.activePlayers().map(p => p.pid), out = [];
    Host.player(g.chooser).easy = false;
    const round = rightCount => {
      g.pick('geo');
      ps.forEach((pid, k) => { g.answers[pid] = k < rightCount ? g.q.correct : (g.q.correct + 1) % 4; });
      g.reveal();
      g.phase = 'pick';
    };
    const most = Math.floor(ps.length / 2) + 1, few = Math.floor((ps.length - 1) / 2);
    const level = () => g.draw('geo').level;
    round(few); out.push(level() === 'medium');    // one bad question: still normal
    round(few); out.push(level() === 'easy');      // two in a row: easy ones, for everyone
    round(few); round(few); out.push(level() === 'easy');  // two more: no lower than that
    round(most); out.push(level() === 'easy');     // one good one: still easy
    round(most); out.push(level() === 'medium');   // two good ones: back up
    round(most); out.push(level() === 'medium');   // one more: still medium
    round(most); out.push(level() === 'hard' && /🔥 harder/.test((g.phase = 'question', g.q = g.draw('geo'), g.renderHost())) && g.q.opts.length === 4); g.phase = 'pick';  // a second: hard
    round(few); out.push(level() === 'medium');    // one most got wrong: back to medium
    Host.endGame();
    return out.every(Boolean) ? true : out.join();
  }) === true, 'Triv Purs catch-up: two questions in a row that most got wrong take the next ones down to easy, two that most got right back up, and two more bring a hard one');
  // A 🌱 chooser: their own answers to the questions they pick move their level, from
  // easier up to medium (never the main questions), and back down.
  check(await tv.evaluate(() => {
    Host.startGame('trivia-quick');
    const g = Host.game, young = g.chooser, me = Host.player(young), was = me.easy, out = [];
    me.easy = true;
    const round = right => {
      g.chooser = young;
      g.pick('geo');
      g.answers[young] = right ? g.q.correct : (g.q.correct + 1) % 4;
      g.reveal();
      g.phase = 'pick';
    };
    const level = () => { g.chooser = young; return g.draw('geo').level; };
    out.push(level() === 'easy');                          // starts easier
    round(true); out.push(level() === 'easy');             // one right: still easier
    round(true); out.push(level() === 'medium');           // two right: medium
    round(true); round(true); out.push(level() === 'medium');  // no higher
    round(false); round(false); out.push(level() === 'easy');  // two wrong: back down
    me.easy = false;
    out.push(g.draw('geo').level === Catchup.level(g, 'room'));  // anyone else's pick: the room's level
    me.easy = was;
    Host.endGame();
    return out.every(Boolean) ? true : out.join();
  }) === true, "Triv Purs: a 🌱 chooser's own answers move them from easier up to medium (never higher) and back");
  // Buzz in: someone buzzing in right counts as the room getting it, even after a wrong buzz.
  check(await tv.evaluate(() => {
    Host.startGame('trivia-hard');
    const g = Host.game, ps = Host.activePlayers().map(p => p.pid), out = [];
    Host.player(g.chooser).easy = false;
    const round = ({ wrongBuzz = [], winner = null, picks = {} }) => {
      g.pick('geo');
      for (const pid of wrongBuzz) g.results[pid] = { correct: false, blind: true, delta: -1 };
      g.buzz.winner = winner;
      for (const [pid, right] of Object.entries(picks)) g.answers[pid] = right ? g.q.correct : (g.q.correct + 1) % 4;
      g.reveal();
      g.phase = 'pick';
    };
    const [a, b] = ps;
    const level = () => g.draw('geo').level;
    round({ wrongBuzz: [a], winner: b }); round({ wrongBuzz: [a], winner: b }); out.push(level() === 'medium');  // a wrong buzz, then a right one: fine
    round({ winner: a }); round({ winner: a }); out.push(Catchup.level(g, 'room') === 'hard' && level() === 'medium');                                                       // a right buzz alone: fine
    round({ wrongBuzz: [a], picks: { [b]: false } }); round({ wrongBuzz: [a], picks: { [b]: false } }); round({ wrongBuzz: [a], picks: { [b]: false } });
    out.push(level() === 'easy');                                                                              // nobody got it, twice: down to easy
    // It never asks for a date or a Prime Minister (no answers showing).
    g.form = {};
    out.push([...Array(60)].every(() => !/which year|prime minister/i.test(g.draw('hist').q)));
    Host.endGame();
    return out.every(Boolean) ? true : out.join();
  }) === true, 'Triv Purs buzz-in catch-up: a right buzz counts for the room (even after a wrong one), but never brings a hard question, as the answers are hidden; nobody getting it twice takes it down to easy; and no dates or Prime Ministers');

  /* ---------- Music Quiz, buzz in ---------- */
  await tv.evaluate(() => Host.startGame('musicquiz-hard'));
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'blind'), 8000), 'buzz-in Music Quiz starts with the buzzer');
  const mqLetter = await tv.evaluate(() => Blind.letters(Host.game.answerText())[0]);
  await waitFor(() => ben.evaluate(() => !!document.querySelector('[data-buzz]:not([disabled])')));
  await ben.click('[data-buzz]');
  await waitFor(() => ben.evaluate(() => document.querySelectorAll('.pbtns.letters [data-opt]').length === 26));
  await press(ben, mqLetter);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'Music Quiz: right letter reveals');
  check(await tv.evaluate(() => Host.game.scores[Host.players.find(p => p.name === 'Ben').pid] === 3), 'right letter = +3');
  check(await tv.evaluate(() => document.querySelectorAll('.mboard .mb-name').length === 8 && document.querySelector('.mboard .mb-name').innerText.includes('Ben') && !document.querySelector('.host footer')),
    'Music Quiz: a big score board after the answer, leader first');
  check(await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; }), '…which fits on the TV');
  check(await tv.evaluate(() => {
    const bar = document.querySelector('.mb-bar'), fill = bar.querySelector('.mb-fill'), sc = bar.querySelector('.mb-score');
    const ratio = fill.getBoundingClientRect().width / bar.getBoundingClientRect().width;
    return ratio > 0.03 && ratio < 0.1 && sc.innerText.startsWith('3') && Math.abs(sc.getBoundingClientRect().left - fill.getBoundingClientRect().right) < 30;
  }), "the leader's bar is 3 out of 48, with the score at its end");
  await sleep(400);
  const mqSaid = await tv.evaluate(() => window.__said.join(' '));
  check(/Ben buzzed in for 3 points/.test(mqSaid) && /Ben leads with 3 points/.test(mqSaid), 'the scores are read out');
  check(await tv.evaluate(() => {
    const g = Host.game, saved = [g.results, g.buzz];
    g.buzz = null;
    g.results = Object.fromEntries(Host.activePlayers().map(p => [p.pid, { correct: true, picked: true }]));
    const all = g.scoreSpeech();
    g.results = { [Host.activePlayers()[0].pid]: { correct: true, picked: true } };
    const one = g.scoreSpeech();
    [g.results, g.buzz] = saved;
    return /Everybody got that: a point each/.test(all) && !all.includes(listNames(Host.activePlayers().map(p => p.name))) && !/Everybody/.test(one);
  }), 'when everyone gets it right, the TV says "Everybody got that", not every name');
  check(await waitFor(() => ben.evaluate(() => document.querySelector('.standing')?.innerText.replace(/\s+/g, ' ').trim() === 'You have 3 points 1st place')), "the phone says how you're doing");
  await shot(ben, 'phone-standing');
  await shot(tv, 'tv-music-board');
  // Pressing Next while the scores are still being read out: the next question waits for them.
  await tv.evaluate(() => { window.__hold = true; window.__held = []; Speech.say(Host.game.scoreSpeech(), { finish: true }); });
  await sleep(300);
  await tv.evaluate(() => { window.__said = []; Host.onAction(HOST_ACTOR, 'next'); });
  await sleep(800);
  check(await tv.evaluate(() => window.__said.length === 0 && Host.game.phase === 'blind'), 'the next question waits while the scores are still being read');
  await tv.evaluate(() => { window.__hold = false; window.__held.forEach(u => u.onend?.()); });
  check(await waitFor(() => tv.evaluate(() => window.__said.some(t => /Question 2/.test(t))), 3000), '…then reads as soon as they finish');
  // The buzzers count from when the question itself is spoken, not from Next: here the
  // question hasn't started (it's waiting for something else to be read) and the TV is
  // quiet for a moment. They must stay off, even past the usual reading time.
  check(await tv.evaluate(() => {
    const b = new BuzzRound(Host.game, 'Paris', { onRight() {}, onWrong() {}, onAllOut() {}, update() {} });
    b.lockUntilRead('Short question?');   // about 2.5 s to read
    window.__lockTest = b;
    return b.locked;
  }), 'buzzers wait for the question to be spoken…');
  await sleep(3500);
  check(await tv.evaluate(() => window.__lockTest.locked), '…even in a quiet moment before it starts, past the usual reading time');
  await tv.evaluate(() => Speech.say('Short question?'));
  check(await waitFor(() => tv.evaluate(() => !window.__lockTest.locked), 3000), '…and come on once it has been read');
  await tv.evaluate(() => window.__lockTest.destroy());
  // And it keeps working question after question (it used to stop after the first).
  for (const q of [3, 4, 5]) {
    await tv.evaluate(() => { Host.onAction(HOST_ACTOR, 'reveal'); });
    await sleep(200);
    await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'next'));
    check(await waitFor(() => tv.evaluate(n => window.__said.some(t => t.includes(`Question ${n}`)), q), 4000)
      && await tv.evaluate(n => window.__said.some(t => /The answer is/.test(t)), q), `question ${q} and the scores before it are read out`);
  }
  await tv.evaluate(() => Host.endGame());

  /* ---------- Name That Tune: quickest wins ---------- */
  // Make 10 one-minute test songs with 1.5s of silence at the start.
  await tv.evaluate(() => {
    const wav = (freq) => {
      const rate = 8000, secs = 60, n = rate * secs;
      const buf = new ArrayBuffer(44 + n); const v = new DataView(buf);
      const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
      str(36, 'data'); v.setUint32(40, n, true);
      for (let i = 0; i < n; i++) v.setUint8(44 + i, i < rate * 1.5 ? 128 : 128 + Math.round(60 * Math.sin(2 * Math.PI * freq * i / rate)));
      return new File([buf], `song${freq}.wav`, { type: 'audio/wav' });
    };
    MusicLibrary.files = [];
    MusicLibrary.tracks = Array.from({ length: 10 }, (_, i) => ({ artist: 'Artist ' + i, title: 'Song ' + i, year: 1980 + i, files: [wav(300 + i * 40)] }));
    MusicLibrary.phase = 'done';
    store.set('bdg-music-mode', 'any');
    store.set('bdg-music-style', 'ladder');
    store.set('bdg-music-first', 'one');
    store.set('bdg-music-start', 'intro');
  });
  await tv.evaluate(() => Host.startGame('music'));
  // The folder-listing bar.
  await tv.evaluate(() => { MusicLibrary.listing = true; MusicLibrary.listingSince = Date.now() - 12000; MusicLibrary.files = [1]; Host.update(); });
  await sleep(100);
  check(await tv.evaluate(() => !!document.querySelector('.progress.indeterminate')), 'a moving bar shows while the browser lists the folder');
  await shot(tv, 'tv-listing');
  await tv.click('[data-act=cancelListing]');
  await tv.evaluate(() => { MusicLibrary.files = MusicLibrary.tracks.map(t => t.files[0]); Host.update(); });
  await sleep(100);
  await shot(tv, 'tv-music-setup');
  await tv.click('[data-act=begin]');
  // Beta test: everyone presses Ready on their phone, then a big countdown before the first song.
  const tunePlayers = await tv.evaluate(() => Host.activePlayers().map(p => p.name));
  const tunePhones = [gran, ben, phones[6], phones[7]];
  check(tunePlayers.length === 4, `four players for Name That Tune (${tunePlayers})`);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'ready' && /Press Ready/.test(document.body.innerText) && !!document.querySelector('[data-act=startAnyway]'))),
    'Name That Tune asks everyone to press Ready, with a "Start anyway" on the TV');
  check(await waitFor(() => gran.evaluate(() => /ready/i.test(document.querySelector('[data-btn="0"]')?.innerText || ''))), '…and each phone has a Ready button');
  await shot(tv, 'tv-tune-ready');
  await shot(ben, 'phone-tune-ready');
  await gran.click('[data-btn="0"]');
  check(await waitFor(() => gran.evaluate(() => /You're ready/.test(document.body.innerText))), 'Gran is ready');
  await sleep(500);
  check(await tv.evaluate(() => Host.game.phase === 'ready' && /Waiting for/.test(document.body.innerText) && !/Waiting for[^\n]*Gran/.test(document.body.innerText)),
    '…but the game waits for the others, and the TV says who it is waiting for');
  for (const p of tunePhones.slice(1)) { await waitFor(() => p.evaluate(() => !!document.querySelector('[data-btn="0"]'))); await p.click('[data-btn="0"]'); }
  check(await waitFor(() => tv.evaluate(() => Host.game.countdown === 5 && /first song/.test(document.body.innerText) && !!document.querySelector('.countdown-big.first')), 15000, 50),
    'once everyone is ready: a big "5" countdown on the TV');
  await shot(tv, 'tv-tune-first-count');
  check(await waitFor(() => gran.evaluate(() => /Get ready… [1-5]/.test(document.body.innerText)), 3000, 50), '…and on the phones');
  check(await tv.evaluate(() => document.getElementById('audio').paused && Host.game.phase === 'loading'), '…and the song waits for it (no answering yet)');
  const counted = Date.now();
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'play'), 15000), 'a song starts');
  check(Date.now() - counted > 3800, `…after the 5, 4, 3, 2, 1 (${((Date.now() - counted) / 1000).toFixed(1)}s)`);
  const start = await tv.evaluate(() => Host.game.clipStart);
  check(start > 1.3 && start < 1.6, `leading silence skipped: the clip starts at ${start.toFixed(2)}s`);
  check(await waitFor(() => tv.evaluate(() => !Host.game.stagePlaying), 5000, 20), 'the first clip stops by itself');
  const stopAt = await tv.evaluate(() => document.getElementById('audio').currentTime - Host.game.clipStart);
  check(stopAt > 0.9 && stopAt < 1.25, `the first clip is about 1 second long (${stopAt.toFixed(2)}s)`);
  check(await tv.evaluate(() => Host.game.q.type !== 'decade'), 'no "which decade" questions in quickest wins');
  await shot(tv, 'tv-ladder');
  const q = await tv.evaluate(() => Host.game.q.correct);
  await waitFor(() => gran.evaluate(() => document.querySelectorAll('.pbtns.grid [data-opt]').length === 4));
  await gran.click(`[data-opt="${q}"]`);                    // Gran knows it after 1 second
  await sleep(300);
  await shot(gran, 'phone-ladder');
  for (const p of [ben, phones[6], phones[7]]) { await waitFor(() => p.evaluate(() => !!document.querySelector('[data-btn="0"]'))); await p.click('[data-btn="0"]'); } // Play a longer bit
  check(await waitFor(() => tv.evaluate(() => Host.game.stage === 1)), 'everyone else asks for more: the 2-second clip plays');
  await waitFor(() => tv.evaluate(() => !Host.game.stagePlaying), 5000, 20);
  await ben.click(`[data-opt="${q}"]`);                     // Ben after 2 seconds
  await phones[6].click(`[data-opt="${(q + 1) % 4}"]`);
  await phones[7].click(`[data-opt="${(q + 2) % 4}"]`);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'reveal once everyone has answered');
  const sc = await tv.evaluate(() => { const id = n => Host.players.find(p => p.name === n).pid; return [Host.game.scores[id('Gran')], Host.game.scores[id('Ben')]]; });
  check(sc[0] === 6 && sc[1] === 4, `1 second = 5 + 1 fastest bonus, 2 seconds = 4: got ${sc}`);
  check(await tv.evaluate(() => Host.game.scores[Host.players.find(p => p.name === 'Mia').pid] === -2), 'a wrong tune guess costs 2');
  await shot(tv, 'tv-ladder-reveal');
  await tv.evaluate(() => Host.endGame());
  // The half-second start.
  await tv.evaluate(() => { store.set('bdg-music-first', 'half'); Host.startGame('music'); });
  await tv.click('[data-act=begin]');
  await gran.click('[data-btn="0"]');
  // Someone not ready leaves: the game goes ahead once everyone still here is ready.
  await tv.evaluate(() => { Host.game.readyPids = new Set(Host.activePlayers().filter(p => p.name !== 'Ben').map(p => p.pid)); });
  check(await tv.evaluate(() => Host.game.phase === 'ready'), 'waiting for Ben');
  await tv.evaluate(() => { const b = Host.players.find(p => p.name === 'Ben'); b.connected = false; Host.game.onPlayersChanged(); });
  check(await waitFor(() => tv.evaluate(() => Host.game.phase !== 'ready')), "Ben's phone drops out: the others are all ready, so the game starts");
  await tv.evaluate(() => { const b = Host.players.find(p => p.name === 'Ben'); b.connected = true; Host.update(); });
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'play'), 15000), 'half-second game starts');
  await waitFor(() => tv.evaluate(() => !Host.game.stagePlaying), 5000, 20);
  const half = await tv.evaluate(() => document.getElementById('audio').currentTime - Host.game.clipStart);
  check(half > 0.4 && half < 0.7, `the first clip is half a second (${half.toFixed(2)}s)`);
  check(await tv.evaluate(() => document.querySelector('.rung.now')?.textContent.startsWith('½s')), 'the TV shows ½s, worth 6');
  await shot(tv, 'tv-half');
  await tv.evaluate(() => Host.endGame());
  // Nobody presses Ready: the TV can start anyway.
  await tv.evaluate(() => Host.startGame('music'));
  await tv.click('[data-act=begin]');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'ready'));
  await ben.evaluate(() => Player.send('startAnyway'));
  await sleep(300);
  check(await tv.evaluate(() => Host.game.phase === 'ready'), 'a phone can\'t press "Start anyway"');
  await tv.click('[data-act=startAnyway]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase !== 'ready')), '"Start anyway" on the TV starts without waiting');
  await tv.evaluate(() => Host.endGame());

  /* ---------- From tests/e2e.js (the parts that don't need PeerJS) ---------- */
  for (const p of [bob, mia]) { await p.evaluate(() => Player.leave()); await p.close(); }
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 2), 20000), 'the other two players leave too');
  // Next guard: a phone can't skip the answer for 3 seconds.
  await tv.click('[data-act=startGame][data-val=trivia-quick]');
  await waitFor(() => tv.evaluate(() => Host.game?.phase === 'pick'));
  await tv.click('[data-act=pickCat][data-val=random]');
  for (const p of [gran, ben]) await waitFor(() => p.evaluate(() => document.querySelectorAll('.pbtns.grid [data-opt]').length === 4));
  await gran.click('[data-opt="0"]');
  await ben.click('[data-opt="1"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'question auto-reveals when everyone has answered');
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-btn="0"]')), 3000, 50);
  await gran.click('[data-btn="0"]');
  await sleep(500);
  check(await tv.evaluate(() => Host.game.phase === 'reveal'), 'phone "Next" straight after reveal is ignored');
  await sleep(3000);
  await gran.click('[data-btn="0"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'pick')), 'phone "Next" works after 3s');
  // Leaving during the reveal countdown: nothing is said in the lobby.
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'pickCat', 'random'));
  for (const p of [gran, ben]) await waitFor(() => p.evaluate(() => document.querySelectorAll('.pbtns.grid [data-opt]').length === 4));
  await gran.click('[data-opt="0"]');
  await ben.click('[data-opt="0"]');
  await waitFor(() => tv.evaluate(() => Object.keys(Host.game.answers).length === 2), 3000, 50);
  await tv.click('[data-act=menu]');
  await tv.click('#dialog .btn.primary'); // in-page "Stop the game?" box
  await tv.evaluate(() => { window.__said = []; });
  await sleep(2000);
  check(await tv.evaluate(() => !Host.game && window.__said.length === 0), 'leaving a quiz during the reveal countdown says nothing');
  // Long speech is split up.
  await tv.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  await tv.click('[data-act=speech][data-val=all]');
  await tv.click('#hostHeader [data-act=settings]'); // ✓ Done: back to the games
  await tv.click('[data-act=startGame][data-val=bluff-5]');
  // Beta test: everyone had the same three ready-made bluffs, and they were too long.
  const helpers = p => p.evaluate(() => [...document.querySelectorAll('[data-helper] .lbl')].map(b => b.textContent.trim()));
  for (const p of [gran, ben]) await waitFor(() => p.evaluate(() => !!document.querySelector('[data-helper="0"]')));
  const [granH, benH] = [await helpers(gran), await helpers(ben)];
  check(granH.length === 3 && benH.length === 3 && !granH.some(h => benH.includes(h)), `each phone has its own three ready-made bluffs, none shared (${granH.join(' / ')} | ${benH.join(' / ')})`);
  check(await tv.evaluate(h => !h.includes(Host.game.word.real), [...granH, ...benH]), '…and none of them is the real meaning');
  check(await tv.evaluate(() => {
    const all = BLUFF_WORDS.flatMap(w => w.fakes);
    return all.every(f => f.length <= 30) && BLUFF_WORDS.every(w => w.real.length <= 30) &&
      new Set(all.map(f => f.toLowerCase())).size === all.length &&
      BLUFF_WORDS.every(w => !w.fakes.some(f => f.toLowerCase() === w.real.toLowerCase()));
  }), 'every real meaning and ready-made bluff is short (30 letters at most), different, and never the real meaning');
  check(await tv.evaluate(() => { const g = Host.game; const later = g.deck.slice(1).flatMap(w => w.fakes); return Object.values(g.deal).flat().every(f => !later.includes(f)); }),
    "…and none is borrowed from a word still to come in this game");
  await gran.reload();
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-helper="0"]')));
  check(JSON.stringify(await helpers(gran)) === JSON.stringify(granH), 'after a reload, the phone has the same three');
  await tv.evaluate(() => Host.onAction(Host.players.find(p => p.name === 'Gran'), 'define', { house: 7 }));
  check(await tv.evaluate(() => !Host.game.subs[Host.players.find(p => p.name === 'Gran').pid]), 'a ready-made bluff number the phone was never offered is ignored');
  for (const p of [gran, ben]) await p.click('[data-helper="0"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'vote')), '(both picked a ready-made bluff)');
  check(await tv.evaluate(([g0, b0]) => { const o = Host.game.options.map(x => x.text); return o.includes(g0) && o.includes(b0); }, [granH[0], benH[0]]),
    "the vote has each player's own pick");
  check(await tv.evaluate(dealt => Host.game.options.filter(o => o.house && !o.authors.length).every(o => !dealt.includes(o.text)), [...granH, ...benH]),
    '…and the extra ready-made ones added to it were never offered to anyone');
  check(await tv.evaluate(() => Host.game.phase === 'vote'), 'bluff moves to voting');
  await sleep(400);
  const said = await tv.evaluate(() => window.__said.slice(-12));
  check(said.length >= 5 && said.every(s => s.length < 200), `Bluff options read as ${said.length} short pieces`);
  await tv.evaluate(() => Host.endGame());

  /* ---------- Triv Purs: whose turn to choose, when players come and go ---------- */
  // A pretend TV with just A, B, C and D, so the real players are left alone.
  const order = await tv.evaluate(() => {
    const players = ['A', 'B', 'C', 'D'].map(n => ({ pid: 'p' + n, name: n, connected: true }));
    const h = Object.create(Host, {
      players: { get: () => players }, update: { value() {} }, finishGame: { value() {} },
    });
    const g = new TriviaGame(h, 3);
    const who = () => g.h.player(g.chooser)?.name || null;
    const turn = () => { g.next(); return who(); };
    const out = {};
    out.start = who();                                   // A
    out.second = turn();                                 // B
    players[0].connected = false;                        // A drops out during B's question
    out.afterEarlierLeft = turn();                       // C, not B again
    players[0].connected = true;
    players[3].connected = false;                        // D (still to come) drops out
    out.skipsOffline = turn();                           // A (D skipped)
    players[3].connected = true;
    out.next = turn();                                   // B
    players.splice(1, 1);                                // B, the chooser, is removed
    out.afterChooserRemoved = turn();                    // C
    players.forEach(p => { p.connected = false; });
    out.nobody = turn();                                 // null
    players.forEach(p => { p.connected = true; });
    g.phase = 'pick'; g.chooser = null; g.chooserIdx = -1; g.onPlayersChanged();
    out.afterReconnect = who();                          // A, the first in joining order
    // The chooser drops out while choosing: the next one along chooses.
    g.setChooser('pC'); players[1].connected = false; g.onPlayersChanged();
    out.chooserLeftWhilePicking = who();                 // D
    g.destroy();
    return out;
  });
  check(order.start === 'A' && order.second === 'B', `Triv Purs: A chooses first, then B (${order.start}, ${order.second})`);
  check(order.afterEarlierLeft === 'C', `A dropping out during B's turn: C chooses next, not B twice (${order.afterEarlierLeft})`);
  check(order.skipsOffline === 'A' && order.next === 'B', `an offline player is skipped (${order.skipsOffline}, ${order.next})`);
  check(order.afterChooserRemoved === 'C', `the chooser removed: the next in joining order chooses (${order.afterChooserRemoved})`);
  check(order.nobody === null && order.afterReconnect === 'A', `nobody connected: nobody chooses; when they're back, A does (${order.nobody}, ${order.afterReconnect})`);
  check(order.chooserLeftWhilePicking === 'D', `the chooser drops out while choosing: the next one along chooses (${order.chooserLeftWhilePicking})`);

  /* ---------- Buzz-in: no dates or Prime Ministers without the four answers ---------- */
  const draws = await tv.evaluate(() => {
    const keys = ['bdg-used-medium-hist', 'bdg-used-easy-hist'], saved = keys.map(k => store.get(k, []));
    const banks = [TRIVIA_MEDIUM.hist, TRIVIA_EASY.hist];
    // Leave only the 1066 question unasked.
    const only1066 = () => banks.forEach((all, b) => store.set(keys[b], all.map((_, i) => i).filter(i => all[i][1] !== '1066')));
    const h = Object.create(Host, { players: { value: [{ pid: 'pA', name: 'A', connected: true }] }, update: { value() {} } });
    const out = {};
    const hard = new TriviaGame(h, 3, true);
    only1066();
    const q = hard.draw('hist');
    out.hardSkips = !/which year/.test(q.q);
    // It asked one of the half asked longest ago (of those it can ask), which now counts
    // as the latest asked, and nothing else about what's been asked was forgotten.
    out.hardRecycles = banks.filter((all, b) => {
      const before = all.map((_, i) => i).filter(i => all[i][1] !== '1066'), after = store.get(keys[b], []);
      const i = all.findIndex(r => r[0] === q.q);
      if (i < 0) return after.join() !== before.join();   // the other list: untouched
      const can = before.filter(j => Blind.canAsk(all[j][0], all[j][1]));
      return !can.slice(0, Math.ceil(can.length / 2)).includes(i) || after.join() !== [...before.filter(j => j !== i), i].join();
    }).length === 0;
    hard.destroy();
    const normal = new TriviaGame(h, 3, false);
    only1066();
    out.normalAsks = normal.draw('hist').q === 'In which year was the Battle of Hastings?';
    normal.destroy();
    out.blindRule = !Blind.canAsk('Which of these countries is an island?', 'Malta') && !Blind.canAsk('Who was the first woman to be Prime Minister of the UK?', 'Margaret Thatcher') && Blind.canAsk('Which city is home to the Alhambra?', 'Granada');
    keys.forEach((k, i) => store.set(k, saved[i]));
    return out;
  });
  check(draws.hardSkips && draws.hardRecycles, 'buzz-in quiz: with only a "which year" question left, it goes back to the ones asked longest ago instead');
  check(draws.normalAsks, '… while the ordinary quiz still asks it (it shows the four answers)');
  check(draws.blindRule, '… and the rule is the same one the board games use');

  /* ---------- Two players with the same name ---------- */
  const twin = await page({ width: 375, height: 700 });
  await twin.goto(`${BASE}?join=TEST&local`);
  await twin.fill('#nameIn', 'gran');
  await twin.click('.pbig[type=submit]');
  check(await waitFor(() => tv.evaluate(() => Host.players.some(p => p.name === 'gran 2'))), 'a second "Gran" joins as "gran 2"');
  check(await tv.evaluate(() => Host.players.filter(p => p.name.toLowerCase() === 'gran').length === 1), '… and there\'s still just one Gran');
  check(await waitFor(() => twin.evaluate(() => Player.name === 'gran 2' && sessionStorage.getItem('bdg-name') === '"gran 2"')), '… and their phone knows its new name');
  await tv.evaluate(() => Host.finishGame([Host.players.find(p => p.name === 'Gran').pid]));
  check(await tv.evaluate(() => { const t = n => Host.trophyCount(Host.players.find(p => p.name === n)); return t('Gran') === 1 && t('gran 2') === 0; }),
    'Gran\'s win is hers alone: "gran 2" has no trophy');
  await twin.reload();
  await waitFor(() => tv.evaluate(() => Host.players.find(p => p.name === 'gran 2')?.connected));
  await sleep(500);
  check(await tv.evaluate(() => Host.players.filter(p => /^gran( \d+)?$/i.test(p.name)).map(p => p.name).sort().join() === 'Gran,gran 2'),
    'after their phone reloads, they\'re still "gran 2" (not a third name)');
  await tv.evaluate(() => { Host.trophies = {}; Host.removePlayer(Host.players.find(p => p.name === 'gran 2').pid); Host.save(); });
  check(await tv.evaluate(() => Host.uniqueName('Christopher Lee', 'x') === 'Christopher Lee' && (() => {
    const ps = Host.players; ps.push({ pid: 'l1', name: 'Abcdefghijklmnop' });
    const n = Host.uniqueName('abcdefghijklmnop', 'l2'); ps.pop(); return n === 'abcdefghijklmn 2';
  })()), 'a 16-letter name is shortened to make room for the 2');

  /* ---------- A player comes back on a restarted browser (a new player id) ---------- */
  // Beta test: Safari was restarted and everyone came back as "Katie 2", "Johnny 2"…
  check(await ben.evaluate(() => !!document.querySelector('.bar [data-reload]')), "each phone has a ↻ button to reload itself if it's stuck");
  check(await tv.evaluate(() => !!document.querySelector('[data-act="restart"]')), 'the TV has a ↻ Restart button');
  const benPid = await ben.evaluate(() => Player.pid);
  await tv.evaluate(pid => Host.finishGame([pid]), benPid);  // a trophy, to check it stays his
  await ben.close();
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid) && !Host.player(pid).connected, benPid)), "Ben's phone goes quiet");
  const benAgain = await page({ width: 375, height: 700 });
  await benAgain.goto(`${BASE}?join=TEST&local`);
  await benAgain.fill('#nameIn', 'ben');
  await benAgain.click('.pbig[type=submit]');
  check(await waitFor(() => benAgain.evaluate(() => /Are you Ben\?/.test(document.body.innerText))), 'a new phone called "ben" is asked "Are you Ben?"');
  check(await tv.evaluate(() => !Host.players.some(p => /^ben \d/i.test(p.name))), '… and no "ben 2" is made while it decides');
  await benAgain.click('text=Yes, I\'m Ben');
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid)?.connected, benPid)), '"Yes": it carries on as Ben (same player, same points)');
  check(await benAgain.evaluate(pid => Player.pid === pid && JSON.parse(sessionStorage.getItem('bdg-pid')) === pid, benPid), '… and the phone keeps Ben\'s player id from now on');
  check(await tv.evaluate(() => Host.players.filter(p => /^ben( \d+)?$/i.test(p.name)).length === 1), '… still just one Ben');
  await sleep(500);
  check(await tv.evaluate(pid => Host.player(pid).name === 'Ben' && Host.trophyCount(Host.player(pid)) === 1, benPid),
    '… keeping his name exactly ("Ben", not the "ben" typed) and his trophy');

  // Lily's phone left earlier: her seat is still on the TV, not connected.
  const lilyPid = await tv.evaluate(() => Host.players.find(p => p.name === 'Lily' && !p.connected)?.pid);
  check(!!lilyPid, "Lily's seat is still on the TV, her phone gone");
  const otherLily = await page({ width: 375, height: 700 });
  await otherLily.goto(`${BASE}?join=TEST&local`);
  await otherLily.fill('#nameIn', 'Lily');
  await otherLily.click('.pbig[type=submit]');
  await waitFor(() => otherLily.evaluate(() => /Are you Lily\?/.test(document.body.innerText)));
  await otherLily.click('text=No, I\'m someone new');
  check(await waitFor(() => tv.evaluate(() => Host.players.some(p => p.name === 'Lily 2'))), '"No, I\'m someone new": they join as "Lily 2"');
  await tv.evaluate(pid => Host.removePlayer(pid), lilyPid);
  check(await waitFor(() => tv.evaluate(() => Host.players.some(p => p.name === 'Lily') && !Host.players.some(p => p.name === 'Lily 2'))),
    'once the first Lily is removed, "Lily 2" goes back to being "Lily"');
  check(await waitFor(() => otherLily.evaluate(() => Player.name === 'Lily')), '… and their phone shows "Lily" too');

  /* ---------- Young player option when joining on a phone ---------- */
  const sam = await page({ width: 375, height: 700 });
  await sam.goto(`${BASE}?join=TEST&local`);
  check(await sam.evaluate(() => {
    const b = document.querySelector('#youngToggle');
    return !!b && b.getAttribute('aria-pressed') === 'false' &&
      document.documentElement.scrollWidth <= window.innerWidth + 1;
  }), 'phone join screen shows "I\'m a young player" toggle (off by default) and fits a phone width');
  await sam.click('#youngToggle');
  check(await sam.evaluate(() => {
    const b = document.querySelector('#youngToggle');
    return b?.getAttribute('aria-pressed') === 'true' && b.classList.contains('on');
  }), 'tapping "I\'m a young player" switches it on');
  await sam.fill('#nameIn', 'Sam');
  await sam.click('.pbig[type=submit]');
  const samPid = await waitFor(() => tv.evaluate(() => !!Host.players.find(p => p.name === 'Sam')))
    .then(() => tv.evaluate(() => Host.players.find(p => p.name === 'Sam')?.pid));
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid)?.easy === true &&
    document.querySelector(`[data-act=easy][data-val="${pid}"]`)?.getAttribute('aria-pressed') === 'true', samPid)),
    'joining with "I\'m a young player" on sets easy on the TV and lights up their 🌱 button');
  check(await waitFor(() => sam.evaluate(() => Player.easy === true && !!document.querySelector('.bar .young-badge'))),
    '… and Sam\'s phone shows the 🌱 badge in the top bar');
  await tv.click(`[data-act=easy][data-val="${samPid}"]`);
  check(await waitFor(() => sam.evaluate(() => Player.easy === false && !document.querySelector('.bar .young-badge'))),
    'turning 🌱 off on the TV updates Sam\'s phone');
  await tv.click(`[data-act=easy][data-val="${samPid}"]`);
  await waitFor(() => tv.evaluate(pid => Host.player(pid)?.easy === true, samPid));
  await sam.evaluate(() => sessionStorage.setItem('bdg-easy', 'false'));
  await sam.reload();
  check(await waitFor(() => sam.evaluate(() => Player.easy === true && !!document.querySelector('.bar .young-badge'))),
    'reloading Sam\'s phone with stale local state keeps the TV\'s 🌱 setting and re-syncs the phone');
  check(await tv.evaluate(pid => Host.player(pid)?.easy === true, samPid),
    '… without wiping out Sam\'s 🌱 setting on the TV');
  await sam.close();
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid) && !Host.player(pid).connected, samPid)),
    "Sam's phone goes quiet");
  const samAgain = await page({ width: 375, height: 700 });
  await samAgain.goto(`${BASE}?join=TEST&local`);
  await samAgain.fill('#nameIn', 'Sam');
  await samAgain.click('.pbig[type=submit]');
  check(await waitFor(() => samAgain.evaluate(() => /Are you Sam\?/.test(document.body.innerText))),
    'a new phone called "Sam" is asked "Are you Sam?"');
  await samAgain.click('text=Yes, I\'m Sam');
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid)?.connected && Host.player(pid)?.easy === true, samPid)),
    'claiming Sam\'s seat without toggling young player keeps Sam\'s 🌱 setting on the TV');
  check(await waitFor(() => samAgain.evaluate(() => Player.easy === true && !!document.querySelector('.bar .young-badge'))),
    '… and syncs the 🌱 badge back to the new phone');
  // The TV's setting changes while Sam's phone is away: joining again from the form without
  // touching the toggle (which still shows the old choice) keeps what the TV says.
  await samAgain.goto('about:blank');
  check(await waitFor(() => tv.evaluate(pid => !Host.player(pid).connected, samPid)), "Sam's new phone goes quiet");
  await tv.click(`[data-act=easy][data-val="${samPid}"]`);
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid).easy === false, samPid)), "the TV turns Sam's 🌱 off while the phone is away");
  await samAgain.goto(`${BASE}?local`);
  await samAgain.evaluate(() => sessionStorage.setItem('bdg-code', '"ZZZZ"'));  // so the form is shown
  await samAgain.goto(`${BASE}?join=TEST&local`);
  check(await waitFor(() => samAgain.evaluate(() => document.querySelector('#youngToggle')?.getAttribute('aria-pressed') === 'true')),
    "Sam's join form still shows the old choice");
  await samAgain.click('.pbig[type=submit]');
  check(await waitFor(() => samAgain.evaluate(() => !!Player.view && Player.easy === false)) &&
    await tv.evaluate(pid => Host.player(pid).connected && Host.player(pid).easy === false, samPid),
    'joining again without touching the toggle keeps the TV\'s 🌱 setting');
  await samAgain.close();
  await waitFor(() => tv.evaluate(pid => !Host.player(pid).connected, samPid));
  // Someone who taps the toggle on means it, even when they then carry on as a player the TV has as off.
  await tv.evaluate(pid => { Host.player(pid).easy = false; Host.save(); Host.update(); }, samPid);
  const samTaps = await page({ width: 375, height: 700 });
  await samTaps.goto(`${BASE}?join=TEST&local`);
  await samTaps.fill('#nameIn', 'Sam');
  await samTaps.click('#youngToggle');
  await samTaps.click('.pbig[type=submit]');
  await samTaps.click('text=Yes, I\'m Sam');
  check(await waitFor(() => tv.evaluate(pid => Host.player(pid)?.connected && Host.player(pid)?.easy === true, samPid)),
    'tapping "I\'m a young player" on, then claiming Sam\'s seat, turns 🌱 on for Sam on the TV');
  await tv.evaluate(pid => Host.removePlayer(pid), samPid);
  await samTaps.close();

  /* ---------- Restarting the TV app ---------- */
  const before = await tv.evaluate(() => Host.activePlayers().map(p => p.pid + '=' + p.name).sort().join());
  await tv.click('[data-act="restart"]');
  await tv.click('#dialog .btn.primary');  // "Restart the app? Everyone stays joined."
  await tv.waitForLoadState('load');
  check(await waitFor(() => tv.evaluate(b => typeof Host !== 'undefined' && Host.netStatus === 'ready' &&
    Host.activePlayers().map(p => p.pid + '=' + p.name).sort().join() === b, before), 20000),
    'after ↻ Restart on the TV, the same players reconnect by themselves, with the same names (no "2"s)');
  check(await tv.evaluate(() => Host.code === 'TEST'), '… and the join code is the same');

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
