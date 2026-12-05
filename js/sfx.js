/*
 * Comical sound effects, made on the spot with the Web Audio API (no sound files).
 * Used by Snakes & Questions: a step, a ladder (slide whistle up), a snake (slide
 * whistle down), being sent back to the start (boing!), the dice, and a right
 * (jingle) or wrong (sad trombone) answer.
 */
const Sfx = {
  ctx: null,
  log: [],      // what was played, for the tests
  volume: 0.55, // overall loudness of the sound effects (1 = full)

  ac() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { this.ctx = new C(); } catch { return null; }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.out.connect(this.ctx.destination);
      // Browsers keep sound off until the page is clicked; any click turns it on.
      const wake = () => this.ctx.state === 'suspended' && this.ctx.resume().catch(() => {});
      document.addEventListener('pointerdown', wake, true);
      document.addEventListener('keydown', wake, true);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  },

  /* One note: frequency glides from f0 to f1, with optional wobble (vibrato). */
  tone({ type = 'sine', f0, f1 = f0, at = 0, dur, vol = 0.3, vib = 0, vibRate = 6, filter = 0 }) {
    const c = this.ac();
    if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    if (vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = vibRate;
      lg.gain.value = vib;
      l.connect(lg).connect(o.frequency);
      l.start(t); l.stop(t + dur + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.setValueAtTime(vol, t + Math.max(0.02, dur - 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o.connect(g);
    if (filter) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; node = g.connect(f); }
    node.connect(this.out);
    o.start(t); o.stop(t + dur + 0.05);
  },

  /* A short burst of noise (a rattle or a hiss). */
  noise({ at = 0, dur = 0.03, vol = 0.3, freq = 3000, q = 1, type = 'bandpass' }) {
    const c = this.ac();
    if (!c) return;
    const t = c.currentTime + at;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.value = vol;
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
  },

  play(name, ...args) {
    this.log.push(name);
    try { this[name](...args); } catch (e) { console.warn('sound failed', e); }
  },

  /* A piece hops one square: a bouncy "bip", higher on every other step. */
  step(n = 0) {
    const f = n % 2 ? 620 : 520;
    this.tone({ type: 'triangle', f0: f, f1: f * 1.9, dur: 0.09, vol: 0.45 });
  },

  /* Up a ladder: a slide whistle swooping up, then a "ding!". */
  ladder() {
    this.tone({ f0: 330, f1: 1500, dur: 0.95, vol: 0.3, vib: 18, vibRate: 7 });
    this.tone({ type: 'triangle', f0: 1568, dur: 0.35, at: 0.95, vol: 0.3 });
    this.tone({ type: 'triangle', f0: 2093, dur: 0.5, at: 1.05, vol: 0.22 });
  },

  /* Down a snake: a hiss, then a slide whistle falling all the way down. */
  snake() {
    this.noise({ dur: 0.45, vol: 0.25, freq: 6000, type: 'highpass' });
    this.tone({ f0: 1400, f1: 140, at: 0.3, dur: 1.15, vol: 0.32, vib: 30, vibRate: 9 });
  },

  /* Sent back to the start: a "bonk", then a wobbly cartoon spring "boi-oi-oing". */
  bump() {
    this.tone({ type: 'triangle', f0: 260, f1: 70, dur: 0.16, vol: 0.4 });
    this.noise({ dur: 0.06, vol: 0.4, freq: 900 });
    this.tone({ f0: 180, f1: 110, at: 0.12, dur: 0.9, vol: 0.32, vib: 70, vibRate: 16 });
  },

  /* The dice rattling in a cup, then landing with a clack. */
  dice(ms = 1000) {
    const s = ms / 1000;
    for (let t = 0; t < s - 0.12; t += 0.05 + Math.random() * 0.05) {
      this.noise({ at: t, dur: 0.025, vol: 0.6, freq: 2500 + Math.random() * 2500, q: 3 });
    }
    this.noise({ at: s - 0.05, dur: 0.05, vol: 0.9, freq: 1800, q: 2 });
    this.tone({ type: 'square', f0: 900, f1: 500, at: s - 0.05, dur: 0.05, vol: 0.12 });
  },

  /* A right answer: a cheery "ta-da-da-DAA!". */
  right() {
    [523, 659, 784].forEach((f, i) => this.tone({ type: 'square', f0: f, at: i * 0.1, dur: 0.1, vol: 0.3, filter: 3000 }));
    this.tone({ type: 'square', f0: 1047, at: 0.3, dur: 0.5, vol: 0.32, vib: 12, vibRate: 7, filter: 3000 });
  },

  /* A wrong answer: the sad trombone, "wah wah wah waaaah". */
  wrong() {
    const notes = [[311, 0, 0.36], [294, 0.4, 0.36], [277, 0.8, 0.36], [262, 1.2, 1.1]];
    for (const [f, at, dur] of notes) {
      this.tone({ type: 'sawtooth', f0: f, f1: at > 1 ? f * 0.94 : f, at, dur, vol: 0.4, filter: 1100, vib: at > 1 ? 9 : 0, vibRate: 5 });
    }
  },
};
