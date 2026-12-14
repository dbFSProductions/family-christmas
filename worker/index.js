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
 *     "eleven" and "azure" are how many characters a day that family can use of each
 *     (0 = none). When "eleven" runs out the TV switches to Azure; when "azure" runs
 *     out it uses the laptop's own voice. The counts start again at midnight UTC.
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

function families(env) {
  try {
    const list = JSON.parse(env.FAMILIES || '[]');
    return Array.isArray(list) ? list.filter(f => f && f.name && f.pass && String(f.pass).length >= 6) : [];
  } catch { return []; }
}

export function findFamily(env, pass) {
  if (!pass) return null;
  const f = families(env).find(x => same(x.pass, pass));
  if (!f) return null;
  const limit = k => (Number.isFinite(+f[k]) && f[k] !== '' && f[k] != null ? Math.max(0, +f[k]) : DEFAULT_LIMITS[k]);
  return {
    name: String(f.name).slice(0, 30),
    limits: { eleven: env.ELEVEN_KEY ? limit('eleven') : 0, azure: env.AZURE_KEY ? limit('azure') : 0 },
  };
}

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

async function speak(env, fam, service, chars, send) {
  const limit = fam.limits[service];
  if (!limit) return json(403, { error: 'not_allowed', service });
  if (!chars) return json(400, { error: 'no_text' });
  if (chars > MAX_CHARS) return json(413, { error: 'too_long' });
  const p = period(service, env);
  const c = counter(env, fam.name);
  const t = await c.take(p.id, service, chars, limit);
  if (!t.ok) return json(429, { error: service === 'eleven' ? 'monthly_limit' : 'daily_limit', service, used: t.used, limit, resets: p.resets });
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
    const ps = { eleven: period('eleven', env), azure: period('azure', env) };
    const used = await counter(env, fam.name).get({ eleven: ps.eleven.id, azure: ps.azure.id });
    // per: what the limit is for ('month' or 'day'); resets: the date (UTC) it starts again.
    const part = k => ({ used: used[k] || 0, limit: fam.limits[k], per: k === 'eleven' ? 'month' : 'day', resets: ps[k].resets });
    return json(200, { name: fam.name, day: today(), eleven: part('eleven'), azure: part('azure') });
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
