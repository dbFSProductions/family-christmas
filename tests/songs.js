// Checks that the Music Quiz plays a bit of the song after the answer, when it's in the music folder.
// Run: python3 -m http.server 8080 (in this folder), then node tests/songs.js
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const BASE = 'http://localhost:8080/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

// A 60-second tone with a second of silence first, named like a real song file.
function wav(file) {
  const rate = 8000, n = rate * 60, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = i < rate ? 128 : 128 + Math.round(50 * Math.sin(2 * Math.PI * 440 * i / rate));
  fs.writeFileSync(file, b);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'songs-'));
  const song = path.join(dir, 'Dusty Springfield - Son of a Preacher Man.wav');
  const trex = path.join(dir, 'T. Rex - Get It On.wav');
  wav(song); wav(trex);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await tv.goto(`${BASE}?host&local&code=SONG`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));
  const ph = await ctx.newPage();
  await ph.setViewportSize({ width: 390, height: 760 });
  await ph.goto(`${BASE}?join=SONG&local`);
  await ph.fill('#nameIn', 'Ann');
  await ph.click('.pbig[type=submit]');
  await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 1));

  const PREACHER = ["Who sang 'Son of a Preacher Man' in 1968?", 'Dusty Springfield', 'Lulu', 'Cilla Black', 'Sandie Shaw'];
  // Start a Music Quiz whose questions are all the Dusty Springfield one.
  const start = (id, row = PREACHER) => tv.evaluate(([id, row]) => {
    Host.onAction(HOST_ACTOR, 'menu');
    Host.onAction(HOST_ACTOR, 'startGame', id);
    Host.game.draw = dec => { const [q, correct, ...wrong] = row; const opts = [correct, ...wrong]; return { dec, q, opts, correct: 0 }; };
  }, [id, row]);
  const audioOn = () => tv.evaluate(() => !document.getElementById('audio').paused && !!QuizSongs.playing);

  // Older Safari can't read lookbehind regexes ((?<= / (?<!)): one stopped the Music Quiz starting at all.
  const look = [];
  for (const d of ['js', 'js/games', 'data']) for (const f of fs.readdirSync(d)) if (f.endsWith('.js') && /\(\?<[=!]/.test(fs.readFileSync(path.join(d, f), 'utf8'))) look.push(f);
  check(!look.length, `no lookbehind regexes, for older Safari${look.length ? ' (' + look.join(', ') + ')' : ''}`);
  const diff = await tv.evaluate(() => {
    const oldRe = new RegExp("'(?![a-z])|(?<![a-z])'", 'gi');   // what v47–v50 used (fine in Chrome)
    const now = t => t.replace(/'/g, (m, i, str) => /[a-z]/i.test(str[i - 1] || '') && /[a-z]/i.test(str[i + 1] || '') ? m : ' ');
    const texts = [...Object.values(MUSIC_QUIZ).flat().flatMap(r => r.slice(0, 2)), "Rick's 'Hey Jude' don't", "'Tis", "rock 'n' roll"];
    return texts.filter(t => t.replace(oldRe, ' ') !== now(t));
  });
  check(!diff.length, `the new apostrophe handling matches the old one on every question${diff.length ? ' (' + diff.slice(0, 3).join(' | ') + ')' : ''}`);
  // If the song code ever fails, the quiz still starts.
  await tv.evaluate(() => { window.__count = QuizSongs.ready; QuizSongs.ready = () => { throw new Error('boom'); }; Host.onAction(HOST_ACTOR, 'startGame', 'musicquiz'); });
  check(await waitFor(() => tv.evaluate(() => Host.game?.listId === 'musicquiz' && Host.game.phase === 'question')), 'with the song code broken, the Music Quiz still starts and asks a question');
  await tv.evaluate(() => { QuizSongs.ready = window.__count; Host.onAction(HOST_ACTOR, 'menu'); });

  // No folder chosen: the intro says how to get songs, and nothing plays.
  await start('musicquiz');
  check(await tv.evaluate(() => /choose your music folder in Name That Tune/.test(document.body.innerText)), 'with no music folder, the intro says to choose one in Name That Tune');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'reveal'));
  await sleep(1500);
  check(!(await audioOn()), '…and no song plays after the answer');

  // Choose the folder in Name That Tune (through the real file picker), then back to the menu.
  await tv.evaluate(() => { Host.onAction(HOST_ACTOR, 'menu'); Host.onAction(HOST_ACTOR, 'startGame', 'music'); });
  await tv.setInputFiles('#musicFiles', [song, trex]);
  await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done'), 15000);
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
  check(await waitFor(() => tv.evaluate(() => MusicLibrary.phase === 'done' && MusicLibrary.hitTracks.length === 2), 15000), 'the song files are found as hits');

  for (const id of ['musicquiz', 'musicquiz-hard']) {
    await start(id);
    check(await tv.evaluate(() => /a bit of the song plays .* \(2 of the 128 /.test(document.body.innerText)), `${id}: the intro says how many songs are in the folder`);
    await waitFor(() => tv.evaluate(() => ['question', 'blind'].includes(Host.game.phase)));
    await tv.evaluate(() => Host.game.reveal());
    check(await waitFor(() => audioOn(), 8000), `${id}: after the answer, the song plays`);
    check(await tv.evaluate(() => document.getElementById('audio').currentTime > 0.8), `${id}: …from where the sound starts (after the silence)`);
    check(await tv.evaluate(() => /Now playing: Son of a Preacher Man — Dusty Springfield/.test(document.body.innerText)), `${id}: the TV says what's playing`);
    await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'next'));
    await sleep(300);
    check(!(await audioOn()) && await tv.evaluate(() => document.getElementById('audio').paused), `${id}: Next stops the song`);
  }

  // No song named, but the answer is a band on the drive: one of theirs plays.
  await start('musicquiz', ['Marc Bolan was the frontman of which band?', 'T. Rex', 'Roxy Music', 'Slade', 'Mud']);
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  await tv.evaluate(() => Host.game.reveal());
  check(await waitFor(() => audioOn(), 8000) && await tv.evaluate(() => /Now playing: Get It On — T\. Rex/.test(document.body.innerText)), 'Marc Bolan question: a T. Rex song plays');
  // The answer's an artist who isn't on the drive: nothing, not a song by someone else the question names.
  await start('musicquiz', ["Whose 'Release Me' kept the Beatles off No.1 in 1967?", 'Engelbert Humperdinck', 'Tom Jones', 'Frankie Vaughan', 'Matt Monro']);
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  await tv.evaluate(() => Host.game.reveal());
  await sleep(1500);
  check(!(await audioOn()), "an artist who isn't in the folder: no song plays");

  // Next pressed while the scores are still being read: the song must never start.
  await start('musicquiz');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  await tv.evaluate(() => { window.__busy = true; window.__realBusy = Speech.busy; Speech.busy = () => window.__busy; Speech.mode = 'question'; Host.game.reveal(); });
  await sleep(1000);
  check(!(await audioOn()), 'the song waits for the scores to be read out');
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'next'));
  await tv.evaluate(() => { window.__busy = false; });
  await sleep(1500);
  check(!(await audioOn()), "…and if Next comes first, it doesn't start over the next question");
  await tv.evaluate(() => { Speech.busy = window.__realBusy; Speech.mode = 'off'; });

  // A song playing on the last question: Next goes to the final scores without a hitch.
  await start('musicquiz');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  await tv.evaluate(() => { Host.game.round = Host.game.length - 1; Host.game.reveal(); });
  await waitFor(() => audioOn(), 8000);
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'next'));
  await sleep(300);
  check(await tv.evaluate(() => Host.game.phase === 'over' && document.getElementById('audio').paused), 'Next on the last question stops the song and shows the final scores');

  // Eight players, buzz-in, a song playing: the answer screen still fits, Next included.
  for (const n of ['Bob', 'Cal', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal']) {
    const p = await ctx.newPage(); await p.goto(`${BASE}?join=SONG&local`); await p.fill('#nameIn', n); await p.click('.pbig[type=submit]');
  }
  await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 8));
  await tv.setViewportSize({ width: 1280, height: 720 });
  await start('musicquiz-hard');
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'blind'));
  await tv.evaluate(() => Host.game.reveal());
  await waitFor(() => audioOn(), 8000);
  check(await tv.evaluate(() => { const b = document.querySelector('[data-act=next]')?.getBoundingClientRect(); return !!b && b.bottom <= innerHeight && document.documentElement.scrollHeight <= innerHeight + 2; }), '8 players, 1280×720, song playing: the answer screen fits, Next included');

  // Back to the menu mid-song stops it; Name That Tune still has its own audio afterwards.
  await tv.evaluate(() => Host.game.reveal());
  await waitFor(() => audioOn(), 8000);
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'menu'));
  await sleep(300);
  check(await tv.evaluate(() => document.getElementById('audio').paused && !QuizSongs.playing), 'leaving the game stops the song');
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'startGame', 'music'));
  check(await tv.evaluate(() => typeof Host.game.audio.onplay === 'function'), 'Name That Tune still sets up its player afterwards');

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
