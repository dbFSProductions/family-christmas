// Regression checks for Music Quiz song matching (js/quizsongs.js).
// Artists named by a short or possessive form ("Kylie's", "Which Spice Girl")
// must still find the song, including the fallback to another hit by the artist.
// Run: python3 -m http.server 8080 (in this folder), then node tests/quizsongs.js
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await page.goto(`${BASE}?host&local&code=QUIZ`);
  await page.waitForFunction(() => typeof QuizSongs !== 'undefined' && typeof Hits !== 'undefined' && Hits.list.length > 0);

  const out = await page.evaluate(() => {
    const track = h => ({ hit: h, files: [{}], artist: h.artist, title: h.title, year: h.year });
    const kylieHit = Hits.list.find(h => /Kylie Minogue/.test(h.artist) && /Can't Get You Out of My Head/.test(h.title));
    const spiceHits = Hits.list.filter(h => /Spice Girls/.test(h.artist));
    MusicLibrary.phase = 'done';

    MusicLibrary.hitTracks = [track(kylieHit)];
    const kylie = QuizSongs.trackFor("Kylie's 'Can't Get You Out of My Head' was on which 2001 album?", 'Fever');

    MusicLibrary.hitTracks = spiceHits.map(track);
    const spice = QuizSongs.trackFor("Which Spice Girl was known as 'Posh'?", 'Victoria');

    return {
      kylieAlias: QuizSongs.artistKey('Kylie'),
      spiceAlias: QuizSongs.artistKey('Spice Girl'),
      kylie: kylie && `${kylie.artist} — ${kylie.title}`,
      spice: spice && `${spice.artist} — ${spice.title}`,
      spiceIsSpiceGirls: !!spice && /Spice Girls/.test(spice.artist),
    };
  });

  check(out.kylieAlias === 'kylie', 'the short name "Kylie" is an artist key');
  check(out.spiceAlias === 'spicegirl', 'the singular "Spice Girl" is an artist key');
  check(out.kylie === "Kylie Minogue — Can't Get You Out of My Head", `the Kylie question plays its own song (${out.kylie})`);
  check(out.spiceIsSpiceGirls, `the Spice Girl question falls back to a Spice Girls hit (${out.spice})`);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });