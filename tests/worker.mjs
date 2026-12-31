// Checks the voice Worker (worker/index.js) in Node, with pretend Azure and ElevenLabs.
// Run: node tests/worker.mjs
import worker, { Usage, ssmlChars, today, period, voucherCode } from '../worker/index.js';

let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

// A stand-in for Cloudflare's Durable Objects: one Usage per family, kept in memory.
function fakeUsage() {
  const objects = new Map();
  return {
    idFromName: n => n,
    get(id) {
      if (!objects.has(id)) {
        const m = new Map();
        const storage = { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear() };
        objects.set(id, new Usage({ storage }));
      }
      const obj = objects.get(id);
      return { fetch: (url, init) => obj.fetch(new Request(url, init)) };
    },
  };
}

const env = {
  AZURE_KEY: 'AZ-SECRET', ELEVEN_KEY: 'EL-SECRET', AZURE_REGION: 'uksouth', USAGE: fakeUsage(),
  FAMILIES: JSON.stringify([
    { name: 'Barnes', pass: 'barnes-pass-1', eleven: 100, azure: 1000 },
    { name: 'Smith', pass: 'smith-pass-1', eleven: 0, azure: 50 },
    { name: 'Short', pass: 'abc' }, // too short a pass: ignored
    { name: 'Owner', pass: 'owner-pass-1', eleven: 5000, azure: 5000, owner: true },
  ]),
  VOUCHERS: JSON.stringify([
    { code: 'holly4827', eleven: 30, azure: 40 },
    { code: 'Ivy 0042', eleven: 30, azure: 40 },
    { code: 'tiny0001', eleven: 5 },          // no "azure": a voucher gives only what it says
    { code: 'ab1' },                          // too short a code: ignored
    { code: 'owner-test-code-0123456789', owner: true },   // your own: no allowance of its own
    { code: 'shortowner1', owner: true },                  // an owner code under 16 letters: ignored
  ]),
};

// Pretend upstreams.
const upstream = [];
let azureFails = false, elevenQuota = false;
globalThis.fetch = async (url, init = {}) => {
  upstream.push({ url: String(url), init });
  if (String(url).includes('tts.speech.microsoft.com') && String(url).endsWith('/v1') && azureFails) return new Response('busy', { status: 429 });
  if (String(url).includes('/text-to-speech/') && elevenQuota) return new Response(JSON.stringify({ detail: { status: 'quota_exceeded' } }), { status: 401 });
  if (String(url).endsWith('/v1/user/subscription')) return Response.json({ character_count: 5118, character_limit: 30000, next_character_count_reset_unix: Date.parse('2026-12-26T10:00:00Z') / 1000 });
  if (String(url).endsWith('/voices/list') || String(url).endsWith('/v1/voices')) return new Response('[]', { headers: { 'Content-Type': 'application/json' } });
  return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } });
};

const W = 'https://voice.test';
const call = (path, { pass = 'barnes-pass-1', method = 'GET', body } = {}) =>
  worker.fetch(new Request(W + path, { method, body, headers: pass ? { 'X-Family-Pass': pass } : {} }), env);
const say = (text, pass) => call('/eleven/speak/abc123', { pass, method: 'POST', body: JSON.stringify({ text, stability: 0.3, speed: 5 }) });
const ssml = t => `<speak version="1.0"><voice name="en-GB-SoniaNeural"><prosody rate="+0%">${t}</prosody></voice></speak>`;

