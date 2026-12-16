/*
 * The voice Worker for the Family Games.
 *
 * Lets other families' TVs use your Azure and ElevenLabs voices without ever seeing
 * your keys. Each family gets a pass (a password you give them). The TV sends the
 * pass with each line it wants read out; this Worker checks it, checks the family
 * hasn't used up today's allowance, adds your key, and passes the request on.
 *
 * Secrets (set with `npx wrangler secret put NAME`; never put them in a file):
 *   AZURE_KEY    your Azure Speech key
 *   ELEVEN_KEY   your ElevenLabs API key (leave out if you don't share ElevenLabs)
 *   FAMILIES     the families, as JSON, e.g.
 *     [{ "name": "Barnes", "pass": "jingle-otter-velvet", "eleven": 20000, "azure": 200000 },
 *      { "name": "Smith",  "pass": "plum-lantern-crisp",  "eleven": 5000,  "azure": 100000 }]
 *     "eleven" is how many characters a month that family can use (from the reset
 *     day), "azure" how many a day (0 = none). When "eleven" runs out the TV switches
 *     to Azure; when "azure" runs out it uses the laptop's own voice.
 *     Add "owner": true to your own pass, and /status also says how much of your
 *     whole ElevenLabs plan is used (ElevenLabs tells us; Azure doesn't).
 *   VOUCHERS     voice vouchers: a one-off number of characters that never refills, e.g.
 *     [{ "code": "holly4827", "eleven": 1500, "azure": 50000 },
 *      { "code": "test0001",  "eleven": 20,   "azure": 200 }]
 *     The code is typed on the TV (capitals and spaces don't matter). To top a
 *     voucher up, raise its numbers here: what it has used so far is kept.
 *     Your own code: { "code": "<at least 16 random letters and numbers>", "owner": true }.
 *     It has no allowance of its own (only your real plans limit it), and /status
 *     also says how much of your whole ElevenLabs plan is used. A shorter owner code
 *     is ignored, as it would be too easy to guess.
 * Variables (in wrangler.toml): AZURE_REGION, e.g. uksouth; ELEVEN_RESET_DAY, e.g. 26.
 *
 * Only these requests are let through, so a pass can't be used for anything else:
 *   GET  /status                  the family's name, usage so far and when it starts again
 *   GET  /azure/voices            Azure's list of voices
 *   POST /azure/speak             SSML in, MP3 out
 *   GET  /eleven/voices           your ElevenLabs voices
 *   POST /eleven/speak/<voice id> { text, stability } in, MP3 out (Eleven v4 has no speed: one sent by an older TV is ignored)
 */

const ELEVEN_MODEL = 'eleven_v4_turbo'; // the same model the game uses with your own key (Eleven v4 Turbo)
const MAX_CHARS = 2500;      // the longest single line the TV may ask for
const DEFAULT_LIMITS = { eleven: 2000, azure: 100000 };   // eleven a month, azure a day
const VOUCHER_PERIOD = 'voucher';
const OWNER_CODE_MIN = 16;          // an owner code has no allowance, so it must be hard to guess
const NO_LIMIT = Number.MAX_SAFE_INTEGER;   // an owner code's "allowance" (still a plain number in JSON)   // a voucher's count is never started again (see Usage.current)
const SERVICES = ['eleven', 'azure'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Family-Pass',
  'Access-Control-Expose-Headers': 'X-Used, X-Limit, X-Service, X-Resets',
  'Access-Control-Max-Age': '86400',
};

const json = (status, obj, extra = {}) => new Response(JSON.stringify(obj), {
  status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra },
});

/* Today, as the Worker counts it (UTC). */
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/* The day of the month ElevenLabs' allowance renews (ELEVEN_RESET_DAY, 1 if not set). */
export const resetDay = env => { const d = Math.floor(+env?.ELEVEN_RESET_DAY); return d >= 1 && d <= 31 ? d : 1; };
/* That day in a month, or the month's last day if it's shorter (the 31st in February). */
const dayIn = (y, m, day) => new Date(Date.UTC(y, m, Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));

