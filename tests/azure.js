// Checks the Azure voice option on the TV against a pretend Azure (no real key needed).
// Run: python3 -m http.server 8080 (in this folder), then node tests/azure.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const SHOTS = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

// 0.3s of silence as a WAV, standing in for Azure's MP3.
function wav() {
  const n = 2400, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    window.__said = [];
    const fake = { speak(u) { window.__said.push(u.text); }, cancel() {}, getVoices() { return []; }, onvoiceschanged: null };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  });
  const calls = [];
  let keyWorks = true, ttsWorks = true;
  await ctx.route('https://uksouth.tts.speech.microsoft.com/**', async route => {
    const req = route.request();
    const ok = req.headers()['ocp-apim-subscription-key'] === 'GOODKEY' && keyWorks;
    calls.push({ url: req.url(), body: req.postData() });
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    if (!ok) return route.fulfill({ status: 401, headers: cors, body: '' });
    if (req.url().endsWith('/voices/list')) {
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify([
        { ShortName: 'en-GB-SoniaNeural', LocalName: 'Sonia', Locale: 'en-GB', Gender: 'Female' },
        { ShortName: 'en-GB-RyanNeural', LocalName: 'Ryan', Locale: 'en-GB', Gender: 'Male', StyleList: ['cheerful', 'chat'] },
        { ShortName: 'en-US-JennyNeural', LocalName: 'Jenny', Locale: 'en-US', Gender: 'Female' },
        { ShortName: 'en-US-Ava:DragonHDLatestNeural', LocalName: 'Ava', Locale: 'en-US', Gender: 'Female' },
        { ShortName: 'fr-FR-DeniseNeural', LocalName: 'Denise', Locale: 'fr-FR', Gender: 'Female' },
      ]) });
    }
    if (!ttsWorks) return route.fulfill({ status: 500, headers: cors, body: '' });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'audio/wav' }, body: wav() });
  });
  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  tv.on('dialog', d => d.accept());
  await tv.goto(`${BASE}?host&local&code=AZUR`);
  await tv.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  await tv.click('[data-act=engine][data-val=azure]');
  check(await tv.evaluate(() => !!document.querySelector('#azureForm')), 'choosing Azure asks for the key and region');
  await tv.fill('#azKey', 'BADKEY');
  await tv.fill('#azRegion', 'UK South');
  await tv.click('#azureForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('didn’t accept'))), 'a wrong key says so');
  await tv.fill('#azKey', 'GOODKEY');
  await tv.click('#azureForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => !!document.querySelector('#azureVoicePick'))), 'a working key shows the Azure voice list');
  check(await tv.evaluate(() => document.querySelectorAll('#azureVoicePick option').length === 4), 'only English voices are listed (with your own key, the HD ones and the rest)');
  check(await tv.evaluate(() => JSON.parse(localStorage.getItem('bdg-azure')).region === 'uksouth'), 'region tidied to "uksouth" and saved on this laptop');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-azure.png` });
  const before = calls.length;
  await tv.selectOption('#azureVoicePick', 'en-GB-RyanNeural');
  await sleep(500);
  const sent = calls.slice(before).filter(c => c.url.endsWith('/v1')).map(c => c.body);
  check(sent.length && sent.every(b => b.includes('en-GB-RyanNeural')) && sent.some(b => b.includes('This is my voice.')), 'picking a voice speaks with it through Azure');
  check(await tv.evaluate(() => window.__said.length === 0), 'the laptop voice stays quiet while Azure works');
  // Moods: Ryan has some, so a Mood list appears.
  check(await waitFor(() => tv.evaluate(() => document.querySelectorAll('#azureStylePick option').length === 3)), 'a voice with moods shows a Mood list (Normal, Cheerful, Chat)');
  const b2 = calls.length;
  await tv.selectOption('#azureStylePick', 'cheerful');
  await sleep(500);
  const moodSent = calls.slice(b2).filter(c => c.url.endsWith('/v1')).map(c => c.body);
  check(moodSent.length && moodSent.every(b => b.includes('<mstts:express-as style="cheerful">') && b.includes('xmlns:mstts')), 'choosing a mood sends it to Azure');
  await tv.click('[data-act=rate][data-val="1.3"]');
  await sleep(500);
  check(calls.slice(b2).some(c => c.url.endsWith('/v1') && c.body.includes('rate="+30%"')), '🎤 Game show speed is 30% faster');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-azure-mood.png` });
  await tv.selectOption('#azureVoicePick', 'en-GB-SoniaNeural');
  await sleep(300);
  check(await tv.evaluate(() => !document.querySelector('#azureStylePick') && !AzureVoice.settings.style), "a voice without moods hides the list and drops the mood");
  // Reload: the key is remembered.
  await tv.reload();
  await tv.click('#hostHeader [data-act=settings]');
  check(await waitFor(() => tv.evaluate(() => AzureVoice.ok && !!document.querySelector('#azureVoicePick'))), 'after a reload the key and voice are remembered');
  // A sentence read before is kept on this laptop: not fetched again, even after a reload.
  const spoken = async (text, from = calls.length) => {
    await waitFor(() => tv.evaluate(() => !Speech.busy()));
    await tv.evaluate(t => Speech.say(t), text);
    await sleep(300);
    const done = await waitFor(() => tv.evaluate(() => !Speech.busy() && !AzureVoice.playing));
    await sleep(200);
    return { done, fetched: calls.slice(from).filter(c => c.url.endsWith('/v1')).length };
  };
  const first = await spoken('Roll the dice again.');
  const again = await spoken('Roll the dice again.');
  check(first.done && first.fetched === 1 && again.done && again.fetched === 0, `the same sentence twice: fetched once (${first.fetched}, then ${again.fetched})`);
  await tv.reload();
  await waitFor(() => tv.evaluate(() => AzureVoice.ok));
  const played = await tv.evaluate(() => { window.__played = 0; const p = AzureVoice.play; AzureVoice.play = function (...a) { window.__played++; return p.apply(this, a); }; return window.__played; });
  const later = await spoken('Roll the dice again.');
  check(played === 0 && later.done && later.fetched === 0 && await tv.evaluate(() => window.__played === 1 && !window.__said.length), 'after a reload it plays the saved clip: nothing fetched, and not the laptop voice');
  await tv.evaluate(() => AzureVoice.setVoice('en-GB-RyanNeural'));
  const other = await spoken('Roll the dice again.');
  await tv.evaluate(() => AzureVoice.setVoice('en-GB-SoniaNeural'));
  const back = await spoken('Roll the dice again.');
  check(other.fetched === 1 && back.fetched === 0, 'another voice is fetched for itself, and going back to the first one is not');
  const swapFrom = calls.length;
  await tv.evaluate(async () => { const p = AzureVoice.fetchAudio('Quick switch.'); AzureVoice.settings.voice = 'en-GB-RyanNeural'; await p; AzureVoice.settings.voice = 'en-GB-SoniaNeural'; });
  const swap = calls.slice(swapFrom).filter(c => c.body?.includes('Quick switch.'));
  check(swap.length === 1 && swap[0].body.includes('en-GB-SoniaNeural'), 'a voice changed just as a line is fetched: the clip is still in the voice it is kept under');
  // A saved clip that won't play is thrown away and fetched afresh next time.
  await tv.evaluate(async () => { const c = await SavedClips.open(); for (const k of await c.keys()) await c.put(k, new Response('not a sound')); AzureVoice.clearCache(); });
  const broken = await spoken('Roll the dice again.');
  const fresh = await spoken('Roll the dice again.');
  check(broken.done && broken.fetched === 0 && fresh.fetched === 1, "a saved clip that won't play doesn't get stuck: fetched again the next time");
  // Only so many are kept, and the one used longest ago goes first.
  check(await tv.evaluate(async () => {
    await SavedClips.clear();
    const max = SavedClips.MAX, b = new Blob(['x']);
    SavedClips.MAX = 2;
    await SavedClips.put('one', b); await SavedClips.put('two', b);
    await SavedClips.get('one'); await new Promise(r => setTimeout(r, 300));   // used again: 'two' is now the oldest
    await SavedClips.put('three', b);
    const left = [];
    for (const k of ['one', 'two', 'three']) if (await SavedClips.get(k)) left.push(k);
    SavedClips.MAX = max; await SavedClips.clear();
    return left.join();
  }) === 'one,three', 'a full store drops the clip used longest ago');
  // A browser without the store (or that refuses it, or never answers) fetches as before.
  for (const [how, open] of [['refuses', "() => Promise.reject(new Error('no'))"], ['never answers', '() => new Promise(() => {})']]) {
    await tv.evaluate(open => { window.__open = SavedClips.open; SavedClips.open = eval(open); AzureVoice.clearCache(); }, open);
    const r = await spoken(`The store ${how}.`);
    check(r.done && r.fetched === 1, `if the browser's store ${how}, the voice still reads`);
    await tv.evaluate(() => { SavedClips.open = window.__open; });
  }
  await tv.click('#hostHeader [data-act=settings]');   // open again after the reload
  // Azure fails mid-game: the laptop voice takes over.
  ttsWorks = false;
  await tv.evaluate(() => Speech.say('Question one. What is the capital of France?'));
  check(await waitFor(() => tv.evaluate(() => window.__said.join(' ').includes('capital of France'))), 'if Azure fails, the laptop voice reads it instead');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('using the laptop’s voice'))), 'the TV menu says Azure stopped working');
  // Forget.
  await tv.click('[data-act=azureForget]');
  await tv.click('#dialog .btn.primary');
  check(await tv.evaluate(() => !localStorage.getItem('bdg-azure') && !!document.querySelector('#azureForm')), '"Forget key" removes it from this laptop');
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
