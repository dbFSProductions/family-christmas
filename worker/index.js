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
 * Variable (in wrangler.toml): AZURE_REGION, e.g. uksouth.
 *
 * Only these requests are let through, so a pass can't be used for anything else:
 *   GET  /status                  the family's name and today's usage
 *   GET  /azure/voices            Azure's list of voices
 *   POST /azure/speak             SSML in, MP3 out
 *   GET  /eleven/voices           your ElevenLabs voices
 *   POST /eleven/speak/<voice id> { text, stability, speed } in, MP3 out
 */

const ELEVEN_MODEL = 'eleven_multilingual_v2'; // the same model the game uses with your own key
const MAX_CHARS = 2500;      // the longest single line the TV may ask for
const DEFAULT_LIMITS = { eleven: 5000, azure: 100000 };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Family-Pass',
  'Access-Control-Expose-Headers': 'X-Used, X-Limit, X-Service',
  'Access-Control-Max-Age': '86400',
};

const json = (status, obj, extra = {}) => new Response(JSON.stringify(obj), {
  status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra },
});

/* Today, as the Worker counts it (UTC). */
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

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
    take: (day, service, n, limit) => call({ op: 'take', day, service, n, limit }),
    give: (day, service, n) => call({ op: 'give', day, service, n }),
    get: day => call({ op: 'get', day }),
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
  const day = today();
  const c = counter(env, fam.name);
  const t = await c.take(day, service, chars, limit);
  if (!t.ok) return json(429, { error: 'daily_limit', service, used: t.used, limit });
  let r;
  try { r = await send(); } catch (e) { r = null; }
  if (!r || !r.ok) {
    await c.give(day, service, chars);  // nothing was read out: don't count it
    if (!r) return json(502, { error: 'upstream_unreachable', service });
    return passOn(r, service);
  }
  return passOn(r, service, { 'X-Used': String(t.used), 'X-Limit': String(limit), 'X-Service': service });
}

async function handle(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const fam = findFamily(env, req.headers.get('X-Family-Pass'));
  if (!fam) return json(401, { error: 'bad_pass' });
  const azure = `https://${encodeURIComponent(env.AZURE_REGION || 'uksouth')}.tts.speech.microsoft.com/cognitiveservices`;

  if (req.method === 'GET' && path === '/status') {
    const day = today();
    const used = await counter(env, fam.name).get(day);
    const part = k => ({ used: used[k] || 0, limit: fam.limits[k] });
    return json(200, { name: fam.name, day, resets: 'midnight UTC', eleven: part('eleven'), azure: part('azure') });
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
        voice_settings: { stability: num(body.stability, 0, 1, 0.5), similarity_boost: 0.75, speed: num(body.speed, 0.7, 1.2, 1) },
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

/* One per family: today's character counts. Only today's are kept. */
export class Usage {
  constructor(state) { this.storage = state.storage; }

  async fetch(req) {
    const { op, day, service, n = 0, limit = 0 } = await req.json();
    const res = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    const kept = await this.storage.get('day');
    // Days are YYYY-MM-DD, so they compare as strings. Only a later day starts the
    // counts again. A message about an earlier day (a refund for a line that failed
    // just after midnight UTC) mustn't wipe today's counts.
    if (!kept || day > kept) {
      await this.storage.deleteAll();
      await this.storage.put('day', day);
    } else if (day < kept && op === 'give') {
      return res({ ok: true, used: 0 });   // yesterday's count is gone already: nothing to give back
    }
    if (op === 'get') return res({ eleven: (await this.storage.get('eleven')) || 0, azure: (await this.storage.get('azure')) || 0 });
    if (service !== 'eleven' && service !== 'azure') return res({ ok: false, used: 0 });
    const used = (await this.storage.get(service)) || 0;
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
