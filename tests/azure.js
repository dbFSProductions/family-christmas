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
