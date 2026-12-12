/*
 * Family passes: sharing the games (and your voices) with other families.
 *
 * Each family gets a pass (a password) from you. Typed into their TV once, it:
 *   - puts their name on the games ("The Smith Family Games"), on the TV and the phones;
 *   - lets the TV use your Azure and ElevenLabs voices through your voice Worker
 *     (worker/index.js), which holds the keys. The keys never reach anyone's laptop.
 * The Worker gives each family a daily allowance of each voice. When the ElevenLabs
 * allowance runs out, the Azure voice takes over; when Azure's does, the laptop's own.
 * The pass is kept only in that laptop's browser.
 */

// Your voice Worker's address, once it's deployed (see the README), e.g.
// 'https://family-games-voice.your-name.workers.dev'. While it's empty, the TV
// doesn't offer family passes at all.
const VOICE_WORKER = '';

/* The family the games are named after: the TV's family pass, or (on a phone) the TV
   it last joined. Without either: Barnes, as the games always were. */
function familyName() {
  if (Family.on() && Family.name) return Family.name;
  return String(store.get('bdg-family-name', '') || 'Barnes').slice(0, 30);
}
function familyTitle() { return `${familyName()} Family Games`; }

const Family = {
  pass: '',
  name: '',
  usage: { eleven: { used: 0, limit: 0 }, azure: { used: 0, limit: 0 } },
  reached: {},   // service → the day (UTC) its allowance ran out
  status: '',    // shown in settings
  busy: false,   // signing in

  /* The Worker's address. A test on this computer can use a pretend one (?worker=…). */
  url() {
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && PARAMS.get('worker');
    return String(local || VOICE_WORKER).replace(/\/+$/, '');
  },
  available() { return !!this.url(); },
  on() { return !!(this.available() && this.pass); },
  allows(service) { return this.on() && this.usage[service]?.limit > 0; },
  headers() { return { 'X-Family-Pass': this.pass }; },
  today() { return new Date().toISOString().slice(0, 10); },

  init() {
    const s = store.get('bdg-family', null);
    if (!s?.pass) return;
    Object.assign(this, { pass: s.pass, name: s.name || '', usage: s.usage || this.usage, reached: s.reached || {} });
    if (this.on()) store.set('bdg-family-name', this.name);
  },
  save() {
    store.set('bdg-family', { pass: this.pass, name: this.name, usage: this.usage, reached: this.reached });
  },

  /* Has today's allowance of this voice run out? */
  limitReached(service) { return this.on() && this.reached[service] === this.today(); },
  /* The Worker said it's run out. True the first time today (to tell the family once). */
  reach(service) {
    if (this.limitReached(service)) return false;
    this.reached[service] = this.today();
    this.save();
    return true;
  },

  /* Ask the Worker who this pass belongs to and how much is used today. */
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
    this.name = String(s.name || '').slice(0, 30);
    for (const k of ['eleven', 'azure']) {
      const u = s[k] || {};
      this.usage[k] = { used: +u.used || 0, limit: +u.limit || 0 };
      // The Worker counts from midnight UTC: a new day, a new allowance.
      if (this.reached[k] && this.reached[k] !== s.day) delete this.reached[k];
      if (this.usage[k].limit && this.usage[k].used >= this.usage[k].limit && s.day) this.reached[k] = s.day;
    }
    store.set('bdg-family-name', this.name);
    this.save();
  },

  async signIn(pass) {
    pass = String(pass || '').trim();
    if (!pass) { this.status = 'Enter the pass.'; return false; }
    this.busy = true;
    this.status = 'Checking the pass…';
    Host.update?.();
    const res = await this.check(pass);
    this.busy = false;
    if (!res.ok) {
      this.status = res.refused ? 'That pass wasn’t accepted. Check it with whoever gave it to you.' : res.error;
      Host.update?.();
      return false;
    }
    this.pass = pass;
    this.reached = {};
    this.apply(res.ok);
    this.status = '';
    return true;
  },

  /* On start: is the pass still good, and how much is used today? */
  async refresh() {
    if (!this.on()) return;
    const pass = this.pass;
    const res = await this.check(pass);
    // Signed out, or changed family, while we waited: this answer is about an old pass.
    if (this.pass !== pass) return;
    if (res.refused) {
      this.signOut();
      this.status = 'Your family pass has stopped working. Ask for a new one.';
      Host.signedOut?.();
    } else if (res.ok) this.apply(res.ok);
    Host.update?.();
  },

  signOut() {
    this.pass = '';
    this.name = '';
    this.reached = {};
    this.status = '';
    try { localStorage.removeItem('bdg-family'); localStorage.removeItem('bdg-family-name'); } catch { /* ignore */ }
  },

  /* Every line the Worker reads says how much of today's allowance is used. */
  track(r) {
    const service = r.headers?.get?.('X-Service');
    if (!service || !this.usage[service]) return;
    this.usage[service] = { used: +r.headers.get('X-Used') || 0, limit: +r.headers.get('X-Limit') || 0 };
    this.save();
  },

  /* A Worker refusal, as an Error the voices understand (limit: true = today's allowance
     has run out), or null if this answer isn't one. */
  async problem(r) {
    if (!this.on() || !String(r.url || '').startsWith(this.url() + '/')) return null; // your own key's answer
    if (r.status === 401) return new Error('The family pass was refused.');
    let j = null;
    try { j = await r.clone().json(); } catch { /* not JSON */ }
    if (r.status === 429 && j?.error === 'daily_limit') return Object.assign(new Error('Today’s allowance has run out.'), { limit: true });
    if (j?.error === 'upstream_refused') {
      const name = j.service === 'eleven' ? 'ElevenLabs' : 'Azure';
      if (j.detail === 'quota_exceeded') return new Error(`The ${name} account’s allowance has run out.`);
      if (j.detail === 'detected_unusual_activity') return new Error(`${name} has paused free use on the account.`);
      return new Error(`${name} turned the request down (${j.detail || j.status}).`);
    }
    return null;
  },
};
