/*
 * ElevenLabs voices for reading questions aloud on the TV (optional, just for fun).
 *
 * Works like the Azure option (js/azure.js): the ElevenLabs API key is typed into
 * the TV page once and kept ONLY in that laptop's browser storage. It is never in
 * the code, never on GitHub, and never sent to the phones. The TV laptop sends each
 * bit of text to ElevenLabs and plays the audio it gets back. If ElevenLabs can't
 * be reached (or the month's free allowance runs out), the laptop's own voice
 * takes over, so the game never goes silent.
 */
const ELEVEN_API = 'https://api.elevenlabs.io/v1';
// Eleven v4 Turbo: it reads years properly (the older Flash model didn't, and the quiz
// is full of years) at half the price per character of v4 or Multilingual v2.
// Eleven v4 has no speed setting, so none is sent. The Worker uses the same model.
const ELEVEN_MODEL = 'eleven_v4_turbo';
// "Mood" is an ElevenLabs audio tag: a stage direction in square brackets that the voice
// acts out rather than reads. It's added only to what goes to ElevenLabs, never to the
// Azure or laptop voices. (Eleven v4 hardly changes with "stability", so that stays at 0.5.)
// The ids are the old ones, so a mood chosen before is kept. The list shows the tag
// without its brackets. A TV that hasn't chosen one starts on "calmly".
const ELEVEN_MOODS = [
  { id: '', label: 'Normal (no tag)', tag: '' },
  { id: 'calm', label: 'calmly', tag: '[calmly]' },
  { id: 'lively', label: 'excited', tag: '[excited]' },
  { id: 'wild', label: 'shouting excitedly', tag: '[shouting excitedly]' },
];
const ELEVEN_DEFAULT_MOOD = 'calm';
// The voice a TV starts with, if the account has it (otherwise the first British one).
const ELEVEN_DEFAULT_VOICE = /\barcher\b/i;   // matched against the voice's name
const ELEVEN_STABILITY = 0.5;

