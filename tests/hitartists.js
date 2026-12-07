// Checks Name That Tune's every-song artists (data/hit-artists.js) against a made-up music folder.
// Run: python3 -m http.server 8080 (in this folder), then node tests/hitartists.js
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const BASE = 'http://localhost:8080/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

// A tiny WAV (no tags: the game goes by the folder and file names, as it does for many real files).
function wav(file) {
  const n = 800, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, b);
}

(async () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hitartists-')), 'Music');
  const files = [
    'The Beatles/Revolver/03 Doctor Robert.wav',                         // album track: counts
    'The Beatles/Revolver (Stereo Version)/03 Doctor Robert.wav', // …a second copy: the same song
    'The Beatles/Help!/07 Help! (Remastered 2009).wav',                       // a listed hit
    'The Beatles/Help! (Mono)/07 Help!.wav',                                   // …again: still one song
    'The Beatles/Anthology 2/06 For No One.wav',                           // Anthology: left out
    'The Beatles/Rubber Soul/10 Wait (Take 1).wav',                    // a take: left out
    'Motown Chartbusters Vol 3/07 Edwin Starr - Stop Her on Sight.wav',        // Motown compilation: counts
    'Michael McDonald/Motown/01 Reach Out I\'ll Be There.wav',                // a covers album called Motown: not his
    'Some Band/First Album/01 An Obscure Song.wav',                            // nobody in particular: left out
  ];
  for (const f of files) wav(path.join(root, f));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await tv.goto(`${BASE}?host&local&code=HITA`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const ph = await ctx.newPage();
  await ph.goto(`${BASE}?join=HITA&local`);
  await ph.fill('#nameIn', 'Ann');
  await ph.click('.pbig[type=submit]');
  await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 1));
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'startGame', 'music'));
  await tv.setInputFiles('#musicFolder', root);
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done'), 20000), 'the folder is searched');

  const got = await tv.evaluate(() => MusicLibrary.hitTracks.map(t => ({ artist: t.artist, title: t.title, extra: !!t.extra, year: t.year, files: t.files.length })));
  const find = (title, artist) => got.filter(t => t.title.toLowerCase() === title.toLowerCase() && (!artist || t.artist.includes(artist)));
  console.log('  found:', got.map(t => `${t.artist} - ${t.title}${t.extra ? ' (extra)' : ''} ×${t.files}`).join('; '));
  check(find('Doctor Robert').length === 1 && find('Doctor Robert')[0].extra, 'a Beatles album track counts');
  check(find('Doctor Robert')[0]?.files === 2, '…and its two copies are one song');
  check(find('Help!').length === 1 && !find('Help!')[0].extra && find('Help!')[0].files === 2, 'a listed hit is still one song, not doubled');
  check(!got.some(t => /for no one|wait/i.test(t.title)), 'Anthology tracks and takes are left out');
  check(find('Stop Her on Sight', 'Edwin Starr').length === 1, 'a Motown artist on a compilation counts');
  check(!got.some(t => /michael mcdonald/i.test(t.artist)), 'a covers album called "Motown" does not');
  check(!got.some(t => /obscure/i.test(t.title)), 'an ordinary song by someone else is still left out');
  const y = find('Doctor Robert')[0]?.year;
  check(y >= 1962 && y <= 1970, `an every-song track gets a year from the artist's time (${y})`);
  check(await tv.evaluate(() => /other songs by the Beatles, Motown and Stax artists/.test(document.body.innerText)), 'the setup screen says how many of those it found');

  // An every-song track never gets "Which decade?" (its year is a guess).
  const types = await tv.evaluate(() => {
    const t = MusicLibrary.hitTracks.find(x => x.extra && /doctor robert/i.test(x.title));
    const seen = new Set();
    for (let i = 0; i < 300; i++) { const q = Host.game.buildHitQuestion(t); if (q) seen.add(q.type); }
    return [...seen];
  });
  check(types.length && !types.includes('decade'), `no decade question for it (${types.join(', ')})`);

  // A big every-song artist is thinned out, so they can't take over a game.
  const share = await tv.evaluate(() => {
    const keep = MusicLibrary.hitTracks;
    const fake = Array.from({ length: 200 }, (_, i) => ({ ...keep[0], extra: true, artist: 'The Beatles', title: 'Song ' + i, year: 1965 }));
    MusicLibrary.hitTracks = [...keep, ...fake];
    let n = 0;
    for (let i = 0; i < 50; i++) n += MusicLibrary.eligible('hits', [1960]).filter(t => t.extra && t.artist === 'The Beatles').length;
    MusicLibrary.hitTracks = keep;
    return n / 50;
  });
  check(share > 10 && share < 32, `200 Beatles album tracks: about 20 are in the running at a time (${share.toFixed(1)})`);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
