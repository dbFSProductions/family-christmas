// Checks the ElevenLabs voice option on the TV against a pretend ElevenLabs (no real key needed).
// Run: python3 -m http.server 8080 (in this folder), then node tests/eleven.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const SHOTS = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

// 0.3s of silence as a WAV, standing in for ElevenLabs' MP3.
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
  let tts = 'ok'; // 'ok' | 'quota'
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  await ctx.route('https://previews.test/**', route => { calls.push({ url: route.request().url() }); return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'audio/wav' }, body: wav() }); });
  await ctx.route('https://api.elevenlabs.io/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    calls.push({ url: req.url(), body: req.postData() });
    const json = (status, obj) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(obj) });
    if (req.headers()['xi-api-key'] !== 'GOODKEY') return json(401, { detail: { status: 'invalid_api_key', message: 'Invalid API key' } });
    if (req.url().endsWith('/v1/voices')) {
      return json(200, { voices: [
        { voice_id: 'us1', name: 'Rachel', labels: { accent: 'american', gender: 'female', description: 'calm' }, preview_url: 'https://previews.test/rachel.wav' },
        { voice_id: 'gb1', name: 'George', labels: { accent: 'british', gender: 'male', description: 'warm' }, preview_url: 'https://previews.test/george.wav' },
        { voice_id: 'gb2', name: 'Alice', labels: { accent: 'british', gender: 'female' }, preview_url: '' },
      ] });
    }
    if (tts === 'quota') return json(401, { detail: { status: 'quota_exceeded', message: 'quota' } });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'audio/wav' }, body: wav() });
  });
  const ttsCalls = from => calls.slice(from).filter(c => c.url.includes('/text-to-speech/'));
  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await tv.goto(`${BASE}?host&local&code=ELVN`);
  await tv.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  await tv.click('[data-act=engine][data-val=eleven]');
  check(await tv.evaluate(() => !!document.querySelector('#elevenForm')), 'choosing ElevenLabs asks for the key');
  await tv.fill('#elKey', 'BADKEY');
  await tv.click('#elevenForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('didn’t accept'))), 'a wrong key says so');
  await tv.fill('#elKey', 'GOODKEY');
  await tv.click('#elevenForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => !!document.querySelector('#elevenVoicePick'))), 'a working key shows the ElevenLabs voice list');
  check(await tv.evaluate(() => [...document.querySelectorAll('#elevenVoicePick option')].map(o => o.value).join() === 'gb2,gb1,us1'), 'British voices are listed first');
  check(await tv.evaluate(() => JSON.parse(localStorage.getItem('bdg-eleven')).key === 'GOODKEY'), 'the key is saved on this laptop');
  check(await waitFor(() => Promise.resolve(ttsCalls(0).some(c => c.body.includes('I am your ElevenLabs voice')))), 'it says hello in the new voice');
  // No Archer on this account: the first voice listed. The mood starts on "calmly".
  check(await tv.evaluate(() => ElevenVoice.settings.voice === 'gb2'), 'with no Archer voice on the account, the first voice listed is chosen');
  check(await tv.evaluate(() => ElevenVoice.settings.mood === 'calm' && document.querySelector('#elevenMoodPick').value === 'calm'), 'a new key starts on the "calmly" mood');
  check(ttsCalls(0).some(c => JSON.parse(c.body).text.startsWith('[calmly] ')), '... so the hello is sent with the [calmly] tag');
  await tv.selectOption('#elevenMoodPick', '');   // back to Normal for the checks below
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-eleven.png` });
  // The lobby still fits the TV with three engine buttons.
  check(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), 'the TV menu still fits the screen');

  await sleep(300);   // the line the mood change read, in the old voice, has been sent
  let before = calls.length;
  await tv.selectOption('#elevenVoicePick', 'gb1');
  await sleep(500);
  let sent = ttsCalls(before);
  check(sent.length && sent.every(c => c.url.endsWith('/text-to-speech/gb1')) && sent.some(c => c.body.includes('This is my voice.')), 'picking a voice speaks with it through ElevenLabs');
  // Changing the voice just as a line is about to be fetched: that line is still asked for (and
  // kept) in the voice it was meant for.
  before = calls.length;
  await tv.evaluate(async () => { const p = ElevenVoice.fetchAudio('Quick switch.'); ElevenVoice.settings.voice = 'gb2'; await p; ElevenVoice.settings.voice = 'gb1'; });
  const swap = ttsCalls(before).filter(c => c.body.includes('Quick switch.'));
  check(swap.length === 1 && swap[0].url.endsWith('/text-to-speech/gb1'), '... even if the voice is changed just before it is sent');
  check(JSON.parse(sent[0].body).model_id === 'eleven_v4_turbo', 'it uses the Eleven v4 Turbo model');
  check(sent.every(c => !JSON.parse(c.body).text.includes('[')) && sent.some(c => /^[^\[]*This is my voice\./.test(JSON.parse(c.body).text)), 'with the Normal mood the line is sent exactly as it is, with no tag');
  check(!('speed' in JSON.parse(sent[0].body).voice_settings), 'and sends no speed (Eleven v4 has none)');
  check(await tv.evaluate(() => window.__said.length === 0), 'the laptop voice stays quiet while ElevenLabs works');

  // ▶ plays the next voice's free sample, not a paid one.
  before = calls.length;
  await tv.click('[data-act=voiceStep][data-val="1"]');
  await sleep(500);
  check(await tv.evaluate(() => ElevenVoice.settings.voice === 'us1'), '▶ moves to the next voice');
  check(calls.slice(before).some(c => c.url.endsWith('rachel.wav')) && !ttsCalls(before).length, '▶ plays the voice’s own sample, using none of the allowance');

  // Mood, and the speeds greyed out (ElevenLabs always speaks at its own pace).
  before = calls.length;
  await tv.selectOption('#elevenMoodPick', 'wild');
  await sleep(500);
  sent = ttsCalls(before);
  check(sent.length && JSON.parse(sent[0].body).text.startsWith('[shouting excitedly] Welcome to'), 'the [shouting excitedly] mood puts that tag before the line sent to ElevenLabs: ' + (sent[0] && JSON.parse(sent[0].body).text));
  check(sent.length && JSON.parse(sent[0].body).voice_settings.stability === 0.5, '... and the stability stays at 0.5');
  check(await tv.evaluate(() => [...document.querySelectorAll('#elevenMoodPick option')].map(o => o.textContent).join('|') === 'Normal (no tag)|calmly|excited|shouting excitedly'), 'the moods are named after their tags, without the brackets');
  check(await tv.evaluate(() => { const b = [...document.querySelectorAll('[data-act=rate]')]; return b.length === 4 && b.every(x => x.disabled && x.getAttribute('aria-pressed') === 'false'); }),
    'with ElevenLabs the four speeds are greyed out');
  check(await tv.evaluate(() => document.body.innerText.includes('ElevenLabs always speaks at its own normal speed')), '...with a note saying why');
  check(sent.length && !('speed' in JSON.parse(sent[0].body).voice_settings), 'no speed is sent with a mood either');
  // Back on the laptop voice, the speeds work again.
  await tv.click('[data-act=engine][data-val=browser]');
  await sleep(200);
  check(await tv.evaluate(() => { const b = [...document.querySelectorAll('[data-act=rate]')]; return b.length === 4 && b.every(x => !x.disabled) && !document.body.innerText.includes('ElevenLabs always speaks'); }),
    'with the laptop voice the speeds can be chosen again');
  await tv.click('[data-act=rate][data-val="1.3"]');
  check(await tv.evaluate(() => Speech.rate === 1.3), '...and Game show still sets the speed');
  await tv.click('[data-act=engine][data-val=eleven]');
  await sleep(300);

  // No "..." is sent (ElevenLabs reads it as an "err"), and phrases come one at a time with a pause.
  // The [shouting excitedly] mood chosen above is still on, so each line starts with its tag.
  let from = calls.length;
  await tv.evaluate(() => Speech.say('Triv Purs, the board game! Roll the dice... then choose where to go.'));
  await waitFor(() => Promise.resolve(ttsCalls(from).length >= 1));
  const one = ttsCalls(from).map(c => JSON.parse(c.body).text);
  check(one.length === 1 && !one[0].includes('...') && one[0] === '[shouting excitedly] Triv Purs, the board game! Roll the dice, then choose where to go.', `no "..." sent to ElevenLabs (${one[0]})`);
  from = calls.length;
  await tv.evaluate(() => Speech.say(['Word 1.', 'Gobbledygook.', 'What does it mean?'], { gap: 900 }));
  await waitFor(() => Promise.resolve(ttsCalls(from).length >= 3), 10000);
  const words = ttsCalls(from).map(c => JSON.parse(c.body).text);
  check(words.join('|') === '[shouting excitedly] Word 1.|[shouting excitedly] Gobbledygook.|[shouting excitedly] What does it mean?', `a list of phrases is read one phrase at a time (${words.join('|')})`);
  from = calls.length;
  await tv.evaluate(() => ElevenVoice.fetchAudio(' ').catch(() => {}));
  await sleep(300);
  check(ttsCalls(from).every(c => !JSON.parse(c.body).text.includes('[')), 'a blank line never sends the mood tag on its own');
  await tv.evaluate(() => Speech.stop());

  // Reload: remembered.
  await tv.reload();
  await tv.click('#hostHeader [data-act=settings]');
  check(await waitFor(() => tv.evaluate(() => ElevenVoice.ok && !!document.querySelector('#elevenVoicePick') && ElevenVoice.settings.mood === 'wild')), 'after a reload the key, voice and mood are remembered');
  check(await tv.evaluate(() => !AzureVoice.active()), 'Azure stays off while ElevenLabs is chosen');

  // Allowance runs out mid-game: the laptop voice takes over and says why.
  tts = 'quota';
  await tv.evaluate(() => Speech.say('Question one. What is the capital of France?'));
  check(await waitFor(() => tv.evaluate(() => window.__said.join(' ').includes('capital of France'))), 'if ElevenLabs fails, the laptop voice reads it instead');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('allowance has run out'))), 'the TV menu says the allowance has run out');
  check(await tv.evaluate(() => [...document.querySelectorAll('[data-act=rate]')].every(b => !b.disabled) && !document.body.innerText.includes('ElevenLabs always speaks')),
    'once another voice has taken over, its speeds can be chosen again');
  check(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), 'the TV menu still fits with that long message');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-eleven-quota.png` });
  // A request ElevenLabs rejects (e.g. a setting the model doesn't take) shows its own reason.
  check(await tv.evaluate(async () => {
    const one = await ElevenVoice.problem(new Response(JSON.stringify({ detail: [{ msg: 'stability must be 0, 0.5 or 1' }] }), { status: 422 }));
    const two = await ElevenVoice.problem(new Response(JSON.stringify({ detail: { status: 'invalid_model', message: 'Unknown model' } }), { status: 400 }));
    const three = await ElevenVoice.problem(new Response('oops', { status: 500 }));
    return one === 'ElevenLabs answered 422: stability must be 0, 0.5 or 1' && two === 'ElevenLabs answered 400: Unknown model' && three === 'ElevenLabs answered 500.';
  }), "a rejected request shows ElevenLabs' own reason");

  // Switching engines back and forth keeps each one's settings.
  await tv.click('[data-act=engine][data-val=browser]');
  await tv.click('[data-act=engine][data-val=eleven]');
  check(await tv.evaluate(() => !!document.querySelector('#elevenVoicePick')), 'switching away and back keeps the key');

  // Forget.
  await tv.click('[data-act=elevenForget]');
  await tv.click('#dialog .btn.primary');
  check(await tv.evaluate(() => !localStorage.getItem('bdg-eleven') && !!document.querySelector('#elevenForm')), '"Forget key" removes it from this laptop');
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
