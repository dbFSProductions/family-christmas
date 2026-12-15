// Checks family passes on the TV (js/family.js) against a pretend voice Worker: signing in,
// the family's name on the TV and phones, the settings behind ⚙️, and ElevenLabs →
// Azure → laptop when the allowance runs out or a voice stops working.
// Run: python3 -m http.server 8080 (in this folder), then node tests/family.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const WORKER = 'https://voice.test';
const SHOTS = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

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
    const fake = { speak(u) { window.__said.push(u.text); setTimeout(() => u.onend?.(), 30); }, cancel() {}, getVoices() { return []; }, onvoiceschanged: null };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  });

  // The real Worker (worker/index.js), run here in Node, with pretend Azure and ElevenLabs
  // behind it. Smith's pass: 60 characters of ElevenLabs a month (from the 26th), plenty of Azure a day.
  const { default: worker, Usage, period } = await import(require('url').pathToFileURL(require('path').join(__dirname, '../worker/index.js')));
  const objects = new Map();
  const USAGE = {
    idFromName: n => n,
    get(id) {
      if (!objects.has(id)) {
        const m = new Map();
        objects.set(id, new Usage({ storage: { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear() } }));
      }
      const o = objects.get(id);
      return { fetch: (url, init) => o.fetch(new Request(url, init)) };
    },
  };
  const env = { AZURE_KEY: 'AZ', ELEVEN_KEY: 'EL', AZURE_REGION: 'uksouth', ELEVEN_RESET_DAY: '26', USAGE,
    FAMILIES: JSON.stringify([{ name: 'Smith', pass: 'plum-lantern-crisp', eleven: 60, azure: 100000 }]) };
  let azureDown = false;
  const upstreamFetch = async url => {
    url = String(url);
    if (url.endsWith('/v1/voices')) return Response.json({ voices: [{ voice_id: 'gb1', name: 'George', labels: { accent: 'british' }, preview_url: '' }] });
    if (url.endsWith('/voices/list')) return Response.json([{ ShortName: 'en-GB-RyanNeural', Locale: 'en-GB', LocalName: 'Ryan', Gender: 'Male', StyleList: [] },
      { ShortName: 'en-GB-SoniaNeural', Locale: 'en-GB', LocalName: 'Sonia', Gender: 'Female', StyleList: [] },
      { ShortName: 'en-GB-Sonia:DragonHDLatestNeural', Locale: 'en-GB', LocalName: 'Sonia Dragon HD Latest', Gender: 'Female', StyleList: [] }]);
    if (url.endsWith('/cognitiveservices/v1') && azureDown) return new Response('boom', { status: 500 });
    return new Response(wav(), { headers: { 'Content-Type': 'audio/wav' } });
  };
  globalThis.fetch = upstreamFetch; // the Worker's calls to Azure and ElevenLabs (nothing else here uses fetch)
  const calls = [];
  await ctx.route(`${WORKER}/**`, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'OPTIONS') calls.push({ path, body: req.postData() || '' });
    const r = await worker.fetch(new Request(req.url(), { method: req.method(), headers: req.headers(), body: ['GET', 'OPTIONS'].includes(req.method()) ? undefined : req.postDataBuffer() }), env);
    return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
  });
  const said = (from, kind) => calls.slice(from).filter(c => c.path.startsWith(kind === 'eleven' ? '/eleven/speak/' : '/azure/speak'));
  const noticeText = () => tv.evaluate(() => document.getElementById('notice')?.classList.contains('show') ? document.getElementById('notice').textContent : '');

  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  tv.on('dialog', d => d.accept());

  // Without a Worker address (?worker= with nothing after it), nothing changes.
  await tv.goto(`${BASE}?host&local&code=FAMS&worker=`);
  check(await tv.evaluate(() => !document.querySelector('.speechbox') && !!document.querySelector('#hostHeader [data-act=settings]')), 'the voice settings aren\'t on the games menu: they\'re behind ⚙️ Settings');
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => !document.querySelector('#familyForm') && !!document.querySelector('.speechbox')), 'no Worker address: ⚙️ Settings has the voice settings but no family pass box');
  await tv.click('.lobby-right [data-act=settings]');
  check(await tv.evaluate(() => !document.querySelector('.speechbox')), '✓ Done closes them');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), 'no Worker: no "Got a family pass?" button');
  check(await tv.evaluate(() => document.title === 'Christmas Family Games — TV' && theFamilyTitle() === 'the Christmas Family Games'), 'with no pass it\'s the Christmas Family Games');

  await tv.goto(`${BASE}?host&local&code=FAMS&worker=${WORKER}`);
  check(await tv.evaluate(() => document.querySelector('#hostHeader [data-act=passSignIn]')?.textContent.includes('Got a family pass?')), 'with a Worker and no pass: the TV asks "Got a family pass? Sign in"');
  await tv.click('#hostHeader [data-act=passSignIn]');
  check(await tv.evaluate(() => !!document.querySelector('#familyForm') && !!document.querySelector('.speechbox:not(.familybox)')), 'it opens ⚙️ Settings: the family pass box shows above the voice settings');
  check(await tv.evaluate(() => document.activeElement?.id === 'famPass'), '... with the cursor in the pass box');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), '... and the button steps aside while Settings is open');

  await tv.fill('#famPass', 'wrong-pass');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('wasn’t accepted'))), 'a wrong pass says so');
  check(await tv.evaluate(() => !Family.on() && document.title.startsWith('Christmas Family Games')), 'and changes nothing');

  let mark = calls.length;
  await tv.fill('#famPass', 'plum-lantern-crisp');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => Family.on())), 'the right pass signs in');
  check(await tv.evaluate(() => document.title === 'Smith Family Games — TV' && document.querySelector('.brand').textContent.includes('Smith Family Games') && theFamilyTitle() === 'the Smith Family Games'), 'the TV becomes the Smith Family Games');
  check(await tv.evaluate(() => !document.querySelector('.speechbox') && !!document.querySelector('[data-act=settings]')), 'the settings are tucked away behind ⚙️');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), 'signed in: no "Got a family pass?" button');
  check(await tv.evaluate(() => Speech.engine === 'azure'), 'the TV uses Azure first');
  check(await waitFor(async () => said(mark, 'azure').some(c => c.body.includes('Welcome to the Smith Family Games'))), 'it welcomes the Smith family in the Azure voice');
  check(said(mark, 'azure').some(c => c.body.includes('en-GB-Sonia:DragonHDLatestNeural')) && await tv.evaluate(() => AzureVoice.settings.voice === 'en-GB-Sonia:DragonHDLatestNeural'), '... with Sonia\'s HD voice');
  check(await tv.evaluate(() => AzureVoice.voices.length === 1 && AzureVoice.voices.every(v => AzureVoice.isHD(v.name))), 'on a family pass, Azure lists only the HD voices');
  check(!calls.some(c => c.path === '/eleven/speak/' || c.path === '/eleven/speak'), 'the welcome waits for the voice list (no request without a voice)');
  check(await tv.evaluate(() => !document.getElementById('notice')?.classList.contains('show')), 'signing in shows no "stopped working" message');
  check(await tv.evaluate(() => Host.joinUrl().includes('fam=Smith')), 'the QR code tells phones whose games these are');
  check(await tv.evaluate(() => !JSON.stringify(localStorage).includes('xi-api-key')), 'no keys on this laptop, only the pass');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-lobby.png` });

  // A phone that joins by typing the code (no ?fam) still finds out.
  const phone = await ctx.newPage();
  phone.on('pageerror', e => { console.log('PAGE ERROR (phone)', e.message); failures++; });
  await phone.goto(`${BASE}?join=FAMS&local`);
  await phone.evaluate(() => localStorage.removeItem('bdg-family-name'));
  await phone.goto(`${BASE}?join=FAMS&local`);
  check(await phone.evaluate(() => document.title === 'Christmas Family Games'), 'a phone that hasn\'t joined yet doesn\'t know');
  await phone.fill('#nameIn', 'Gran');
  await phone.click('.pbig[type=submit]');
  check(await waitFor(() => phone.evaluate(() => document.title === 'Smith Family Games')), 'once joined, the phone says Smith Family Games');
  const phone2 = await ctx.newPage();
  await phone2.goto(`${BASE}?join=FAMS&local&fam=Smith`);
  check(await phone2.evaluate(() => document.querySelector('.entry-head')?.textContent.includes('Smith Family Games')), 'a phone opening the QR link sees the name on the join form');
  await phone2.close();

  // The family switches to ElevenLabs, and its allowance runs out partway through the day.
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  await tv.evaluate(() => { Speech.setEngine('eleven'); ElevenVoice.ensure(); ElevenVoice.setMood('wild'); });
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Which famous river flows through London and past the Houses of Parliament?'));
  check(await waitFor(async () => said(mark, 'azure').some(c => c.body.includes('Which famous river'))), 'over the ElevenLabs limit: the same question is read by Azure straight away');
  check(said(mark, 'eleven').some(c => c.body.includes('[shouting excitedly] Which famous river')) && !said(mark, 'azure').some(c => c.body.includes('[')),
    '... the ElevenLabs mood tag went only to ElevenLabs, never to Azure');
  check(said(mark, 'eleven').length === 1, '... after one try of ElevenLabs');
  check((await noticeText()).includes('ElevenLabs voices used up') && (await noticeText()).includes('Azure'), 'the TV shows that Azure has taken over: ' + await noticeText());
  await tv.evaluate(() => { window.__notices = 0; const n = Host.notice.bind(Host); Host.notice = t => { window.__notices++; n(t); }; });
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Next question.'));
  check(await waitFor(async () => said(mark, 'azure').length === 1), 'the next line goes straight to Azure');
  check(said(mark, 'eleven').length === 0 && await tv.evaluate(() => window.__notices === 0), '... without trying ElevenLabs again or another notice');

  await tv.click('#hostHeader [data-act=settings]');
  const back = new Date(period('eleven', env).resets + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  check(await tv.evaluate(b => document.body.innerText.includes('You’ve reached this month’s limit of ElevenLabs voices') && document.body.innerText.includes(`It starts again on ${b}.`), back),
    `settings say this month's ElevenLabs limit has been reached, and that it starts again on ${back}`);
  check(await tv.evaluate(() => /Azure: [\d,]+ of 100,000 characters\./.test(document.body.innerText)), '... while Azure still shows its count');
  check(await tv.evaluate(() => document.body.innerText.includes('Azure:') && !!document.querySelector('.speechbox:not(.familybox)')), 'settings show Azure\'s usage and the voice settings');
  check(await tv.evaluate(() => !document.querySelector('[data-act=elevenForget]') && !document.querySelector('[data-act=azureEdit]')), 'no "Change key" with a pass (there\'s no key)');
  check(await tv.evaluate(() => {
    const panel = document.querySelector('.voice-panel');
    const usage = panel.querySelectorAll('.fam-line');
    return usage.length === 2 && panel.lastElementChild === usage[1] &&
      usage[0].matches('.fam-line.warn') && panel.innerText.split('limit of ElevenLabs voices').length === 2 &&
      usage[0].innerText.includes('this month’s limit of ElevenLabs voices') &&
      usage[1].innerText.includes('Azure:') && !document.querySelector('.familybox .fam-line');
  }), 'the ElevenLabs warning and Azure usage appear once at the bottom of TV voice');
  check(await tv.evaluate(() => {
    const panel = document.querySelector('.lobby-right');
    return panel.scrollHeight <= panel.clientHeight + 1 && panel.scrollWidth <= panel.clientWidth + 1;
  }), 'the usage warning, mood and voice controls fit together without scrolling');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-settings.png` });
  await tv.click('.lobby-right [data-act=settings]');
  check(await tv.evaluate(() => !document.querySelector('.speechbox')), '✓ Done tucks them away again');

  // A reload remembers it all.
  await tv.reload();
  await waitFor(() => tv.evaluate(() => Family.usage.azure.used > 0));
  check(await tv.evaluate(() => Family.on() && !document.querySelector('.speechbox') && document.title.startsWith('Smith')), 'after a reload: still the Smiths, settings still tucked away');
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => document.body.innerText.includes('You’ve reached this month’s limit of ElevenLabs voices')), 'and settings still say the ElevenLabs limit is reached');
  await tv.click('.lobby-right [data-act=settings]');

  // Azure stops working too: the laptop's voice.
  azureDown = true;
  await tv.evaluate(() => { for (const c of Speech.clouds()) c.clearCache(); window.__said = []; });
  await tv.evaluate(() => Speech.say('Name the reindeer with the red nose.'));
  check(await waitFor(() => tv.evaluate(() => window.__said.some(t => t.includes('reindeer')))), 'Azure down as well: the laptop\'s voice reads it');
  check((await noticeText()).includes('Azure stopped working') && (await noticeText()).includes('laptop'), 'and the TV says so: ' + await noticeText());
  azureDown = false;

  // A new month: the allowance is back.
  objects.clear();
  await tv.evaluate(() => { Family.reached.eleven = '2000-01-01'; Family.save(); for (const c of Speech.clouds()) c.failedAt = 0; });
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Good morning!'));
  check(await waitFor(async () => said(mark, 'eleven').length === 1), 'once the month starts again, ElevenLabs reads again');
  // Used up until the 26th, then you raise the family's limit: on the next check the
  // TV tries ElevenLabs again straight away, rather than waiting for the 26th.
  await tv.evaluate(async () => { Family.reached.eleven = '2999-01-01'; Family.save(); await Family.refresh(); });
  check(await tv.evaluate(() => Family.limitReached('eleven')), 'still marked as used up while the limit is the same');
  env.FAMILIES = JSON.stringify([{ name: 'Smith', pass: 'plum-lantern-crisp', eleven: 500, azure: 100000 }]);
  await tv.evaluate(() => Family.refresh());
  check(await tv.evaluate(() => !Family.limitReached('eleven') && Family.usage.eleven.limit === 500), 'the limit raised to 500: no longer marked as used up');
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Still here.'));
  check(await waitFor(async () => said(mark, 'eleven').length === 1), '... and ElevenLabs reads again');

  // With no family-specific limits, show the Worker's defaults and the actual renewal date.
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  env.FAMILIES = JSON.stringify([{ name: 'Smith', pass: 'plum-lantern-crisp' }]);
  await tv.evaluate(() => Family.refresh());
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(date => {
    const lines = document.querySelectorAll('.voice-panel .fam-line');
    return lines.length === 2 &&
      lines[0].innerText.includes('of 2,000 characters.') && !/used|starts again/.test(lines[0].innerText) &&
      lines[1].innerText.includes('of 100,000 characters.') && !/used|today/.test(lines[1].innerText);
  }, back), 'TV voice shows the default ElevenLabs and Azure allowances as plain numbers (no "used this month" or "today")');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-allowances.png` });
  for (const [service, title] of [['eleven', 'ElevenLabs'], ['azure', 'Azure']]) {
    if (service === 'azure') await tv.click('[data-act=engine][data-val=azure]');
    const before = await tv.evaluate(k => Family.usage[k].used, service);
    await tv.click('[data-act=testVoice]');
    check(await waitFor(() => tv.evaluate(({ service, title, before }) => {
      const { used, limit } = Family.usage[service];
      const lines = document.querySelectorAll('.voice-panel .fam-line');
      const count = `${title}: ${used.toLocaleString('en-GB')} of ${limit.toLocaleString('en-GB')}`;
      return used > before && lines.length === 2 && [...lines].some(line => line.innerText.includes(count));
    }, { service, title, before })), `Test voice updates the ${title} count without reopening Settings`);
  }
  await tv.click('.lobby-right [data-act=settings]');

  // Signing out, while the start-up check of the pass is still waiting for its answer.
  await tv.evaluate(() => {
    const real = Family.check.bind(Family);
    Family.check = pass => new Promise(res => { window.__answer = () => res(real(pass)); });
    window.__refreshed = Family.refresh();
  });
  await tv.click('#hostHeader [data-act=settings]');
  await tv.click('[data-act=familyOut]');
  await tv.click('[data-dlg="1"]');
  check(await waitFor(() => tv.evaluate(() => !Family.on() && document.title === 'Christmas Family Games — TV' && !!document.querySelector('#familyForm'))), 'signing out goes back to Christmas Family Games');
  check(await tv.evaluate(() => Speech.engine === 'browser' && !localStorage.getItem('bdg-family')), '... with the laptop\'s voice, and the pass forgotten');
  await tv.evaluate(async () => { window.__answer(); await window.__refreshed; await new Promise(r => setTimeout(r, 100)); });
  check(await tv.evaluate(() => !Family.name && !localStorage.getItem('bdg-family-name') && document.title === 'Christmas Family Games — TV'),
    'the old pass\'s answer, arriving after signing out, doesn\'t bring the Smiths\' name back');

  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
