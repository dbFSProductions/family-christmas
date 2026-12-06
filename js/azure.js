/*
 * Azure neural voices for reading questions aloud on the TV (optional).
 *
 * The Azure key is typed into the TV page once and kept ONLY in that laptop's
 * browser storage. It is never in the code, never on GitHub, and never sent to
 * the phones. The TV laptop sends each bit of text to Azure's speech service and
 * plays the audio it gets back. If Azure can't be reached, the laptop's own
 * voice is used instead, so the game never goes silent.
 */
const AzureVoice = {
  settings: null,  // { region, key, voice, style }
  voices: [],      // [{ name, label, locale, styles }]
  status: '',      // shown on the TV menu
  ok: false,       // the key has worked
  cache: new Map(),
  queue: [],
  gen: 0,
  audio: null,
  playing: false,  // reading something out (or fetching it to read)

  init() {
    this.settings = store.get('bdg-azure', null);
    this.audio = new Audio();
    // Safari only lets a page play sound from an element that first played during a click.
    document.addEventListener('click', () => this.unlock(), { once: true, capture: true });
    if (this.configured()) this.loadVoices();
  },

  configured() { return !!(this.settings?.key && this.settings?.region); },
  // After Azure fails, use the laptop voice for a minute rather than trying (and waiting
  // for) Azure before every line; then give it another go, in case it was a blip.
  active() { return Speech.engine === 'azure' && this.configured() && !(Date.now() - this.failedAt < 60000); },
  failedAt: 0,
  base() { return `https://${encodeURIComponent(this.settings.region)}.tts.speech.microsoft.com/cognitiveservices`; },

  unlock() {
    const a = this.audio;
    a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
    a.play().then(() => a.pause()).catch(() => { /* fine: Chrome doesn't need it */ });
  },

  save(region, key) {
    region = String(region || '').trim().toLowerCase().replace(/\s+/g, '');
    key = String(key || '').trim();
    if (!region || !key) { this.status = 'Enter both the key and the region.'; return Promise.resolve(false); }
    const prev = this.ok ? { settings: this.settings, voices: this.voices } : null;
    this.settings = { region, key, voice: this.settings?.voice || 'en-GB-SoniaNeural' };
    store.set('bdg-azure', this.settings);
    return this.loadVoices().then(ok => {
      if (ok) this.clearCache();
      // A key that doesn't work mustn't replace one that did (and the clips already
      // fetched with the old one are still good).
      if (!ok && prev) {
        Object.assign(this, { settings: prev.settings, voices: prev.voices, ok: true, failedAt: 0 });
        store.set('bdg-azure', this.settings);
        this.status += ' Still using your old key.';
        Host.update?.();
      }
      return ok;
    });
  },

  forget() {
    this.stop();   // stop reading out with the key that's being forgotten
    this.settings = null;
    this.voices = [];
    this.ok = false;
    this.status = '';
    this.clearCache();
    try { localStorage.removeItem('bdg-azure'); } catch { /* ignore */ }
  },

  setVoice(name) {
    this.settings.voice = name;
    if (!this.styles().includes(this.settings.style)) this.settings.style = '';
    store.set('bdg-azure', this.settings);
    this.clearCache();
  },

  /* Speaking styles ("moods") the chosen voice has, e.g. cheerful, excited.
     Only some voices have them; the rest just have the normal style. */
  styles() { return this.voices.find(v => v.name === this.settings?.voice)?.styles || []; },
  setStyle(style) {
    this.settings.style = style;
    store.set('bdg-azure', this.settings);
    this.clearCache();
  },

  /* Fetch the list of voices. This also checks the key and region work. */
  async loadVoices() {
    this.status = 'Checking your Azure key…';
    Host.update?.();
    try {
      const r = await fetch(`${this.base()}/voices/list`, { headers: { 'Ocp-Apim-Subscription-Key': this.settings.key } });
      if (r.status === 401 || r.status === 403) throw new Error('Azure didn’t accept that key for that region.');
      if (!r.ok) throw new Error(`Azure answered ${r.status}.`);
      const list = await r.json();
      this.voices = list
        .filter(v => /^en-/.test(v.Locale) && /neural/i.test(v.ShortName))
        .map(v => ({ name: v.ShortName, locale: v.Locale, styles: v.StyleList || [], label: `${v.LocalName || v.DisplayName} (${v.Locale}, ${v.Gender === 'Female' ? 'F' : v.Gender === 'Male' ? 'M' : '–'})` }))
        .sort((a, b) => (b.locale === 'en-GB') - (a.locale === 'en-GB') || a.locale.localeCompare(b.locale) || a.label.localeCompare(b.label));
      if (!this.voices.some(v => v.name === this.settings.voice)) this.settings.voice = (this.voices.find(v => v.locale === 'en-GB') || this.voices[0])?.name;
      this.ok = true;
      this.failedAt = 0;
      this.status = `Connected (${this.settings.region}, ${this.voices.length} English voices)`;
    } catch (e) {
      this.ok = false;
      // Use the laptop voice for a while rather than trying (and waiting for) Azure first.
      this.failedAt = Date.now();
      this.status = e instanceof TypeError
        ? 'Couldn’t reach Azure. Check the region name and the internet connection.'
        : e.message;
    }
    Host.update?.();
    return this.ok;
  },

  ssml(text) {
    const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const v = this.settings.voice || 'en-GB-SoniaNeural';
    const lang = v.slice(0, 5);
    const rate = Math.round((Speech.rate - 1) * 100);
    let inner = `<prosody rate="${rate >= 0 ? '+' : ''}${rate}%">${x(text)}</prosody>`;
    const style = this.settings.style;
    if (style && this.styles().includes(style)) inner = `<mstts:express-as style="${x(style)}">${inner}</mstts:express-as>`;
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${v}">${inner}</voice></speak>`;
  },

  /* Free the memory a cached clip holds. Later, not now: it might be playing. */
  release(p) { p?.then(url => setTimeout(() => URL.revokeObjectURL(url), 60000), () => {}); },
  clearCache() { for (const p of this.cache.values()) this.release(p); this.cache.clear(); },

  /* Get the audio for one piece of text (remembered, so "Read again" is instant). */
  fetchAudio(text) {
    const key = `${this.settings.voice}|${this.settings.style || ''}|${Speech.rate}|${text}`;
    if (!this.cache.has(key)) {
      // Give up after 8 seconds, so a request that never answers can't leave the game silent.
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctl && setTimeout(() => ctl.abort(), 8000);
      const p = fetch(`${this.base()}/v1`, {
        signal: ctl?.signal,
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': this.settings.key,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        },
        body: this.ssml(text),
      }).then(r => {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'The key was refused.' : r.status === 429 ? 'Too many requests (free tier limit?).' : 'Azure answered ' + r.status + '.');
        return r.blob();
      }).then(b => { clearTimeout(timer); return URL.createObjectURL(b); },
        e => { clearTimeout(timer); throw e.name === 'AbortError' ? new Error('Azure took too long to answer.') : e; });
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
      if (this.cache.size > 300) {
        const oldest = this.cache.keys().next().value;
        this.release(this.cache.get(oldest));
        this.cache.delete(oldest);
      }
    }
    return this.cache.get(key);
  },

  /* Speak the pieces in order. Returns false straight away if Azure can't be used. */
  say(chunks, fallback) {
    this.stop();
    const gen = this.gen;
    this.playing = true;
    const parts = chunks.map(c => ({ text: c, url: this.fetchAudio(c) })); // fetch them all at once
    const playNext = async i => {
      if (gen !== this.gen) return;
      if (i >= parts.length) { this.playing = false; return; }
      let url;
      this.waiting = true;
      try { url = await parts[i].url; } catch (e) {
        this.waiting = false;
        console.warn('Azure speech failed, using the laptop voice', e);
        if (gen !== this.gen) return;
        this.status = 'Azure stopped working: using the laptop’s voice. ' + (e.message || '');
        this.ok = false;
        this.failedAt = Date.now();
        Host.update?.();
        this.playing = false;
        return fallback(parts.slice(i).map(p => p.text));
      }
      this.waiting = false;
      if (gen !== this.gen) return;
      const a = this.audio;
      a.onended = () => playNext(i + 1);
      a.onerror = () => playNext(i + 1);
      a.src = url;
      a.play().catch(e => { console.warn('Azure audio blocked', e); if (gen === this.gen) { this.playing = false; fallback(parts.slice(i).map(p => p.text)); } });
    };
    playNext(0);
  },

  /* Reading out right now (or fetching the audio to)? Checks the audio itself, so
     it can't get stuck on "yes" if a browser never says the audio ended. */
  busy() {
    return this.playing && (this.waiting || (!!this.audio && !this.audio.paused && !this.audio.ended));
  },

  stop() {
    this.gen++;
    this.playing = false;
    this.waiting = false;
    if (this.audio) { this.audio.onended = this.audio.onerror = null; try { this.audio.pause(); } catch { /* ignore */ } }
  },
};
