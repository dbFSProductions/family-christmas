/*
 * The family's name, and Voice Vouchers: sharing your voices with other families.
 *
 * Anyone can type their family name in ⚙️ Settings ("Smith" makes "the Smith Family
 * Games", on the TV and the phones). Separately, a Voice Voucher (a code you give them,
 * like "holly4827") lets the TV use your Azure and ElevenLabs voices through your voice
 * Worker (worker/index.js), which holds the keys: they never reach anyone's laptop.
 * A voucher is a one-off number of characters that never refills; when its ElevenLabs
 * characters run out the Azure voice takes over, and when Azure's do, the laptop's own.
 * Your own code ("owner") has no allowance of its own and shows your ElevenLabs plan.
 * (A family pass from before vouchers still works the same way, refilling monthly/daily.)
 * The code is kept only in that laptop's browser. Inside, it's still called the "pass".
 */

// Your voice Worker's address, once it's deployed (see the README), e.g.
// 'https://family-games-voice.your-name.workers.dev'. While it's empty, the TV
// doesn't offer family passes at all.
const VOICE_WORKER = 'https://family-games-voice.dbfsproductions.workers.dev';

/* The family the games are named after: the name typed in ⚙️ Settings on the TV, or (on a
   phone) the TV it last joined. Without either: Three Kings ("Three Kings Family Games"). */