const ElevenVoice = cloudVoice('ElevenLabs', 'eleven', {
  storeKey: 'bdg-eleven', // settings: { key, voice, mood }; voices: [{ name (the voice id), label, preview }]

  configured() { return this.viaFamily() || !!this.settings?.key; },
  ensure() { if (!this.settings) this.settings = { key: '', voice: '', mood: ELEVEN_DEFAULT_MOOD }; return this.settings; },
  /* Archer, if this account has that voice. */
  preferred() { return this.voices.find(v => ELEVEN_DEFAULT_VOICE.test(v.label.split(' (')[0])) || this.voices[0]; },

  /* No "...": ElevenLabs reads it as a hesitation and can make an "err" or "aoah" noise.
     Plain punctuation instead, where a piece has no ending of its own: a comma if the
     next piece carries on the sentence ("Is it... number one" → "Is it, number one"),
     otherwise a full stop. */
  join(chunks) {
    return chunks.map((c, i) => {
      if (/[.!?,;:]["”’')]*$/.test(c)) return c;
      const next = chunks[i + 1];
      return c + (next && /^[a-z]/.test(next) ? ',' : '.');
    }).join(' ');
  },

  save(key) {
    key = String(key || '').trim();
    if (!key) { this.status = 'Enter the API key.'; return Promise.resolve(false); }
    const prev = this.ok ? { settings: this.settings, voices: this.voices } : null;
    this.settings = { key, voice: this.settings?.voice || '', mood: this.settings ? this.settings.mood || '' : ELEVEN_DEFAULT_MOOD };
    store.set(this.storeKey, this.settings);
    return this.loadVoices().then(ok => {
      if (ok) this.clearCache();
      // A key that doesn't work mustn't replace one that did.
      if (!ok && prev) {
        Object.assign(this, { settings: prev.settings, voices: prev.voices, ok: true, failedAt: 0 });
        store.set(this.storeKey, this.settings);
        this.status += ' Still using your old key.';
        Host.update?.();
      }
      return ok;
    });
  },

  forget() {
    this.stop();
    this.settings = null;
    this.voices = [];
    this.ok = false;
    this.status = '';
    this.clearCache();
    try { localStorage.removeItem(this.storeKey); } catch { /* ignore */ }
  },

  setVoice(id) {
    this.settings.voice = id;
    store.set(this.storeKey, this.settings);
  },
  setMood(mood) {
    this.settings.mood = mood;
    store.set(this.storeKey, this.settings);
  },
  mood() { return ELEVEN_MOODS.find(m => m.id === (this.settings?.mood || '')) || ELEVEN_MOODS[0]; },

  /* What went wrong, in words, from an ElevenLabs error answer. */
  async problem(r) {
    let why = '', said = '';
    try {
      const d = (await r.clone().json())?.detail;
      why = d?.status || '';
      said = String(d?.message || (Array.isArray(d) && d[0]?.msg) || '').slice(0, 160);
    } catch { /* not JSON */ }
    if (why === 'quota_exceeded') return 'This month’s ElevenLabs allowance has run out.';
    if (why === 'missing_permissions') return 'That key isn’t allowed to do this: in ElevenLabs, let it use Text to Speech and read Voices.';
    if (why === 'detected_unusual_activity') return 'ElevenLabs has paused free use on this account.';
    if (r.status === 401 || r.status === 403) return 'ElevenLabs didn’t accept that key.';
    if (r.status === 429) return 'Too many requests at once.';
    // Anything else (such as a setting the model doesn't accept): show ElevenLabs' own reason.
    return `ElevenLabs answered ${r.status}${said ? `: ${said}` : '.'}`;
  },

  /* Fetch the list of voices. This also checks the key works. */
  async loadVoices() {
    this.status = 'Checking your ElevenLabs key…';
    Host.update?.();
    try {
      const fam = this.viaFamily();
      this.ensure();
      const r = await fetch(fam ? `${Family.url()}/eleven/voices` : `${ELEVEN_API}/voices`, { headers: this.auth({ 'xi-api-key': this.settings.key }) });
      if (!r.ok) throw (fam && await Family.problem(r)) || new Error(await this.problem(r));
      const list = (await r.json()).voices || [];
      const british = v => /brit|english|uk/i.test(v.labels?.accent || '');
      this.voices = list.map(v => {
        const l = v.labels || {};
        const g = /^f/i.test(l.gender || '') ? 'F' : /^m/i.test(l.gender || '') ? 'M' : '';
        const about = [l.accent, g, l.description || l.descriptive || l.use_case].filter(Boolean).join(', ');
        return { name: v.voice_id, label: about ? `${v.name} (${about})` : v.name, preview: v.preview_url || '', british: british(v) };
      }).sort((a, b) => b.british - a.british || a.label.localeCompare(b.label));
      if (!this.voices.some(v => v.name === this.settings.voice)) this.settings.voice = this.preferred()?.name || '';
      store.set(this.storeKey, this.settings);
      if (!this.voices.length) throw new Error('This ElevenLabs account has no voices.');
      this.ok = true;
      this.failedAt = 0;
      this.told = false;
      this.status = fam ? `Connected with ${Family.isOwner() ? "your own code" : "your Voice Voucher"} (${this.voices.length} voices)` : `Connected (${this.voices.length} voices)`;
    } catch (e) {
      this.ok = false;
      this.failedAt = Date.now();
      this.status = e instanceof TypeError ? 'Couldn’t reach ElevenLabs. Check the internet connection.' : e.message;
    }
    Host.update?.();
    return this.ok;
  },

  fetchAudio(line) {
    this.ensure();
    const { tag } = this.mood();
    const text = tag && line.trim() ? `${tag} ${line}` : line; // never a tag on its own
    const key = `${this.settings.voice}|${ELEVEN_MODEL}|${ELEVEN_STABILITY}|${text}`;
    // With a family pass the Worker adds the key and the model; it just needs the words.
    // No speed: Eleven v4 has none, so ElevenLabs always speaks at its own pace.
    if (this.viaFamily()) {
      const url = `${Family.url()}/eleven/speak/${encodeURIComponent(this.settings.voice)}`;
      const req = {   // put together now, in case the voice is changed before it's sent (see Azure's)
        method: 'POST',
        headers: { ...Family.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, stability: ELEVEN_STABILITY }),
      };
      return this.cached(key, signal => fetch(url, { ...req, signal }), r => this.problem(r));
    }
    const url = `${ELEVEN_API}/text-to-speech/${encodeURIComponent(this.settings.voice)}`;
    const req = {
      method: 'POST',
      headers: { 'xi-api-key': this.settings.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: ELEVEN_MODEL,
        voice_settings: { stability: ELEVEN_STABILITY, similarity_boost: 0.75 },
      }),
    };
    return this.cached(key, signal => fetch(url, { ...req, signal }), r => this.problem(r));
  },

  /* ◀ ▶ auditions: play the voice's own free sample clip rather than spend the
     allowance. Returns false if it has none, so the caller can read a sample instead. */
  preview() {
    const url = this.voices.find(v => v.name === this.settings?.voice)?.preview;
    if (!url) return false;
    Speech.stop();
    const gen = this.gen;
    this.playing = true;
    this.play(url, () => { if (gen === this.gen) this.playing = false; }, () => { if (gen === this.gen) this.playing = false; });
    return true;
  },
});
CLOUD_VOICES.push(ElevenVoice);