(async () => {
  let r = await worker.fetch(new Request(W + '/status', { method: 'OPTIONS' }), env);
  check(r.status === 204 && r.headers.get('Access-Control-Allow-Headers').includes('X-Family-Pass'), 'the browser\'s preflight check is answered');

  check((await call('/status', { pass: '' })).status === 401, 'no pass: refused');
  check((await call('/status', { pass: 'wrong-pass' })).status === 401, 'a wrong pass: refused');
  check((await call('/status', { pass: 'abc' })).status === 401, 'a pass shorter than 6 letters is never accepted');

  r = await call('/status');
  let s = await r.json();
  check(r.status === 200 && s.name === 'Barnes' && s.eleven.limit === 100 && s.eleven.used === 0 && s.azure.limit === 1000, 'the right pass gives the family name and its limits');
  check(!JSON.stringify(s).includes('SECRET'), 'the keys are never sent back');
  check(s.eleven.per === 'month' && s.azure.per === 'day' && s.eleven.resets === period('eleven', env).resets && s.azure.resets === period('azure', env).resets,
    'status says ElevenLabs is a monthly limit and Azure a daily one, and when each starts again');

  r = await say('Hello there, Barnes family!');
  check(r.status === 200 && r.headers.get('X-Used') === '27' && r.headers.get('X-Service') === 'eleven', 'ElevenLabs speaks and says how much is used');
  check(r.headers.get('X-Resets') === period('eleven', env).resets, '... and when its allowance starts again');
  const el = upstream.at(-1);
  const sent = JSON.parse(el.init.body);
  check(el.url === 'https://api.elevenlabs.io/v1/text-to-speech/abc123' && el.init.headers['xi-api-key'] === 'EL-SECRET', 'the Worker adds the ElevenLabs key');
  check(sent.model_id === 'eleven_v4_turbo' && !('speed' in sent.voice_settings) && sent.voice_settings.stability === 0.3, 'the model is fixed (Eleven v4 Turbo), and a speed from an older TV is left out');

  r = await say('x'.repeat(80));
  const over = await r.json();
  check(r.status === 429 && over.error === 'monthly_limit' && over.resets === period('eleven', env).resets, 'going over the ElevenLabs limit is refused with "monthly_limit" and the date it starts again');
  const before = upstream.length;
  r = await say('x'.repeat(73));
  check(r.status === 200 && upstream.length === before + 1, 'a line that still fits is read');
  r = await say('Hi');
  check(r.status === 429, 'once the allowance is used up, nothing more');
  s = await (await call('/status')).json();
  check(s.eleven.used === 100, 'status shows the allowance used up');

  r = await call('/azure/speak', { method: 'POST', body: ssml('Which river flows through London?') });
  check(r.status === 200 && r.headers.get('X-Service') === 'azure' && r.headers.get('X-Used') === '33', 'Azure still speaks, counted by its words not its tags');
  check(upstream.at(-1).url === 'https://uksouth.tts.speech.microsoft.com/cognitiveservices/v1' && upstream.at(-1).init.headers['Ocp-Apim-Subscription-Key'] === 'AZ-SECRET', 'the Worker adds the Azure key');
  check(ssmlChars(ssml('Tom &amp; Jerry')) === 11, 'an &amp; counts as one character');

  azureFails = true;
  r = await call('/azure/speak', { method: 'POST', body: ssml('Not counted') });
  azureFails = false;
  s = await (await call('/status')).json();
  check(r.status === 502 && s.azure.used === 33, 'a line Azure didn\'t read isn\'t counted');
  check((await r.json()).error === 'upstream_refused', '... and Azure turning it down is a 502, never mixed up with a wrong pass');
  // ElevenLabs says your account's month is used up (it answers 401): not the pass's fault.
  const env2 = { ...env, FAMILIES: JSON.stringify([{ name: 'Quota', pass: 'quota-pass-1' }]) };
  elevenQuota = true;
  r = await worker.fetch(new Request(W + '/eleven/speak/abc123', { method: 'POST', body: JSON.stringify({ text: 'Hi there' }), headers: { 'X-Family-Pass': 'quota-pass-1' } }), env2);
  elevenQuota = false;
  const q = await r.json();
  check(r.status === 502 && q.error === 'upstream_refused' && q.detail === 'quota_exceeded', 'ElevenLabs refusing your key is a 502 saying why, not a 401');
  r = await worker.fetch(new Request(W + '/status', { headers: { 'X-Family-Pass': 'quota-pass-1' } }), env2);
  check((await r.json()).eleven.used === 0, '... and isn\'t counted');

  check((await call('/azure/speak', { method: 'POST', body: 'plain text' })).status === 400, 'Azure only takes SSML');
  check((await say('y'.repeat(3000))).status === 413, 'a very long line is refused');

  // Smith: no ElevenLabs, a small Azure allowance.
  check((await say('Hello', 'smith-pass-1')).status === 403, 'a family without ElevenLabs can\'t use it');
  check((await call('/eleven/voices', { pass: 'smith-pass-1' })).status === 403, '... nor list its voices');
  r = await call('/azure/speak', { pass: 'smith-pass-1', method: 'POST', body: ssml('x'.repeat(40)) });
  check(r.status === 200, 'Smith can use Azure');
  r = await call('/azure/speak', { pass: 'smith-pass-1', method: 'POST', body: ssml('x'.repeat(20)) });
  check(r.status === 429, 'Smith has their own Azure limit');
  s = await (await call('/status')).json();
  check(s.azure.used === 33, 'one family\'s use doesn\'t count against another');

  check((await call('/azure/voices')).status === 200 && upstream.at(-1).url.endsWith('/voices/list'), 'the Azure voice list is passed on');
  check((await call('/eleven/voices')).status === 200 && upstream.at(-1).url === 'https://api.elevenlabs.io/v1/voices', 'the ElevenLabs voice list is passed on');
  check((await call('/eleven/../v1/user')).status === 404, 'anything else is refused');
  // A mood is an audio tag at the start of the line: passed on to ElevenLabs exactly, and counted.
  const env3 = { ...env, FAMILIES: JSON.stringify([{ name: 'Tags', pass: 'tags-pass-1' }]) };
  r = await worker.fetch(new Request(W + '/eleven/speak/abc123', { method: 'POST', body: JSON.stringify({ text: '[shouting excitedly] Roll the dice!', stability: 0.5 }), headers: { 'X-Family-Pass': 'tags-pass-1' } }), env3);
  check(r.status === 200 && JSON.parse(upstream.at(-1).init.body).text === '[shouting excitedly] Roll the dice!' && r.headers.get('X-Used') === '35',
    'a mood tag reaches ElevenLabs unchanged, and its characters count towards the allowance');
  check((await call('/eleven/speak/abc/../../user', { method: 'POST', body: '{}' })).status === 404, '... including other ElevenLabs paths');
  check((await call('/eleven/history')).status === 404, '... such as the account\'s history');

  // A new day: Azure's count starts again, but ElevenLabs' is for the month.
  const realNow = Date.now;
  const elevenBack = period('eleven', env).resets;
  let at = realNow() + 86400000;
  const lastDay = today(at) >= elevenBack;
  if (lastDay) at = realNow();   // (today is the last day of the month: stay on it)
  Date.now = () => at;
  s = await (await call('/status')).json();
  if (!lastDay) check(s.azure.used === 0 && s.day === today(at), 'the next day Azure\'s count starts again');
  check(s.eleven.used === 100 && (await say('Good morning')).status === 429, '... but ElevenLabs is still used up: it\'s a monthly allowance');
  // The day the month starts again (ELEVEN_RESET_DAY, the 1st if not set).
  Date.now = () => Date.parse(elevenBack + 'T00:00:01Z');
  s = await (await call('/status')).json();
  check(s.eleven.used === 0 && s.eleven.resets > elevenBack, 'on the reset day ElevenLabs\' count starts again');
  check((await say('Good morning')).status === 200, 'and ElevenLabs works again');
  Date.now = realNow;

  // The month runs from the reset day, so it lines up with your ElevenLabs plan's.
  const p26 = d => period('eleven', { ELEVEN_RESET_DAY: '26' }, Date.parse(d));
  check(p26('2026-12-13T12:00:00Z').id === '2026-11-26' && p26('2026-12-13T12:00:00Z').resets === '2026-12-26', 'reset day 26: on 13 December the month began on 26 November and starts again on 26 December');
  check(p26('2026-12-25T23:59:59Z').id === '2026-11-26' && p26('2026-12-26T00:00:00Z').id === '2026-12-26' && p26('2026-12-26T00:00:00Z').resets === '2027-01-26', '... a new month from midnight (UTC) on the 26th, into the new year');
  check(p26('2027-01-10T09:00:00Z').id === '2026-12-26', '... and 10 January is still in the month from 26 December');
  const p31 = period('eleven', { ELEVEN_RESET_DAY: 31 }, Date.parse('2027-02-28T10:00:00Z'));
  check(p31.id === '2027-02-28' && p31.resets === '2027-03-31', 'reset day 31: a shorter month resets on its last day');
  check(period('eleven', {}, Date.parse('2027-02-14T10:00:00Z')).id === '2027-02-01' && period('eleven', { ELEVEN_RESET_DAY: 'x' }, Date.parse('2027-02-14')).id === '2027-02-01', 'no reset day set (or a bad one): the 1st');
  check(period('azure', { ELEVEN_RESET_DAY: '26' }, Date.parse('2026-12-31T22:00:00Z')).resets === '2027-01-01', 'Azure starts again the next day (UTC), whatever the reset day');

  // A line that fails just after midnight UTC gives back characters booked "yesterday".
  // That refund mustn't wipe today's counts (it used to clear them all).
  {
    const m = new Map();
    const u = new Usage({ storage: { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear() } });
    const op = async b => (await u.fetch(new Request('https://usage/', { method: 'POST', body: JSON.stringify(b) }))).json();
    await op({ op: 'take', period: '2026-12-24', service: 'azure', n: 8, limit: 100 });
    await op({ op: 'take', period: '2026-12-24', service: 'eleven', n: 5, limit: 100 });
    await op({ op: 'take', period: '2026-12-25', service: 'azure', n: 20, limit: 100 });
    await op({ op: 'take', period: '2026-12-25', service: 'eleven', n: 7, limit: 100 });
    await op({ op: 'give', period: '2026-12-24', service: 'azure', n: 8 });
    await op({ op: 'give', period: '2026-12-24', service: 'eleven', n: 5 });
    let g = await op({ op: 'get', periods: { azure: '2026-12-25', eleven: '2026-12-25' } });
    check(g.azure === 20 && g.eleven === 7, 'a late refund for yesterday leaves today\'s counts alone');
    await op({ op: 'take', period: '2026-12-24', service: 'azure', n: 3, limit: 100 });
    g = await op({ op: 'get', periods: { azure: '2026-12-25', eleven: '2026-12-25' } });
    check(g.azure === 23 && g.eleven === 7, 'a line booked a moment before midnight counts towards today, without a reset');
    await op({ op: 'give', period: '2026-12-25', service: 'azure', n: 20 });
    g = await op({ op: 'get', periods: { azure: '2026-12-25', eleven: '2026-12-25' } });
    check(g.azure === 3, 'today\'s refunds still work');
    g = await op({ op: 'get', periods: { azure: '2026-12-26', eleven: '2026-12-26' } });
    check(g.azure === 0 && g.eleven === 0, 'and the next day still starts again from nothing');
  }

  // Voice vouchers: a one-off amount that never refills.
  {
    check(voucherCode(' Holly 4827 ') === 'holly4827' && voucherCode('HOLLY-4827') === 'holly4827', 'a voucher code ignores capitals, spaces and dashes');
    let r = await call('/status', { pass: 'HOLLY 4827' });
    let s = await r.json();
    check(r.status === 200 && s.kind === 'voucher' && s.name === '' && s.eleven.limit === 30 && s.azure.limit === 40 && s.eleven.per === 'total' && s.eleven.resets === '',
      'a voucher is accepted however it is typed, with its own totals that never reset');
    check((await call('/status', { pass: 'ab1' })).status === 401 && (await call('/status', { pass: 'holly4828' })).status === 401, 'a wrong or too-short voucher code is refused');
    check((await call('/status', { pass: 'tiny0001' }).then(x => x.json())).azure.limit === 0, 'a voucher with no Azure number gets no Azure (not the families\' default)');

    r = await say('a'.repeat(25), 'holly4827');
    check(r.status === 200 && r.headers.get('X-Used') === '25' && r.headers.get('X-Limit') === '30', 'a voucher line is counted');
    r = await say('a'.repeat(10), 'holly4827');
    let j = await r.json();
    check(r.status === 429 && j.error === 'voucher_used_up' && j.service === 'eleven' && j.resets === '', 'going over is refused with "voucher_used_up" (no date: it never refills)');
    s = await (await call('/status', { pass: 'ivy0042' })).json();
    check(s.eleven.used === 0, 'two vouchers keep separate counts');

    // A failed line is given back.
    elevenQuota = true;
    r = await say('abc', 'ivy0042');
    elevenQuota = false;
    s = await (await call('/status', { pass: 'ivy0042' })).json();
    check(r.status === 502 && s.eleven.used === 0, 'a line ElevenLabs refused is not counted against the voucher');

    // Never refills: not the next day, not on the ElevenLabs reset day.
    const realNow2 = Date.now;
    Date.now = () => realNow2() + 40 * 86400000;
    s = await (await call('/status', { pass: 'holly4827' })).json();
    r = await say('a'.repeat(10), 'holly4827');
    Date.now = realNow2;
    check(s.eleven.used === 25 && r.status === 429, '40 days later (past a new day and a reset day) the voucher is still used up');

    // Topping up: a bigger number in VOUCHERS gives more, keeping what was used.
    const before = env.VOUCHERS;
    env.VOUCHERS = before.replace('"code":"holly4827","eleven":30', '"code":"holly4827","eleven":60');
    r = await say('a'.repeat(10), 'holly4827');
    check(r.status === 200 && r.headers.get('X-Used') === '35' && r.headers.get('X-Limit') === '60', 'topped up (30 → 60): the voucher carries on from 25 used');
    env.VOUCHERS = before;

    // A family pass named like a voucher's count doesn't share it.
    s = await (await call('/status')).json();
    check(s.kind === 'family' && s.name === 'Barnes' && !('account' in s), 'a family pass still works, with no account numbers unless it is the owner\'s');
  }

  // Your own voucher code ("owner": true): no allowance of its own, and the plan numbers.
  {
    let r = await call('/status', { pass: 'OWNER test code 0123456789' });
    let s = await r.json();
    check(r.status === 200 && s.kind === 'owner' && s.eleven.unlimited === true && s.azure.unlimited === true && s.eleven.limit === Number.MAX_SAFE_INTEGER,
      'an owner voucher is accepted, marked as having no allowance of its own (a plain number in JSON, not null)');
    check(s.account?.eleven?.used === 5118 && s.account.eleven.limit === 30000, '... and shows your whole ElevenLabs plan');
    r = await say('a'.repeat(2000), 'owner-test-code-0123456789');
    const r2 = await say('a'.repeat(2000), 'owner-test-code-0123456789');
    check(r.status === 200 && r2.status === 200 && r2.headers.get('X-Used') === '4000', '... reads line after line without hitting a limit, still counting them');
    check((await call('/status', { pass: 'shortowner1' })).status === 401, 'an owner code shorter than 16 letters is refused (too easy to guess)');
    s = await (await call('/status', { pass: 'holly4827' })).json();
    check(s.kind === 'voucher' && !s.eleven.unlimited && !('account' in s), 'an ordinary voucher stays limited, with no plan numbers');
  }

  // The owner's pass also shows the whole ElevenLabs plan, as ElevenLabs counts it.
  {
    const s = await (await call('/status', { pass: 'owner-pass-1' })).json();
    check(s.account?.eleven?.used === 5118 && s.account.eleven.limit === 30000 && s.account.eleven.resets === '2026-12-26',
      'the owner\'s pass: ElevenLabs plan used 5,118 of 30,000, starting again on 26 December');
    const up = upstream.filter(u => u.url.endsWith('/v1/user/subscription'));
    // Once for this pass, and once for the owner voucher's /status above.
    check(up.length === 2 && up.every(u => u.init.headers['xi-api-key'] === 'EL-SECRET'), '... asked of ElevenLabs once per /status, with your key (which never reaches the TV)');
  }
  // ElevenLabs answering slowly doesn't hold up the owner's sign-in.
  {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => (String(url).endsWith('/v1/user/subscription') ? new Promise(() => {}) : realFetch(url, init));
    const t0 = Date.now();
    const r = await call('/status', { pass: 'owner-pass-1' });
    const s = await r.json();
    globalThis.fetch = realFetch;
    check(r.status === 200 && s.name === 'Owner' && JSON.stringify(s.account) === '{}' && Date.now() - t0 < 4500, `if ElevenLabs doesn't answer, /status still answers within about 3 seconds, without the account numbers (${Date.now() - t0} ms)`);
  }
  // ... nor does ElevenLabs answering at once but then stalling partway through its reply.
  {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => (String(url).endsWith('/v1/user/subscription')
      ? Promise.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"character_count": 5')); } }), { headers: { 'Content-Type': 'application/json' } }))
      : realFetch(url, init));
    const t0 = Date.now();
    const r = await call('/status', { pass: 'owner-pass-1' });
    const s = await r.json();
    globalThis.fetch = realFetch;
    check(r.status === 200 && JSON.stringify(s.account) === '{}' && Date.now() - t0 < 4500, `if ElevenLabs's reply stalls halfway, /status still answers within about 3 seconds (${Date.now() - t0} ms)`);
  }

  // Each voice keeps its own period: a new Azure day leaves ElevenLabs' month alone.
  {
    const m = new Map();
    const u = new Usage({ storage: { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear() } });
    const op = async b => (await u.fetch(new Request('https://usage/', { method: 'POST', body: JSON.stringify(b) }))).json();
    await op({ op: 'take', period: '2026-11-26', service: 'eleven', n: 40, limit: 2000 });
    await op({ op: 'take', period: '2026-12-24', service: 'azure', n: 9, limit: 100 });
    await op({ op: 'take', period: '2026-12-25', service: 'azure', n: 4, limit: 100 });
    let g = await op({ op: 'get', periods: { azure: '2026-12-25', eleven: '2026-11-26' } });
    check(g.azure === 4 && g.eleven === 40, 'a new Azure day leaves ElevenLabs\' month count alone');
    g = await op({ op: 'get', periods: { azure: '2026-12-25', eleven: '2026-12-26' } });
    check(g.azure === 4 && g.eleven === 0, '... and a new ElevenLabs month leaves Azure\'s day alone');
  }
  // Counts kept before this change (one "day" for both): they start again, not carry on.
  {
    const m = new Map([['day', '2026-12-13'], ['eleven', 1500], ['azure', 900]]);
    const u = new Usage({ storage: { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear() } });
    const g = await (await u.fetch(new Request('https://usage/', { method: 'POST', body: JSON.stringify({ op: 'get', periods: { eleven: '2026-11-26', azure: '2026-12-13' } }) }))).json();
    check(g.eleven === 0 && g.azure === 0, 'counts saved by the old Worker start again from nothing');
  }

  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  process.exit(failures ? 1 : 0);
})();
