// Checks the family name and Voice Vouchers on the TV (js/family.js) against the real voice
// Worker: the name box, using a voucher, the name on the TV and phones, the settings behind
// ⚙️, ElevenLabs → Azure → laptop when a voucher runs out or a voice stops working, topping
// a voucher up, your own (owner) code, and a family pass from before vouchers.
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
  // behind it. The voucher "fake1234": 60 characters of ElevenLabs, plenty of Azure, never refilled.
  // (Made-up codes: real ones are never in the repo.)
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
    FAMILIES: JSON.stringify([{ name: 'Jones', pass: 'plum-lantern-crisp', eleven: 60, azure: 100000 }]) };
  const vouchers = eleven => JSON.stringify([{ code: 'fake1234', eleven, azure: 100000 },
    { code: 'fake-owner-code-0001', owner: true, eleven: 1, azure: 1 }]);
  env.VOUCHERS = vouchers(60);
  let azureDown = false, planUsed = 1000;
  const upstreamFetch = async url => {
    url = String(url);
    if (url.endsWith('/v1/user/subscription')) return Response.json({ character_count: planUsed, character_limit: 100000, next_character_count_reset_unix: Date.UTC(2027, 0, 5) / 1000 });
    if (url.endsWith('/v1/voices')) return Response.json({ voices: [{ voice_id: 'gb1', name: 'George', labels: { accent: 'british' }, preview_url: '' },
      { voice_id: 'ar1', name: 'Calm Archer', labels: { accent: 'british' }, preview_url: '' }] });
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
  check(await tv.evaluate(() => document.querySelector('#hostHeader [data-act=settings]')?.textContent.includes('Done') &&
    document.querySelectorAll('[data-act=settings]').length === 1), 'with Settings open, the header\'s Settings button becomes ✓ Done (and Settings has no second one)');
  check(await tv.evaluate(() => !document.querySelector('#familyForm') && !!document.querySelector('#nameForm') && !!document.querySelector('.speechbox:not(.familybox)')),
    'no Worker address: ⚙️ Settings has the family name box and the voice settings, but no voucher box');
  check(await tv.evaluate(() => document.title === 'Three Kings Family Games — TV' && theFamilyTitle() === 'the Three Kings Family Games' && !Host.joinUrl().includes('fam=')),
    'with no name typed it\'s the Three Kings Family Games');
  // Typing the family name: "Smith family" makes the Smith Family Games, no voucher needed.
  await tv.fill('#famName', '  Smith   family ');
  await tv.click('#nameForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.title === 'Smith Family Games — TV' && document.querySelector('.brand').textContent.includes('Smith Family Games'))),
    'typing "Smith family" in the name box makes the Smith Family Games');
  check(await tv.evaluate(() => document.querySelector('#famName').value === 'Smith' && Host.joinUrl().includes('fam=Smith')), '... and the QR code tells phones, without a voucher');
  await tv.fill('#famName', '');
  await tv.click('#nameForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.title === 'Three Kings Family Games — TV' && !localStorage.getItem('bdg-family-name'))), 'an empty name goes back to the Three Kings Family Games');
  await tv.fill('#famName', 'Brown');
  await tv.click('#hostHeader [data-act=settings]');
  check(await waitFor(() => tv.evaluate(() => document.title === 'Brown Family Games — TV')), 'a name typed but not saved is kept when ✓ Done is pressed');
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => document.querySelector('#famName').value === 'Brown'), '... and the box shows it on reopening');
  await tv.evaluate(() => Host.saveName(''));
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => !document.querySelector('.speechbox')), '✓ Done closes them');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), 'no Worker: no "Got a Voice Voucher?" button');

  await tv.goto(`${BASE}?host&local&code=FAMS&worker=${WORKER}`);
  check(await tv.evaluate(() => document.querySelector('#hostHeader [data-act=passSignIn]')?.textContent.includes('Got a Voice Voucher?')), 'with a Worker and no voucher: the TV asks "Got a Voice Voucher?"');
  await tv.click('#hostHeader [data-act=passSignIn]');
  check(await tv.evaluate(() => !!document.querySelector('#nameForm') && !!document.querySelector('#familyForm') && !!document.querySelector('.speechbox:not(.familybox)')),
    'it opens ⚙️ Settings: the family name and voucher boxes show above the voice settings');
  check(await tv.evaluate(() => document.activeElement?.id === 'famPass'), '... with the cursor in the voucher box');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), '... and the button steps aside while Settings is open');

  await tv.click('[data-act=keysHelp]');
  check(await tv.evaluate(() => { const m = document.querySelector('#dialog .dialog-guide .dialog-msg')?.innerText || '';
    return m.includes('elevenlabs.io') && m.includes('portal.azure.com') && m.includes('remove the voucher'); }), '"How to get your own keys" shows the ElevenLabs and Azure steps');
  await tv.click('#dialog [data-dlg="0"]');

  await tv.fill('#famName', 'Smith');
  await tv.click('#nameForm [type=submit]');
  await tv.fill('#famPass', 'wrong-voucher');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => document.body.innerText.includes('wasn’t accepted'))), 'a wrong voucher says so');
  check(await tv.evaluate(() => !Family.on() && document.title === 'Smith Family Games — TV'), 'and changes nothing');

  let mark = calls.length;
  await tv.fill('#famPass', 'FAKE 1234');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => Family.on() && Family.kind === 'voucher')), 'the right voucher works (capitals and spaces don\'t matter)');
  check(await tv.evaluate(() => store.get('bdg-voucher-asked', false) === true), 'a voucher that works counts as asked: the start screen won\'t ask again');
  check(await tv.evaluate(() => document.title === 'Smith Family Games — TV' && document.querySelector('.brand').textContent.includes('Smith Family Games') && theFamilyTitle() === 'the Smith Family Games'), 'the TV is still the Smith Family Games');
  check(await tv.evaluate(() => !document.querySelector('.speechbox') && !!document.querySelector('[data-act=settings]')), 'the settings are tucked away behind ⚙️');
  check(await tv.evaluate(() => !document.querySelector('[data-act=passSignIn]')), 'with a voucher: no "Got a Voice Voucher?" button');
  check(await tv.evaluate(() => Speech.engine === 'eleven'), 'with ElevenLabs characters left on the voucher, the TV uses ElevenLabs first');
  check(await waitFor(async () => said(mark, 'eleven').some(c => c.path === '/eleven/speak/ar1' && JSON.parse(c.body).text.startsWith('[calmly] Welcome to the Smith Family Games'))),
    'it welcomes the Smith family in the Archer voice, calmly');
  check(await tv.evaluate(() => ElevenVoice.settings.voice === 'ar1' && ElevenVoice.settings.mood === 'calm'), '... and keeps Archer and "calmly" as the TV\'s ElevenLabs voice');
  check(await tv.evaluate(() => AzureVoice.settings.voice === 'en-GB-Sonia:DragonHDLatestNeural'), 'Azure, the stand-in, is ready with Sonia\'s HD voice');
  check(await tv.evaluate(() => AzureVoice.voices.length === 1 && AzureVoice.voices.every(v => AzureVoice.isHD(v.name))), 'on a voucher, Azure lists only the HD voices');
  check(!calls.some(c => c.path === '/eleven/speak/' || c.path === '/eleven/speak'), 'the welcome waits for the voice list (no request without a voice)');
  check(await tv.evaluate(() => !document.getElementById('notice')?.classList.contains('show')), 'signing in shows no "stopped working" message');
  check(await tv.evaluate(() => Host.joinUrl().includes('fam=Smith')), 'the QR code tells phones whose games these are');
  check(await tv.evaluate(() => !JSON.stringify(localStorage).includes('xi-api-key')), 'no keys on this laptop, only the voucher');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-lobby.png` });

  // A phone that joins by typing the code (no ?fam) still finds out.
  const phone = await ctx.newPage();
  phone.on('pageerror', e => { console.log('PAGE ERROR (phone)', e.message); failures++; });
  // The test's TV and phones share one browser's storage; a real phone has its own. Give
  // this phone its own family name, so it can't read the TV's.
  await phone.addInitScript(() => {
    const own = k => (k === 'bdg-family-name' ? 'phone:' + k : k);
    for (const f of ['getItem', 'setItem', 'removeItem']) {
      const real = Storage.prototype[f];
      Storage.prototype[f] = function (k, ...rest) { return real.call(this, own(k), ...rest); };
    }
  });
  await phone.goto(`${BASE}?join=FAMS&local`);
  await phone.evaluate(() => localStorage.removeItem('bdg-family-name'));
  await phone.goto(`${BASE}?join=FAMS&local`);
  check(await phone.evaluate(() => document.title === 'Three Kings Family Games'), 'a phone that hasn\'t joined yet doesn\'t know');
  await phone.fill('#nameIn', 'Gran');
  await phone.click('.pbig[type=submit]');
  check(await waitFor(() => phone.evaluate(() => document.title === 'Smith Family Games')), 'once joined, the phone says Smith Family Games');
  const phone2 = await ctx.newPage();
  await phone2.goto(`${BASE}?join=FAMS&local&fam=Smith`);
  check(await phone2.evaluate(() => document.querySelector('.entry-head')?.textContent.includes('Smith Family Games')), 'a phone opening the QR link sees the name on the join form');
  await phone2.close();

  // The family switches to ElevenLabs, and the voucher's ElevenLabs characters run out.
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  await tv.evaluate(() => { Speech.setEngine('eleven'); ElevenVoice.ensure(); ElevenVoice.setMood('wild'); });
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Which famous river flows through London and past the Houses of Parliament?'));
  check(await waitFor(async () => said(mark, 'azure').some(c => c.body.includes('Which famous river'))), 'over the ElevenLabs limit: the same question is read by Azure straight away');
  check(said(mark, 'eleven').some(c => c.body.includes('[shouting excitedly] Which famous river')) && !said(mark, 'azure').some(c => c.body.includes('[')),
    '... the ElevenLabs mood tag went only to ElevenLabs, never to Azure');
  check(said(mark, 'eleven').length === 1, '... after one try of ElevenLabs');
  check((await noticeText()).includes('all of this voucher’s ElevenLabs characters used') && (await noticeText()).includes('Azure') && !(await noticeText()).includes('until'),
    'the TV shows that Azure has taken over (for good, not "until"): ' + await noticeText());
  await tv.evaluate(() => { window.__notices = 0; const n = Host.notice.bind(Host); Host.notice = t => { window.__notices++; n(t); }; });
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Next question.'));
  check(await waitFor(async () => said(mark, 'azure').length === 1), 'the next line goes straight to Azure');
  check(said(mark, 'eleven').length === 0 && await tv.evaluate(() => window.__notices === 0), '... without trying ElevenLabs again or another notice');

  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => document.body.innerText.includes('This voucher’s ElevenLabs characters are used up, so the Azure voice is reading instead.') && !document.body.innerText.includes('starts again')),
    'settings say the voucher\'s ElevenLabs characters are used up (and not that they start again)');
  // Signing in again with no ElevenLabs characters left: Azure is the main voice.
  check(await tv.evaluate(async () => { const was = Speech.engine, open = Host.settingsOpen; await Host.signedIn(); const ok = !Family.hasLeft('eleven') && Speech.engine === 'azure'; for (let i = 0; i < 100 && Speech.busy(); i++) await new Promise(r => setTimeout(r, 100)); Speech.setEngine(was); Host.settingsOpen = open; Host.update(); return ok; }),
    'a voucher with no ElevenLabs characters left starts on Azure instead');
  check(await tv.evaluate(() => document.querySelector('.familybox')?.innerText.includes('A voucher is in use.') && !!document.querySelector('.familybox [data-act=familyOut]')),
    'the voucher box says a voucher is in use, with a Remove button');
  check(await tv.evaluate(() => /Azure: [\d,]+ of 100,000 characters\./.test(document.body.innerText)), '... while Azure still shows its count');
  check(await tv.evaluate(() => document.body.innerText.includes('Azure:') && !!document.querySelector('.speechbox:not(.familybox)')), 'settings show Azure\'s usage and the voice settings');
  check(await tv.evaluate(() => !document.querySelector('[data-act=elevenForget]') && !document.querySelector('[data-act=azureEdit]')), 'no "Change key" with a voucher (there\'s no key)');
  check(await tv.evaluate(() => {
    const panel = document.querySelector('.voice-panel');
    const usage = panel.querySelectorAll('.fam-line');
    return usage.length === 2 && panel.lastElementChild === usage[1] &&
      usage[0].matches('.fam-line.warn') && panel.innerText.split('ElevenLabs characters are used up').length === 2 &&
      usage[1].innerText.includes('Azure:') && !document.querySelector('.familybox .fam-line');
  }), 'the ElevenLabs warning and Azure usage appear once at the bottom of TV voice');
  check(await tv.evaluate(() => {
    const panel = document.querySelector('.lobby-right');
    return panel.scrollHeight <= panel.clientHeight + 1 && panel.scrollWidth <= panel.clientWidth + 1;
  }), 'the usage warning, mood and voice controls fit together without scrolling');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-settings.png` });
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => !document.querySelector('.speechbox')), '✓ Done tucks them away again');

  // A reload remembers it all.
  await tv.reload();
  await waitFor(() => tv.evaluate(() => Family.usage.azure.used > 0));
  check(await tv.evaluate(() => Family.on() && !document.querySelector('.speechbox') && document.title.startsWith('Smith')), 'after a reload: still the Smiths, settings still tucked away');
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => document.body.innerText.includes('ElevenLabs characters are used up')), 'and settings still say the voucher\'s ElevenLabs characters are used up');
  await tv.click('#hostHeader [data-act=settings]');

  // Azure stops working too: the laptop's voice.
  azureDown = true;
  await tv.evaluate(() => { for (const c of Speech.clouds()) c.clearCache(); window.__said = []; });
  await tv.evaluate(() => SavedClips.clear());
  await tv.evaluate(() => Speech.say('Name the reindeer with the red nose.'));
  check(await waitFor(() => tv.evaluate(() => window.__said.some(t => t.includes('reindeer')))), 'Azure down as well: the laptop\'s voice reads it');
  check((await noticeText()).includes('Azure stopped working') && (await noticeText()).includes('laptop'), 'and the TV says so: ' + await noticeText());
  azureDown = false;

  // A voucher never refills by itself: a month later it's still used up.
  await tv.evaluate(async () => { for (const c of Speech.clouds()) c.failedAt = 0; await Family.refresh(); });
  check(await tv.evaluate(() => Family.limitReached('eleven') && Family.reached.eleven === '9999-12-31' && Family.total('eleven')), 'still marked as used up while the voucher is the same');
  // Topped up (a bigger number in VOUCHERS): on the next check the TV tries ElevenLabs again.
  env.VOUCHERS = vouchers(500);
  await tv.evaluate(() => Family.refresh());
  check(await tv.evaluate(() => !Family.limitReached('eleven') && Family.usage.eleven.limit === 500), 'the voucher topped up to 500: no longer marked as used up');
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Still here.'));
  check(await waitFor(async () => said(mark, 'eleven').length === 1), '... and ElevenLabs reads again');

  // The voucher's numbers, plain.
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => {
    const lines = document.querySelectorAll('.voice-panel .fam-line');
    return lines.length === 2 &&
      /ElevenLabs: [\d,]+ of 500 characters\.$/.test(lines[0].innerText.trim()) && !/used|starts again/.test(lines[0].innerText) &&
      lines[1].innerText.includes('of 100,000 characters.') && !/used|today/.test(lines[1].innerText);
  }), 'TV voice shows the voucher\'s ElevenLabs and Azure characters as plain numbers');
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
  await tv.click('#hostHeader [data-act=settings]');

  // Your own code: no allowance of its own; ElevenLabs shows what's left on your plan.
  await tv.click('#hostHeader [data-act=settings]');
  await tv.click('[data-act=familyOut]');
  await tv.click('[data-dlg="1"]');
  await waitFor(() => tv.evaluate(() => !Family.on() && !!document.querySelector('#familyForm')));
  await tv.fill('#famPass', 'fake-owner-code-0001');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => Family.on() && Family.isOwner())), 'your own code works');
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => {
    const lines = [...document.querySelectorAll('.voice-panel .fam-line')].map(l => l.innerText.trim());
    return lines.length === 2 && lines[0] === '🎙️ ElevenLabs: 99,000 left of 100,000 on your plan (starts again on 5 January).' &&
      lines[1].includes('Azure: no limit on your own code') && lines[1].includes('Azure portal');
  }), 'your own code shows what\'s left on your ElevenLabs plan, and points to the Azure portal');
  check(await tv.evaluate(() => document.querySelector('.familybox').innerText.includes('Your own code is in use.')), '... and the voucher box says it\'s your own code');
  // Used on another TV meanwhile: reopening Settings shows the new figure.
  planUsed = 5000;
  await tv.click('#hostHeader [data-act=settings]');
  await tv.click('#hostHeader [data-act=settings]');
  check(await waitFor(() => tv.evaluate(() => document.querySelector('.voice-panel .fam-line')?.innerText.includes('95,000 left of 100,000'))), 'reopening Settings brings the plan\'s figure up to date');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/family-owner.png` });
  await tv.click('[data-act=familyOut]');
  await tv.click('[data-dlg="1"]');
  await waitFor(() => tv.evaluate(() => !Family.on()));

  // A family pass from before vouchers still works, refilling monthly. With no name typed,
  // its name is used.
  await tv.evaluate(() => localStorage.removeItem('bdg-family-name'));
  await tv.fill('#famPass', 'plum-lantern-crisp');
  await tv.click('#familyForm [type=submit]');
  check(await waitFor(() => tv.evaluate(() => Family.on() && Family.kind === 'family' && document.title === 'Jones Family Games — TV')), 'an old family pass still works, and fills in its family name');
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  await tv.evaluate(() => { Speech.setEngine('eleven'); ElevenVoice.ensure(); for (const c of Speech.clouds()) c.failedAt = 0; });
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Which famous river flows through London and past the Houses of Parliament?'));
  check(await waitFor(async () => said(mark, 'azure').some(c => c.body.includes('Which famous river'))), 'over the pass\'s monthly ElevenLabs limit: Azure reads instead');
  check((await noticeText()).includes('ElevenLabs voices used up') && (await noticeText()).includes('until'), '... and the notice says until when: ' + await noticeText());
  await tv.click('#hostHeader [data-act=settings]');
  const back = new Date(period('eleven', env).resets + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  check(await tv.evaluate(b => document.body.innerText.includes('You’ve reached this month’s limit of ElevenLabs voices') && document.body.innerText.includes(`It starts again on ${b}.`) &&
    document.querySelector('.familybox').innerText.includes('Your family pass is in use.'), back),
    `settings say this month's ElevenLabs limit has been reached, and that it starts again on ${back}`);
  // A new month: the allowance is back.
  objects.clear();
  await tv.evaluate(() => { Family.reached.eleven = '2000-01-01'; Family.save(); for (const c of Speech.clouds()) c.failedAt = 0; });
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  mark = calls.length;
  await tv.evaluate(() => Speech.say('Good morning!'));
  check(await waitFor(async () => said(mark, 'eleven').length === 1), 'once the month starts again, ElevenLabs reads again');
  // With no limits of its own, the Worker's defaults.
  await waitFor(() => tv.evaluate(() => !Speech.busy()));
  env.FAMILIES = JSON.stringify([{ name: 'Jones', pass: 'plum-lantern-crisp' }]);
  await tv.evaluate(() => Family.refresh());
  check(await waitFor(() => tv.evaluate(() => {
    const lines = document.querySelectorAll('.voice-panel .fam-line');
    return lines.length === 2 && lines[0].innerText.includes('of 2,000 characters.') && !/used|starts again/.test(lines[0].innerText) && lines[1].innerText.includes('of 100,000 characters.') && !/used|today/.test(lines[1].innerText);
  })), 'an old pass with no limits of its own shows the Worker\'s default allowances');
  await tv.click('#hostHeader [data-act=settings]');

  // Removing the voucher, while the start-up check of it is still waiting for its answer.
  await tv.evaluate(() => {
    const real = Family.check.bind(Family);
    // (Opening Settings checks again too: hold every answer back.)
    const held = [];
    Family.check = pass => new Promise(res => held.push(() => res(real(pass))));
    window.__answer = () => held.forEach(f => f());
    window.__refreshed = Family.refresh();
  });
  await tv.click('#hostHeader [data-act=settings]');
  await tv.click('[data-act=familyOut]');
  await tv.click('[data-dlg="1"]');
  check(await waitFor(() => tv.evaluate(() => !Family.on() && !!document.querySelector('#familyForm'))), 'Remove takes the voucher off');
  check(await tv.evaluate(() => Speech.engine === 'browser' && !localStorage.getItem('bdg-family') && document.title === 'Jones Family Games — TV'),
    '... with the laptop\'s voice, the voucher forgotten, and the family name kept');
  await tv.evaluate(async () => { window.__answer(); await window.__refreshed; await new Promise(r => setTimeout(r, 100)); });
  check(await tv.evaluate(() => !Family.on() && !Family.name && !localStorage.getItem('bdg-family')),
    'the old answer, arriving after removing it, doesn\'t bring the voucher back');

  // Beta test: a first-time TV is asked about a Voice Voucher before anything else, on the
  // start screen once "This is the TV screen" is chosen. (Tests that open ?host directly
  // never see it, like a TV that has been set up before.)
  await tv.close();
  const lp = await ctx.newPage();
  lp.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await lp.route(/elevenlabs\.io|speech\.microsoft\.com/, r => r.abort()); // the pretend own keys below go nowhere
  // Nothing here may reach a real server (e.g. the live voice Worker, with a pretend voucher).
  const outside = new Set();
  lp.on('request', r => { const h = new URL(r.url()).hostname; if (!['localhost', '127.0.0.1', 'voice.test'].includes(h) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.add(h); });
  const LANDING = `${BASE}?local&worker=${encodeURIComponent(WORKER)}`;
  const fresh = async (saved = {}) => {
    await lp.goto(LANDING);
    await lp.evaluate(saved => {
      ['bdg-voucher-asked', 'bdg-family', 'bdg-azure', 'bdg-eleven'].forEach(k => localStorage.removeItem(k));
      for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, JSON.stringify(v));
    }, saved);
    await lp.goto(LANDING);
    await lp.click('#goHost');
  };
  await fresh();
  check(await waitFor(() => lp.evaluate(() => !!document.querySelector('#voucherYes') && !!document.querySelector('#voucherNo') && document.body.textContent.includes('Got a Voice Voucher?'))),
    'first time: "This is the TV screen" asks about a Voice Voucher first');
  check(await lp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.getElementById('voucherNo').getBoundingClientRect().bottom <= innerHeight),
    '... and it fits the laptop screen');
  if (SHOTS) await lp.screenshot({ path: `${SHOTS}/voucher-ask.png` });
  await lp.click('#voucherYes');
  check(await waitFor(() => lp.evaluate(() => typeof Host !== 'undefined' && Host.settingsOpen && document.activeElement?.id === 'famPass')),
    '"Yes, I have one": the TV opens with the cursor in the voucher box');
  check(await lp.evaluate(() => !/voucher/.test(location.search) && /[?]host&local&worker=/.test(location.search)), '... and a restart won\'t open it again (the address is tidied)');
  // Not typed in after all: asked again next time. "No voucher" is remembered.
  await lp.goto(LANDING);
  await lp.click('#goHost');
  check(await waitFor(() => lp.evaluate(() => !!document.querySelector('#voucherNo'))), 'no voucher typed in: asked again next time');
  await lp.click('#voucherNo');
  check(await waitFor(() => lp.evaluate(() => typeof Host !== 'undefined' && Host.netStatus && !Host.settingsOpen)), '"No voucher": straight to the TV\'s menu');
  check(await lp.evaluate(() => store.get('bdg-voucher-asked', false) === true && !!document.querySelector('[data-act=passSignIn]')), '... remembered, with "Got a Voice Voucher?" still there for later');
  await lp.goto(LANDING);
  await lp.click('#goHost');
  check(await waitFor(() => lp.evaluate(() => typeof Host !== 'undefined' && !!Host.code)), 'next time: no question, straight to the TV');
  // Not asked when it can't help.
  for (const [what, setup] of [
    ['a voucher already in', { 'bdg-family': { pass: 'fake1234' } }],
    ['the TV\'s own Azure key', { 'bdg-azure': { key: 'k', region: 'uksouth' } }],
    ['the TV\'s own ElevenLabs key', { 'bdg-eleven': { key: 'k' } }],
  ]) {
    await fresh(setup);
    check(await waitFor(() => lp.evaluate(() => typeof Host !== 'undefined' && !!Host.code && !document.querySelector('#voucherYes'))), `not asked with ${what}`);
  }
  await lp.goto(`${BASE}?local&worker=`);
  await lp.evaluate(() => ['bdg-voucher-asked', 'bdg-family', 'bdg-azure', 'bdg-eleven'].forEach(k => localStorage.removeItem(k)));
  await lp.click('#goHost');
  check(await waitFor(() => lp.evaluate(() => typeof Host !== 'undefined' && !!Host.code)), 'not asked without a voice Worker');
  check(![...outside].some(h => !/elevenlabs\.io|speech\.microsoft\.com/.test(h)), `the start screen keeps the test's pretend voice Worker (outside requests: ${[...outside].join(', ') || 'none'})`);

  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