const DEFAULT_FAMILY = 'Three Kings';
const NEVER = '9999-12-31';   // "starts again" for a used-up voucher: only a top-up brings it back
function familyName() {
  return String(store.get('bdg-family-name', '') || DEFAULT_FAMILY).slice(0, 30);
}
/* The TV's family name, as typed ('' or "Three Kings": back to the Three Kings Family Games). */
function setFamilyName(name) {
  name = String(name || '').replace(/\s+/g, ' ').trim().replace(/\s+family$/i, '').slice(0, 30);
  if (!name || name.toLowerCase() === DEFAULT_FAMILY.toLowerCase()) {
    try { localStorage.removeItem('bdg-family-name'); } catch { /* ignore */ }
  } else store.set('bdg-family-name', name);
  return familyName();
}
function familyTitle() { return `${familyName()} Family Games`; }
/* For sentences: "the Smith Family Games" or "the Three Kings Family Games", but "Fin’s Family Games" (no "the"). */
function theFamilyTitle() { return /[’']s$/i.test(familyName()) ? familyTitle() : `the ${familyTitle()}`; }

const Family = {
  pass: '',
  name: '',
  kind: '',      // 'voucher', 'owner' (your own code), 'family' (an old family pass), '' (an older Worker)
  // per: what the limit is for ('total' for a voucher, which never refills; 'month' or
  // 'day' for an old family pass); resets: when it starts again ('' for a voucher);
  // unlimited: your own code, with no allowance of its own
  usage: { eleven: { used: 0, limit: 0 }, azure: { used: 0, limit: 0 } },
  account: {},   // your own code: { eleven: { used, limit, resets } }, your whole ElevenLabs plan
  reached: {},   // service → the date (UTC) its used-up allowance starts again
  status: '',    // shown in settings
  busy: false,   // signing in

  /* The Worker's address. A test on this computer can use a pretend one (?worker=…),
     or none at all (?worker= with nothing after it). */
  url() {
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && PARAMS.has('worker');
    return String(local ? PARAMS.get('worker') : VOICE_WORKER).replace(/\/+$/, '');
  },
  available() { return !!this.url(); },
  on() { return !!(this.available() && this.pass); },
  allows(service) { return this.on() && this.usage[service]?.limit > 0; },
  /* Does this voice have characters left to use? */
  hasLeft(service) {
    const u = this.usage[service];
    return this.allows(service) && !this.limitReached(service) && (this.unlimited(service) || u.used < u.limit);
  },
  headers() { return { 'X-Family-Pass': this.pass }; },
  today() { return new Date().toISOString().slice(0, 10); },
  tomorrow() { const d = new Date(); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); },
  monthly(service) { return this.usage[service]?.per === 'month'; },
  /* A voucher's allowance: a one-off amount that never refills. */
  total(service) { return this.usage[service]?.per === 'total'; },
  unlimited(service) { return !!this.usage[service]?.unlimited; },
  isOwner() { return this.kind === 'owner'; },
  /* For the TV's messages: "today’s" or "this month’s" … */
  periodWord(service) { return this.monthly(service) ? 'this month’s' : 'today’s'; },
  /* … and when it comes back: "tomorrow" or "on 26 December". */
  backWhen(service) {
    const r = this.usage[service]?.resets;
    if (!this.monthly(service) || !r) return 'tomorrow';
    return 'on ' + new Date(r + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  },

  init() {
    const s = store.get('bdg-family', null);
    if (!s?.pass) return;
    Object.assign(this, { pass: s.pass, name: s.name || '', kind: s.kind || '', usage: s.usage || this.usage, account: s.account || {}, reached: s.reached || {} });
    // A TV signed in with an old family pass, before the name had its own box: keep its name.
    if (this.name && !store.get('bdg-family-name', '')) store.set('bdg-family-name', this.name);
  },
  save() {
    store.set('bdg-family', { pass: this.pass, name: this.name, kind: this.kind, usage: this.usage, account: this.account, reached: this.reached });
  },

  /* Has this voice's allowance (today's, or this month's for ElevenLabs) run out?
     reached holds the date it starts again. */
  limitReached(service) { const r = this.reached[service]; return this.on() && !!r && this.today() < r; },
  /* The Worker said it's run out. True the first time (to tell the family once).
     A voucher's never comes back by itself (only if you top it up: see apply). */
  reach(service) {
    if (this.limitReached(service)) return false;
    this.reached[service] = this.usage[service]?.resets || (this.total(service) ? NEVER : this.tomorrow());
    this.save();
    return true;
  },

  /* Ask the Worker who this pass belongs to and how much is used so far. */
  async check(pass) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(`${this.url()}/status`, { headers: { 'X-Family-Pass': pass }, signal: ctl?.signal });
      if (r.status === 401) return { refused: true };
      if (!r.ok) return { error: `The voice service answered ${r.status}.` };
      return { ok: await r.json() };
    } catch {
      return { error: 'Couldn’t reach the voice service. Check the internet connection.' };
    } finally { clearTimeout(timer); }
  },

  apply(s) {
    // The name an old family pass came with (a voucher has none). The name on the games
    // is the one typed in Settings: this only fills it in if none was ever typed.
    this.name = String(s.name || '').slice(0, 30);
    if (this.name && !store.get('bdg-family-name', '')) store.set('bdg-family-name', this.name);
    this.kind = ['voucher', 'owner', 'family'].includes(s.kind) ? s.kind : '';
    this.account = s.account && typeof s.account === 'object' ? s.account : {};
    for (const k of ['eleven', 'azure']) {
      const u = s[k] || {};
      const was = this.usage[k] || {};
      const per = ['month', 'total'].includes(u.per) ? u.per : 'day';
      this.usage[k] = { used: +u.used || 0, limit: +u.limit || 0, per, resets: String(u.resets || ''), ...(u.unlimited ? { unlimited: true } : {}) };
      // Past the date it starts again, or more allowed since it ran out (its limit
      // raised, e.g. a voucher topped up, or the counts started again): try that voice
      // again rather than wait.
      const more = this.usage[k].limit > (+was.limit || 0) || this.usage[k].used < (+was.used || 0);
      if (this.reached[k] && (!this.limitReached(k) || more)) delete this.reached[k];
      if (this.usage[k].limit && !u.unlimited && this.usage[k].used >= this.usage[k].limit) {
        if (u.resets) this.reached[k] = this.usage[k].resets;
        else if (per === 'total') this.reached[k] = NEVER;
      }
    }
    this.save();
  },

  async signIn(pass) {
    pass = String(pass || '').trim();
    if (!pass) { this.status = 'Type the voucher code.'; return false; }
    this.busy = true;
    this.status = 'Checking the voucher…';
    Host.update?.();
    const res = await this.check(pass);
    this.busy = false;
    if (!res.ok) {
      this.status = res.refused ? 'That voucher code wasn’t accepted. Check it with whoever gave it to you.' : res.error;
      Host.update?.();
      return false;
    }
    this.pass = pass;
    this.reached = {};
    this.apply(res.ok);
    this.status = '';
    return true;
  },

  /* On start: is the pass still good, and how much is used so far? */
  async refresh() {
    if (!this.on()) return;
    const pass = this.pass;
    const res = await this.check(pass);
    // Signed out, or changed family, while we waited: this answer is about an old pass.
    if (this.pass !== pass) return;
    if (res.refused) {
      this.signOut();
      this.status = 'Your Voice Voucher has stopped working. Ask for a new one, or use your own keys (see below).';
      Host.signedOut?.();
    } else if (res.ok) this.apply(res.ok);
    Host.update?.();
  },

  /* Take the voucher off this laptop (the family name stays). */
  signOut() {
    this.pass = '';
    this.name = '';
    this.kind = '';
    this.account = {};
    this.reached = {};
    this.status = '';
    try { localStorage.removeItem('bdg-family'); } catch { /* ignore */ }
  },

  /* Every line the Worker reads says how much of the allowance is used. */
  track(r) {
    const service = r.headers?.get?.('X-Service');
    if (!service || !this.usage[service]) return;
    const u = this.usage[service];
    this.usage[service] = { ...u, used: +r.headers.get('X-Used') || 0, limit: +r.headers.get('X-Limit') || 0, resets: r.headers.get('X-Resets') || u.resets || '' };
    this.save();
    if (Host.settingsShown?.()) Host.renderFamilyUsage();
  },

  /* A Worker refusal, as an Error the voices understand (limit: true = the allowance
     has run out), or null if this answer isn't one. */
  async problem(r) {
    if (!this.on() || !String(r.url || '').startsWith(this.url() + '/')) return null; // your own key's answer
    if (r.status === 401) return new Error('The Voice Voucher was refused.');
    let j = null;
    try { j = await r.clone().json(); } catch { /* not JSON */ }
    if (r.status === 429 && (j?.error === 'daily_limit' || j?.error === 'monthly_limit')) {
      const u = this.usage[j.service];
      if (u) Object.assign(u, { per: j.error === 'monthly_limit' ? 'month' : 'day', resets: String(j.resets || u.resets || '') });
      return Object.assign(new Error(j.error === 'monthly_limit' ? 'This month’s allowance has run out.' : 'Today’s allowance has run out.'), { limit: true });
    }
    if (r.status === 429 && j?.error === 'voucher_used_up') {
      const u = this.usage[j.service];
      if (u) Object.assign(u, { per: 'total', resets: '', used: +j.used || u.used, limit: +j.limit || u.limit });
      return Object.assign(new Error('This voucher’s characters are used up.'), { limit: true });
    }
    if (j?.error === 'upstream_refused') {
      const name = j.service === 'eleven' ? 'ElevenLabs' : 'Azure';
      if (j.detail === 'quota_exceeded') return new Error(`The ${name} account’s allowance has run out.`);
      if (j.detail === 'detected_unusual_activity') return new Error(`${name} has paused free use on the account.`);
      return new Error(`${name} turned the request down (${j.detail || j.status}).`);
    }
    return null;
  },
};
