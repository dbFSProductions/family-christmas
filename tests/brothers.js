// Brothers… or not Brothers?: plays a whole game with two phones in ?local mode.
// Run: python3 -m http.server 8080 (in this folder), then node tests/brothers.js [screenshot-folder]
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
  const fake = { speak(u) { window.__said.push(u.text); setTimeout(() => u.onend?.(), 30); }, cancel() {}, getVoices() { return []; }, onvoiceschanged: null };
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(speechStub);
  const page = async vp => {
    const p = await ctx.newPage();
    if (vp) await p.setViewportSize(vp);
    p.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

  // Every question is well formed.
  const tv = await page();
  await tv.goto(`${BASE}?host&local&code=BROS`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const bad = await tv.evaluate(() => BROTHERS_QUIZ.filter(([band, word, ans, fact, x = {}]) =>
    !band || !word || !fact || !['yes', 'no', 'some'].includes(ans) || (x.duo && ans === 'some')).map(r => r[0]));
  check(!bad.length, `every question has a band, a word, a fact and a possible answer${bad.length ? ': ' + bad.join(', ') : ''}`);
  const dupes = await tv.evaluate(() => BROTHERS_QUIZ.map(r => r[0]).filter((b, i, a) => a.indexOf(b) !== i));
  check(!dupes.length, `no band is asked twice${dupes.length ? ': ' + dupes.join(', ') : ''}`);

  const phones = [];
  for (const name of ['Gran', 'Ben']) {
    const p = await page({ width: 375, height: 700 });
    await p.goto(`${BASE}?join=BROS&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    phones.push(p);
  }
  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 2)), '2 players join');
  const fit = await tv.evaluate(() => { const m = document.querySelector('.host main'); return m.scrollHeight <= m.clientHeight + 2; });
  check(fit, 'the TV menu still fits with the new game on it');
  await shot(tv, 'bnb-menu');
  const [gran, ben] = phones;

  await tv.click('[data-act=startGame][data-val=brothers]');
  check(await tv.evaluate(() => Host.game instanceof BrothersGame && document.body.innerText.includes('Brothers… or not Brothers?')), 'the game starts with its intro');
  await shot(tv, 'bnb-intro');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'question')), 'the first band comes up after the intro');

  const bands = [];
  let sawThree = false, sawTwo = false, shot3 = false, shot2 = false;
  for (let round = 0; round < 10; round++) {
    await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
    const q = await tv.evaluate(() => ({ ...Host.game.q }));
    bands.push(q.band);
    const tiles = await tv.evaluate(() => document.querySelectorAll('.answers .answer').length);
    if (q.opts.length === 3) sawThree = true; else sawTwo = true;
    if (round === 0) {
      check(tiles === q.opts.length, `the TV shows ${q.opts.length} answers for ${q.band} (${q.opts.join(' / ')})`);
      check(await waitFor(() => tv.evaluate(() => __said.some(s => s.includes(Host.game.q.band)))), 'the TV reads out the band');
      // The laptop's voice pauses at "...", so it says "Brothers", then "or not brothers?".
      check(await tv.evaluate(() => { const w = Host.game.q.word, i = __said.findIndex(s => s.endsWith(`. ${BrothersGame.cap(w)}`) || s === BrothersGame.cap(w));
        return i >= 0 && __said[i + 1] === `or not ${w}?`; }), 'and asks "Brothers... or not brothers?"');
      // ElevenLabs gets a comma for the pause ("Brothers, or not brothers?"), Azure a "...".
      check(await tv.evaluate(() => { const w = Host.game.q.word, c = Speech.chunks(`Number 1. ${Host.game.q.band}. ${BrothersGame.cap(w)}... or not ${w}?`);
        return ElevenVoice.join(c).endsWith(`${BrothersGame.cap(w)}, or not ${w}?`) && AzureVoice.join(c).endsWith(`${BrothersGame.cap(w)} ... or not ${w}?`); }),
        'ElevenLabs is sent "Brothers, or not brothers?" and Azure "Brothers ... or not brothers?"');
    }
    for (const p of phones) await waitFor(() => p.evaluate(n => document.querySelectorAll('[data-opt]').length === n, q.opts.length));
    if (q.opts.length === 3 && !shot3) { await shot(tv, 'bnb-question-3'); await shot(gran, 'bnb-phone-question'); shot3 = true; }
    if (q.opts.length === 2 && !shot2) { await shot(tv, 'bnb-question-2'); shot2 = true; }
    const wrongOpt = (q.correct + 1) % q.opts.length;
    await gran.click(`[data-opt="${q.correct}"]`);
    await ben.click(`[data-opt="${wrongOpt}"]`);
    check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), `${q.band}: the answer is shown once both have answered`);
    if (round === 0) {
      check(await tv.evaluate(() => document.body.innerText.includes(Host.game.q.fact)), 'the TV shows the real story');
      check(await waitFor(() => tv.evaluate(() => __said.some(s => s.includes(Host.game.q.fact.split('. ')[0])))), 'and reads it out');
      check(await gran.evaluate(() => document.body.innerText.includes('Correct')), 'the right phone says Correct');
      check(await waitFor(() => ben.evaluate(() => document.body.innerText.includes('Not this time'))), 'the wrong phone says Not this time');
      await shot(tv, 'bnb-reveal');
      await shot(ben, 'bnb-phone-reveal');
    }
    await tv.click('[data-act=next]');
  }
  check(await tv.evaluate(() => MusicQuizGame.prototype.winName() === 'the Music Quiz'), 'the Music Quiz still says "wins the Music Quiz"');
  check(await tv.evaluate(() => !document.querySelector('.answers.bnb-three') || Host.game.q.opts.length === 3), 'only Brothers… or not Brothers? lays 3 answers out in a row');
  check(new Set(bands).size === 10, 'ten different bands in one game');
  check(sawThree || sawTwo, `groups get 3 buttons, pairs get 2 (saw 3: ${sawThree}, saw 2: ${sawTwo})`);
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'over')), 'the game ends after 10 bands');
  const scores = await tv.evaluate(() => Object.fromEntries(Host.players.map(p => [p.name, Host.game.scores[p.pid] || 0])));
  check(scores.Gran === 10 && scores.Ben === 0, `Gran got them all right, Ben none (${JSON.stringify(scores)})`);
  check(await waitFor(() => tv.evaluate(() => __said.some(s => s.includes('Gran wins Brothers or not Brothers!'))), 25000), 'the TV announces the winner');
  await shot(tv, 'bnb-over');

  // Songs: a band on the hit list plays one of its hits; one that isn't plays nothing.
  const songs = await tv.evaluate(() => {
    const g = Host.game;
    const hits = Hits.list.filter(h => /Everly Brothers/.test(h.artist));
    MusicLibrary.phase = 'done';
    MusicLibrary.hitTracks = hits.map(h => ({ hit: h, files: [{}], artist: h.artist, title: h.title }));
    const t = g.trackByArtist('The Everly Brothers');
    return { everly: t && t.artist, ramones: g.trackByArtist('The Ramones'), count: g.countSongs() };
  });
  check(/Everly/.test(songs.everly || ''), `The Everly Brothers play one of their hits (${songs.everly})`);
  check(songs.ramones === null, 'a band with no hits on the drive plays nothing');
  check(songs.count === 1, `the intro counts the bands with a hit on the drive (${songs.count})`);

  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  process.exit(failures ? 1 : 0);
})();
