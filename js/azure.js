/*
 * Azure neural voices for reading questions aloud on the TV (optional).
 *
 * The Azure key is typed into the TV page once and kept ONLY in that laptop's
 * browser storage. It is never in the code, never on GitHub, and never sent to
 * the phones. The TV laptop sends each bit of text to Azure's speech service and
 * plays the audio it gets back. If Azure can't be reached, the laptop's own
 * voice is used instead, so the game never goes silent.
 */

/* What every cloud voice (Azure here, ElevenLabs in js/eleven.js) shares: playing the
   clips in order, remembering them, and handing over to the laptop voice on failure.
   Each call makes a fresh object, so the two never share a cache or an audio player. */
function cloudVoice(title, engine, own) {
  return Object.assign({
    title,           // shown in messages, e.g. "Azure stopped working"
    engine,          // Speech.engine value that turns it on
    settings: null,
    voices: [],
    status: '',      // shown on the TV menu
    ok: false,       // the key has worked
    cache: new Map(),
    gen: 0,
    audio: null,
    playing: false,  // reading something out (or fetching it to read)
    waiting: false,
    failedAt: 0,

    init() {
      this.settings = store.get(this.storeKey, null);
      this.audio = new Audio();
      // Safari only lets a page play sound from an element that first played during a click.
      document.addEventListener('click', () => this.unlock(), { once: true, capture: true });
      if (this.configured()) this.loadVoices();
    },

    // After it fails, use the laptop voice for a minute rather than trying (and waiting
    // for) the cloud before every line; then give it another go, in case it was a blip.
    active() { return Speech.engine === this.engine && this.usable(); },
    /* Ready to read (whether chosen or as the stand-in for another voice)? Not while
       the allowance on a Voice Voucher has run out (js/family.js). */
    usable() { return this.configured() && !(Date.now() - this.failedAt < 60000) && !this.limitReached(); },
    viaFamily() { return typeof Family !== 'undefined' && Family.allows(this.engine); },
    limitReached() { return this.viaFamily() && Family.limitReached(this.engine); },
    /* Where requests go, and with what: your own key, or the Voice Voucher to the Worker. */
    auth(own) { return this.viaFamily() ? Family.headers() : own; },

    /* It couldn't read a line. Say so on the TV once (not every line), and say who
       reads instead (next: the next voice's name). */
    failed(e, next) {
      const instead = next ? `the ${next} voice` : 'the laptop’s voice';
      if (e.limit && Family.total(this.engine)) {
        // A voucher: it doesn't come back by itself.
        this.status = `This voucher’s ${this.title} characters are used up: using ${instead}.`;
        if (Family.reach(this.engine)) Host.notice?.(`🎙️ That’s all of this voucher’s ${this.title} characters used, so ${instead} takes over. ⚙️ Settings shows how to get your own keys.`);
      } else if (e.limit) {
        const per = Family.periodWord(this.engine), back = Family.backWhen(this.engine);
        this.status = `You’ve reached ${per} limit of ${this.title} voices: using ${instead} until ${back.replace(/^on /, '')}.`;
        if (Family.reach(this.engine)) Host.notice?.(`🎙️ That’s ${per} ${this.title} voices used up, so ${instead} takes over until ${back.replace(/^on /, '')}.`);
      } else {
        if (this.ok || !this.told) Host.notice?.(`⚠️ ${this.title} stopped working, so ${instead} takes over.`);
        this.told = true;
        this.status = `${this.title} stopped working: using ${instead}. ` + (e.message || '');
        this.ok = false;
        this.failedAt = Date.now();
      }
    },

    unlock() {
      const a = this.audio;
      a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
      a.play().then(() => a.pause()).catch(() => { /* fine: Chrome doesn't need it */ });
    },

    /* Free the memory a cached clip holds. Later, not now: it might be playing. */
    release(p) { p?.then(url => setTimeout(() => URL.revokeObjectURL(url), 60000), () => {}); },
    clearCache() { for (const p of this.cache.values()) this.release(p); this.cache.clear(); },

    /* The audio for one piece of text, remembered (so "Read again" is instant).
       request(signal) returns a fetch(); it gets 8 seconds before we give up, so a
       request that never answers can't leave the game silent. */
    cached(key, request, errorFor) {
      if (!this.cache.has(key)) {
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctl && setTimeout(() => ctl.abort(), 8000);
        const p = request(ctl?.signal).then(async r => {
          if (typeof Family !== 'undefined') Family.track(r);
          if (!r.ok) throw (typeof Family !== 'undefined' && await Family.problem(r)) || new Error(await errorFor(r));
          return r.blob();
        }).then(b => { clearTimeout(timer); return URL.createObjectURL(b); },
          e => { clearTimeout(timer); throw e.name === 'AbortError' ? new Error(`${this.title} took too long to answer.`) : e; });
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

    /* Join a phrase's sentences into one request. "..." makes a pause on Azure. */
    join(chunks) { return chunks.join(' ... '); },

    /* Speak the pieces in order, gap ms apart; if the cloud fails, fallback() gets what's
       left (for next, the voice that fallback uses: '' for the laptop's). */
    say(chunks, fallback, gap = 0, next = '') {
      this.stop();
      const gen = this.gen;
      this.playing = true;
      const parts = chunks.map(c => ({ text: c, url: null }));
      // Fetch each piece as it's needed, and the next one while this one plays
      // (not all at once: the free plans limit how many requests can run together).
      const get = i => parts[i] && (parts[i].url = parts[i].url || this.fetchAudio(parts[i].text));
      const playNext = async i => {
        if (gen !== this.gen) return;
        if (i >= parts.length) { this.playing = false; return; }
        let url;
        this.waiting = true;
        try { url = await get(i); get(i + 1)?.catch(() => {}); } catch (e) {
          this.waiting = false;
          console.warn(`${this.title} speech failed, using ${next || 'the laptop'} voice`, e);
          if (gen !== this.gen) return;
          this.failed(e, next);
          Host.update?.();
          this.playing = false;
          return fallback(parts.slice(i).map(p => p.text));
        }
        this.waiting = false;
        if (gen !== this.gen) return;
        // Between phrases: still "busy" (waiting) through the gap, so nothing jumps in.
        const after = () => {
          if (!gap || i + 1 >= parts.length) return playNext(i + 1);
          this.waiting = true;
          setTimeout(() => playNext(i + 1), gap);
        };
        this.play(url, after, e => {
          console.warn(`${this.title} audio blocked`, e);
          if (gen === this.gen) { this.playing = false; fallback(parts.slice(i).map(p => p.text)); }
        });
      };
      playNext(0);
    },

    play(url, next, blocked) {
      const a = this.audio;
      a.onended = next;
      a.onerror = next;
      a.src = url;
      a.play().catch(blocked);
    },

    /* Reading out right now (or fetching the audio to)? Checks the audio itself, so
       it can't get stuck on "yes" if a browser never says the audio ended. */
    busy() {
      return this.playing && (this.waiting || this.audible());
    },
    /* Sound actually coming out (not fetching, nor in a gap between phrases). */
    audible() { return this.playing && !this.waiting && !!this.audio && !this.audio.paused && !this.audio.ended; },

    stop() {
      this.gen++;
      this.playing = false;
      this.waiting = false;
      if (this.audio) { this.audio.onended = this.audio.onerror = null; try { this.audio.pause(); } catch { /* ignore */ } }
    },
  }, own);
}

const AzureVoice = cloudVoice('Azure', 'azure', {
  storeKey: 'bdg-azure', // settings: { region, key, voice, style }; voices: [{ name, label, locale, styles }]

  configured() { return this.viaFamily() || !!(this.settings?.key && this.settings?.region); },
  base() { return `https://${encodeURIComponent(this.settings.region)}.tts.speech.microsoft.com/cognitiveservices`; },
  /* With a Voice Voucher there may be no settings yet: the voice is chosen when the list arrives. */
  ensure() { if (!this.settings) this.settings = { voice: '', style: '' }; return this.settings; },
  /* The voice to start with: Sonia's HD (Dragon HD Latest) voice if Azure has it, else Sonia,
     else the first British voice. */
  isHD(name) { return /DragonHD/i.test(name); },
  preferred() {
    return this.voices.find(v => /^en-GB-Sonia\b.*DragonHDLatest/i.test(v.name))
      || this.voices.find(v => v.name === 'en-GB-SoniaNeural')
      || this.voices.find(v => v.locale === 'en-GB') || this.voices[0];
  },

  save(region, key) {
    region = String(region || '').trim().toLowerCase().replace(/\s+/g, '');
    key = String(key || '').trim();
    if (!region || !key) { this.status = 'Enter both the key and the region.'; return Promise.resolve(false); }
    const prev = this.ok ? { settings: this.settings, voices: this.voices } : null;
    this.settings = { region, key, voice: this.settings?.voice || '' };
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
      const fam = this.viaFamily();
      this.ensure();
      const r = await fetch(fam ? `${Family.url()}/azure/voices` : `${this.base()}/voices/list`, { headers: this.auth({ 'Ocp-Apim-Subscription-Key': this.settings.key }) });
      if (fam && !r.ok) throw (await Family.problem(r)) || new Error(`The voice service answered ${r.status}.`);
      if (r.status === 401 || r.status === 403) throw new Error('Azure didn’t accept that key for that region.');
      if (!r.ok) throw new Error(`Azure answered ${r.status}.`);
      const list = await r.json();
      this.voices = list
        .filter(v => /^en-/.test(v.Locale) && /neural/i.test(v.ShortName))
        .map(v => ({ name: v.ShortName, locale: v.Locale, styles: v.StyleList || [], label: `${v.LocalName || v.DisplayName} (${v.Locale}, ${v.Gender === 'Female' ? 'F' : v.Gender === 'Male' ? 'M' : '–'})` }))
        .sort((a, b) => (b.locale === 'en-GB') - (a.locale === 'en-GB') || a.locale.localeCompare(b.locale) || a.label.localeCompare(b.label));
      // On someone else's voices (a family pass), only the HD voices: the best-sounding ones,
      // and a shorter list to choose from. Your own key still lists them all. (All of them
      // if Azure has no HD voices in that region.)
      const hd = this.voices.filter(v => AzureVoice.isHD(v.name));
      if (fam && hd.length) this.voices = hd;
      if (!this.voices.some(v => v.name === this.settings.voice)) this.settings.voice = this.preferred()?.name;
      this.ok = true;
      this.failedAt = 0;
      this.told = false;
      this.status = fam ? `Connected with ${Family.isOwner() ? "your own code" : "your Voice Voucher"} (${this.voices.length} English voices)` : `Connected (${this.settings.region}, ${this.voices.length} English voices)`;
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

  /* Get the audio for one piece of text. */
  fetchAudio(text) {
    this.ensure();
    const fam = this.viaFamily();
    const key = `${this.settings.voice}|${this.settings.style || ''}|${Speech.rate}|${text}`;
    return this.cached(key, signal => fetch(fam ? `${Family.url()}/azure/speak` : `${this.base()}/v1`, {
      signal,
      method: 'POST',
      headers: {
        ...this.auth({ 'Ocp-Apim-Subscription-Key': this.settings.key, 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3' }),
        'Content-Type': 'application/ssml+xml',
      },
      body: this.ssml(text),
    }), r => r.status === 401 || r.status === 403 ? 'The key was refused.' : r.status === 429 ? 'Too many requests (free tier limit?).' : 'Azure answered ' + r.status + '.');
  },
});

/* The cloud voices, for Speech (js/common.js) to pick from. */
const CLOUD_VOICES = [AzureVoice];