/* Which count a line goes on, and when that count starts again (both YYYY-MM-DD, UTC).
   Azure: today, again tomorrow. ElevenLabs: the month since the last reset day, again
   on the next one, so a family's month lines up with your ElevenLabs plan's. */
export function period(service, env, now = Date.now()) {
  const d = new Date(now), ymd = x => x.toISOString().slice(0, 10);
  if (service !== 'eleven') return { id: today(now), resets: ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1))) };
  const day = resetDay(env);
  let start = dayIn(d.getUTCFullYear(), d.getUTCMonth(), day);
  if (start > d) start = dayIn(d.getUTCFullYear(), d.getUTCMonth() - 1, day);
  return { id: ymd(start), resets: ymd(dayIn(start.getUTCFullYear(), start.getUTCMonth() + 1, day)) };
}

/* Compare without stopping at the first wrong letter (so timing gives nothing away). */
function same(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/* A voucher code as typed: "Holly 4827" → "holly4827". */
export const voucherCode = c => String(c || '').toLowerCase().replace(/[\s-]+/g, '');

function vouchers(env) {
  try {
    const list = JSON.parse(env.VOUCHERS || '[]');
    return Array.isArray(list) ? list.filter(v => v && voucherCode(v.code).length >= (v.owner === true ? OWNER_CODE_MIN : 4)) : [];
  } catch { return []; }
}

function families(env) {
  try {
    const list = JSON.parse(env.FAMILIES || '[]');
    return Array.isArray(list) ? list.filter(f => f && f.name && f.pass && String(f.pass).length >= 6) : [];
  } catch { return []; }
}

/* Who a pass or voucher code belongs to: a family (allowances that refill) or a
   voucher (a one-off amount). counterName keeps each one's count apart. */
export function findFamily(env, pass) {
  if (!pass) return null;
  const has = (o, k) => Number.isFinite(+o[k]) && o[k] !== '' && o[k] != null;
  const f = families(env).find(x => same(x.pass, pass));
  if (f) {
    const limit = k => (has(f, k) ? Math.max(0, +f[k]) : DEFAULT_LIMITS[k]);
    return {
      kind: 'family',
      name: String(f.name).slice(0, 30),
      counterName: String(f.name).slice(0, 30),   // as before vouchers, so existing counts carry on
      owner: f.owner === true,
      limits: { eleven: env.ELEVEN_KEY ? limit('eleven') : 0, azure: env.AZURE_KEY ? limit('azure') : 0 },
    };
  }
  const code = voucherCode(pass);
  const v = code.length >= 4 && vouchers(env).find(x => same(voucherCode(x.code), code));
  if (!v) return null;
  const owner = v.owner === true;
  // A voucher gives only what it says; an owner code has no allowance of its own.
  const limit = k => (owner ? NO_LIMIT : has(v, k) ? Math.max(0, +v[k]) : 0);
  return {
    kind: owner ? 'owner' : 'voucher',
    name: '',
    counterName: `voucher:${code}`,
    owner,
    limits: { eleven: env.ELEVEN_KEY ? limit('eleven') : 0, azure: env.AZURE_KEY ? limit('azure') : 0 },
  };
}

/* Which count a line goes on for this pass: a voucher's never starts again. */
const periodFor = (fam, service, env) => (fam.kind === 'voucher' ? { id: VOUCHER_PERIOD, resets: '' } : period(service, env));

/* The family's counter (a Durable Object, one per family). */
function counter(env, name) {
  const stub = env.USAGE.get(env.USAGE.idFromName(name));
  const call = async body => (await stub.fetch('https://usage/', { method: 'POST', body: JSON.stringify(body) })).json();
  return {
    take: (period, service, n, limit) => call({ op: 'take', period, service, n, limit }),
    give: (period, service, n) => call({ op: 'give', period, service, n }),
    get: periods => call({ op: 'get', periods }),
  };
}

/* How many characters Azure will charge for: the words, not the SSML tags around them. */
export function ssmlChars(ssml) {
  return String(ssml).replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, 'x').trim().length;
}

