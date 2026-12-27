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
  files.push('Britney Spears/...Baby One More Time/01 ...Baby One More Time.wav');   // a folder starting with dots is still an album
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

  // Chrome and Edge: the game goes through the folder itself. The same files, in a real folder
  // handle, must give exactly the same songs, without looking in the drive's own folders.
  const summary = () => MusicLibrary.hitTracks.map(t => `${t.artist}|${t.title}|${t.year}|${!!t.extra}|${t.files.length}`).sort().join('\n');
  const oldWay = await tv.evaluate(summary);
  await tv.evaluate(async files => {
    const base = await navigator.storage.getDirectory();
    const root = await base.getDirectoryHandle('Music', { create: true });
    const bytes = new Uint8Array(844).fill(128);
    for (const f of [...files, '@eaDir/The Beatles/Help!/01 Yesterday.wav', '.Trashes/The Beatles - Michelle.wav', 'cover.jpg']) {
      const parts = f.split('/'), name = parts.pop();
      let d = root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(name, { create: true })).createWritable();
      await w.write(bytes); await w.close();
    }
    window.__opened = 0;
    const get = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = function () { if (MusicLibrary.listing) window.__opened++; return get.call(this); };
    window.showDirectoryPicker = async () => root;
    MusicLibrary.hitTracks = []; MusicLibrary.phase = 'idle';
  }, files);
  await tv.evaluate(() => { MusicLibrary.files = []; Host.update(); });
  check(await waitFor(() => tv.evaluate(() => !!document.querySelector('[data-act=pickFolderOld]'))), 'Chrome: the old way is still offered, in case the new window refuses a folder');
  await tv.click('[data-act=pickFolder]');
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done')), 'Chrome: the game goes through the folder itself');
  const newWay = await tv.evaluate(summary);
  check(newWay === oldWay && newWay.length > 0, `…and finds exactly the same songs as the old way${newWay === oldWay ? '' : `:\n${newWay}\n--- old way:\n${oldWay}`}`);
  check(/Baby One More Time/.test(newWay), '…including an album whose name starts with dots');
  check(await tv.evaluate(n => MusicLibrary.files.length === n && window.__opened === 0, files.length), "…skipping the drive's own folders, and opening no songs while it lists them");
  check(await tv.evaluate(async () => {
    const f = MusicLibrary.hitTracks[0].files[0], real = await MusicLibrary.open(f);
    return !(f instanceof File) && real instanceof File && real.size === 844;
  }), '…and a song it found opens as a real file, to play');

  // A song found that way really plays, in Name That Tune and in the Music Quiz.
  const plays = await tv.evaluate(async () => {
    const n = 8000 * 60, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(60 * Math.sin(i / 3));
    const real = new File([b], 'long.wav', { type: 'audio/wav' });
    const f = { name: 'long.wav', webkitRelativePath: 'Music/long.wav', handle: { getFile: async () => real } };
    const g = Host.game, out = {}, a = document.getElementById('audio');
    const started = () => new Promise(res => { const end = Date.now() + 5000; const t = setInterval(() => { if (a.currentTime > 0 && !a.paused) { clearInterval(t); res(true); } else if (Date.now() > end) { clearInterval(t); res(false); } }, 20); });
    g.countIn = async () => {};
    const style = g.style;
    g.style = 'classic';
    out.loaded = await g.loadAndPlay({ file: f });
    out.tune = await started();
    out.gone = await g.loadAndPlay({ file: { ...f, handle: { getFile: async () => { throw new DOMException('gone', 'NotFoundError'); } } } });
    g.stopAudio();
    g.style = style;
    delete g.countIn;
    QuizSongs.play({ files: [f] });
    out.quiz = await started();
    QuizSongs.stop();
    return out;
  });
  check(plays.loaded && plays.tune, `…and it plays in Name That Tune (${JSON.stringify(plays)})`);
  check(plays.gone === false, '…a song that has gone from the drive is passed over');
  check(plays.quiz, '…and it plays in the Music Quiz');

  // Made-up folders: one that can't be read, and one that never answers (the drive has gone).
  await tv.evaluate(() => {
    const file = n => ({ kind: 'file', name: n, getFile: async () => new File(['x'], n) });
    const dir = (name, kids) => ({ kind: 'directory', name, async *values() { yield* kids; } });
    const beatles = dir('The Beatles', [dir('Help!', [file('07 Help!.mp3')])]);
    window.__dirs = {
      bad: dir('Music', [beatles, { kind: 'directory', name: 'Broken', values() { throw new DOMException('gone', 'NotFoundError'); } }]),
      hang: dir('Music', [beatles, { kind: 'directory', name: 'Sleepy', async *values() { await new Promise(r => { window.__wake = r; }); yield file('01 Yesterday.mp3'); } }]),
      deadFile: dir('Music', [beatles, dir('Now 1', [{ kind: 'file', name: '01 Yesterday.mp3', getFile: () => new Promise(() => {}) }])]),
    };
    window.__alerts = [];
    Dialog.alert = t => window.__alerts.push(t);
  });
  const pickDir = async name => { await tv.evaluate(n => { window.showDirectoryPicker = async () => window.__dirs[n]; }, name); await tv.click('[data-act=pickFolder]'); };
  const text = () => tv.evaluate(() => document.querySelector('.setup')?.innerText || '');
  await pickDir('bad');
  check(await waitFor(async () => /1 folder couldn't be read/.test(await text())) && await tv.evaluate(() => MusicLibrary.hitTracks.length === 1), "a folder that can't be read is skipped, and the screen says so");

  await pickDir('hang');
  check(await waitFor(async () => /1 song found so far/.test(await text())) && !/stopped answering/.test(await text()), 'while it looks: how many songs it has found so far');
  await tv.evaluate(() => { MusicLibrary.STALL_MS = 300; });
  check(await waitFor(async () => /stopped answering/.test(await text()) && /Music\/Sleepy/.test(await text())), 'a drive that goes quiet: it says so, and names the folder it stopped in');
  await tv.click('[data-act=useFound]');
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done' && MusicLibrary.files.length === 1 && MusicLibrary.hitTracks.length === 1)), '…and it can carry on with the songs found so far');
  await tv.evaluate(() => window.__wake());
  await sleep(200);
  check(await tv.evaluate(() => MusicLibrary.files.length === 1 && !MusicLibrary.busy), '…and the drive waking up later changes nothing');

  await pickDir('hang');
  await waitFor(async () => /found so far/.test(await text()));
  await tv.click('[data-act=cancelListing]');
  await tv.evaluate(() => window.__wake());
  await sleep(200);
  check(await tv.evaluate(() => !MusicLibrary.busy && MusicLibrary.files.length === 1 && !!document.querySelector('[data-act=begin]')), 'Cancel really stops it, and keeps the songs from before');

  await pickDir('deadFile');
  check(await waitFor(async () => /stopped answering/.test(await text())), 'the drive going quiet while song details are read: it says so too');
  await tv.click('[data-act=useFound]');
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done' && MusicLibrary.hitTracks.length === 1)), '…and it can carry on with the hits found');

  // Cancel in the folder window; and the old way, for browsers without the new one.
  await tv.evaluate(() => { window.showDirectoryPicker = async () => { throw new DOMException('no', 'AbortError'); }; });
  await tv.click('[data-act=pickFolder]');
  await sleep(100);
  check(await tv.evaluate(() => !MusicLibrary.busy && !window.__alerts.length && MusicLibrary.files.length > 0), 'pressing Cancel in the folder window changes nothing');
  await tv.evaluate(() => { window.showDirectoryPicker = undefined; });
  const chooser = tv.waitForEvent('filechooser', { timeout: 5000 });
  await tv.click('[data-act=pickFolder]');
  await chooser;
  check(/Opening your music folder/.test(await text()), 'Safari and Firefox still use the old folder window');
  await tv.evaluate(() => { MusicLibrary.OLD_STALL_MS = 100; });
  check(await waitFor(async () => /This looks stuck/.test(await text()) && /Chrome or Edge/.test(await text())), '…and after a long wait it says it looks stuck');
  await tv.setInputFiles('#musicFolder', root);
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done' && !MusicLibrary.listing)) && await tv.evaluate(summary) === oldWay, '…and still works if the list does arrive');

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