/* Pass on an Azure or ElevenLabs answer. If they turned the request down (a wrong key
   of yours, or the account's own allowance), say so as a 502, so the TV never takes
   it for a wrong family pass (which is always a 401 from this Worker). */
async function passOn(r, service, extra = {}) {
  if (r.ok) return new Response(r.body, { status: 200, headers: { ...CORS, 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream', ...extra } });
  let detail = '';
  try { const j = await r.json(); detail = String(j?.detail?.status || j?.error?.code || '').slice(0, 60); } catch { /* not JSON */ }
  return json(502, { error: 'upstream_refused', service, status: r.status, detail });
}

/* Your whole ElevenLabs plan, as ElevenLabs counts it (for the owner's pass only):
   { eleven: { used, limit, resets } }, or {} if ElevenLabs doesn't say. Azure has no
   way to ask how much of its free allowance is left with a Speech key. */
async function elevenAccount(env) {
  if (!env.ELEVEN_KEY) return {};
  const lookup = async () => {
    const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': env.ELEVEN_KEY } });
    if (!r.ok) return {};
    const j = await r.json();
    const n = v => (Number.isFinite(+v) ? +v : 0);
    const resets = j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString().slice(0, 10) : '';
    return { eleven: { used: n(j.character_count), limit: n(j.character_limit), resets } };
  };
  // Not more than 3 seconds in all, reading the answer included: the TV waits only 10
  // for /status as a whole.
  let timer;
  try {
    return await Promise.race([lookup(), new Promise(ok => { timer = setTimeout(() => ok({}), 3000); })]);
  } catch { return {}; } finally { clearTimeout(timer); }
}

async function speak(env, fam, service, chars, send) {
  const limit = fam.limits[service];
  if (!limit) return json(403, { error: 'not_allowed', service });
  if (!chars) return json(400, { error: 'no_text' });
  if (chars > MAX_CHARS) return json(413, { error: 'too_long' });
  const p = periodFor(fam, service, env);
  const c = counter(env, fam.counterName);
  const t = await c.take(p.id, service, chars, limit);
  if (!t.ok) {
    const error = fam.kind === 'voucher' ? 'voucher_used_up' : service === 'eleven' ? 'monthly_limit' : 'daily_limit';
    return json(429, { error, service, used: t.used, limit, resets: p.resets });
  }
  let r;
  try { r = await send(); } catch (e) { r = null; }
  if (!r || !r.ok) {
    await c.give(p.id, service, chars);  // nothing was read out: don't count it
    if (!r) return json(502, { error: 'upstream_unreachable', service });
    return passOn(r, service);
  }
  return passOn(r, service, { 'X-Used': String(t.used), 'X-Limit': String(limit), 'X-Service': service, 'X-Resets': p.resets });
}

async function handle(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const fam = findFamily(env, req.headers.get('X-Family-Pass'));
  if (!fam) return json(401, { error: 'bad_pass' });
  const azure = `https://${encodeURIComponent(env.AZURE_REGION || 'uksouth')}.tts.speech.microsoft.com/cognitiveservices`;

  if (req.method === 'GET' && path === '/status') {
    const ps = { eleven: periodFor(fam, 'eleven', env), azure: periodFor(fam, 'azure', env) };
    const used = await counter(env, fam.counterName).get({ eleven: ps.eleven.id, azure: ps.azure.id });
    // per: what the limit is for ('month', 'day', or 'total' for a voucher, which never
    // refills); resets: the date (UTC) it starts again ('' for a voucher).
    const per = k => (fam.kind === 'voucher' ? 'total' : k === 'eleven' ? 'month' : 'day');
    const part = k => ({ used: used[k] || 0, limit: fam.limits[k], per: per(k), resets: ps[k].resets, ...(fam.kind === 'owner' && fam.limits[k] ? { unlimited: true } : {}) });
    const out = { kind: fam.kind, name: fam.name, day: today(), eleven: part('eleven'), azure: part('azure') };
    if (fam.owner) out.account = await elevenAccount(env);
    return json(200, out);
  }

  if (req.method === 'GET' && path === '/azure/voices') {
    if (!fam.limits.azure) return json(403, { error: 'not_allowed', service: 'azure' });
    return passOn(await fetch(`${azure}/voices/list`, { headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_KEY } }), 'azure');
  }

  if (req.method === 'POST' && path === '/azure/speak') {
    const ssml = await req.text();
    if (ssml.length > MAX_CHARS * 3 || !/^<speak[\s>]/.test(ssml.trim())) return json(400, { error: 'bad_ssml' });
    return speak(env, fam, 'azure', ssmlChars(ssml), () => fetch(`${azure}/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': env.AZURE_KEY,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'family-games-voice',
      },
      body: ssml,
    }));
  }

  if (req.method === 'GET' && path === '/eleven/voices') {
    if (!fam.limits.eleven) return json(403, { error: 'not_allowed', service: 'eleven' });
    return passOn(await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': env.ELEVEN_KEY } }), 'eleven');
  }

  const m = path.match(/^\/eleven\/speak\/([A-Za-z0-9]{1,40})$/);
  if (req.method === 'POST' && m) {
    let body;
    try { body = await req.json(); } catch { return json(400, { error: 'bad_json' }); }
    const text = String(body?.text || '').trim();
    const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
    return speak(env, fam, 'eleven', text.length, () => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${m[1]}`, {
      method: 'POST',
      headers: { 'xi-api-key': env.ELEVEN_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: ELEVEN_MODEL,
        voice_settings: { stability: num(body.stability, 0, 1, 0.5), similarity_boost: 0.75 },
      }),
    }));
  }

  return json(404, { error: 'not_found' });
}

export default {
  async fetch(req, env) {
    try { return await handle(req, env); } catch (e) {
      return json(500, { error: 'worker_error', message: String(e?.message || e) });
    }
  },
};

/* One per family: its character counts, each for its own period (ElevenLabs: this
   month since the reset day; Azure: today). Only the current period's are kept. */
export class Usage {
  constructor(state) { this.storage = state.storage; }

  /* A service's count, for the period it's on. Periods are YYYY-MM-DD, so they compare
     as strings: only a later one starts the count again. (Counts kept before periods
     were per service have no period, so they start again too.) */
  async current(service, period) {
    const kept = await this.storage.get(`${service}-period`);
    if (!kept || period > kept) {
      await this.storage.put(`${service}-period`, period);
      await this.storage.put(service, 0);
      return { used: 0, kept: period };
    }
    return { used: (await this.storage.get(service)) || 0, kept };
  }

  async fetch(req) {
    const { op, period, periods = {}, service, n = 0, limit = 0 } = await req.json();
    const res = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    if (op === 'get') {
      const out = {};
      for (const s of SERVICES) out[s] = periods[s] ? (await this.current(s, periods[s])).used : 0;
      return res(out);
    }
    if (!SERVICES.includes(service) || !period) return res({ ok: false, used: 0 });
    const { used, kept } = await this.current(service, period);
    // A refund for a line booked in an earlier period (one that failed just after the
    // reset): that count is gone already, so there's nothing to give back. A line booked
    // a moment before the reset just counts towards the new period.
    if (op === 'give' && period < kept) return res({ ok: true, used: 0 });
    if (op === 'take') {
      if (used + n > limit) return res({ ok: false, used });
      await this.storage.put(service, used + n);
      return res({ ok: true, used: used + n });
    }
    if (op === 'give') {
      await this.storage.put(service, Math.max(0, used - n));
      return res({ ok: true, used: Math.max(0, used - n) });
    }
    return res({ ok: false, used });
  }
}
