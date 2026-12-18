/*
 * Shake-to-roll detection for phones and tablets (DeviceMotionEvent).
 *
 * Detects a brisk back-and-forth shake (2 acceleration peaks within WINDOW ms)
 * while ignoring single knocks/taps, screen wakeups, and gentle hand movement.
 * Gentle motion still nudges the waiting 3D dice via onMove (Dice3D.jostle).
 *
 * Laptops without motion sensors never report real acceleration readings, so
 * Shake stays quiet and shows no extra buttons on desktop.
 * iOS Safari / Home Screen PWAs require a user tap to call
 * DeviceMotionEvent.requestPermission() once per page load. Chrome 158+ also
 * exposes DeviceMotionEvent.requestPermission(), so we check
 * navigator.permissions.query({ name: 'accelerometer' }) to tell pre-granted
 * Chrome apart from iOS Safari (where querying 'accelerometer' rejects).
 */
const Shake = {
  THRESHOLD: 11.5,   // m/s² gravity-free linear acceleration magnitude
  JOSTLE_MIN: 3.0,   // m/s² gentle motion threshold for live 3D dice wobble
  PEAK_GAP: 95,      // ms minimum gap between counted peaks (1 impact = 1 peak)
  WINDOW: 700,       // ms sliding window for peaks
  PEAKS_NEEDED: 2,   // 1 brisk out-and-back shake
  ARM_MS: 400,       // ms grace period when entering a roll screen
  COOLDOWN_MS: 1200, // ms minimum gap after triggering a roll

  supported: false,
  permission: 'unknown', // 'unknown' | 'prompt' | 'granted' | 'denied' | 'none'
  _wantProbe: false,
  armed: false,
  armedAt: 0,
  cooldownUntil: 0,
  peaks: [],
  grav: null,
  hasLinear: false,
  listening: false,
  probing: false,
  onRoll: null,
  onMove: null,
  onPeak: null,
  onState: null,

  pref() {
    const key = 'bdg-shake';
    if (typeof LOCAL_MODE !== 'undefined' && LOCAL_MODE) {
      try {
        const v = sessionStorage.getItem(key);
        return v == null ? true : !!JSON.parse(v);
      } catch { return true; }
    }
    return !!store.get(key, true);
  },

  setPref(on) {
    const key = 'bdg-shake';
    const val = !!on;
    if (typeof LOCAL_MODE !== 'undefined' && LOCAL_MODE) {
      try { sessionStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
      return;
    }
    store.set(key, val);
  },

  hasApi() {
    return window.isSecureContext !== false && typeof window.DeviceMotionEvent !== 'undefined';
  },

  isTouch() {
    return (navigator.maxTouchPoints || 0) > 0 || !!window.matchMedia?.('(pointer: coarse)').matches;
  },

  checkPermission() {
    if (!this.hasApi()) { this.permission = 'none'; return; }
    if (typeof window.DeviceMotionEvent.requestPermission !== 'function') {
      this.permission = 'granted';
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'accelerometer' }).then(st => {
        if (this.permission !== 'unknown') return; // user already tapped enable
        if (st.state === 'granted') {
          this.permission = 'granted';
          if (this._wantProbe) this.probe();
          this.sync();
          this.onState?.();
        } else if (st.state === 'prompt') {
          this.permission = this.isTouch() ? 'prompt' : 'none';
          this.onState?.();
        } else {
          this.permission = this.isTouch() ? 'denied' : 'none';
          this.onState?.();
        }
      }).catch(() => {
        // iOS/iPadOS Safari rejects 'accelerometer' in permissions.query and requires a user tap.
        if (this.permission !== 'unknown') return;
        this.permission = 'prompt';
        this.onState?.();
      });
    } else {
      this.permission = 'prompt';
    }
  },

  active() {
    if (!this.hasApi() || !this.pref()) return false;
    return this.permission === 'granted' && this.supported;
  },

  uiMode() {
    if (!this.hasApi()) return 'none';
    if (this.permission === 'denied') return 'denied';
    if (this.permission === 'prompt') return 'enable';
    if (this.permission === 'granted' && this.supported) return this.pref() ? 'on' : 'enable';
    return 'none';
  },

  finite3(v) {
    return !!(v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
  },

  hasRealReading(e) {
    const g = e?.accelerationIncludingGravity;
    if (this.finite3(g) && Math.hypot(g.x, g.y, g.z) > 0.5) return true;
    const a = e?.acceleration;
    if (this.finite3(a) && Math.hypot(a.x, a.y, a.z) > 0.5) return true;
    return false;
  },

  /* Gravity-free linear acceleration, with a time-aware high-pass fallback for
     devices that only populate accelerationIncludingGravity. */
  linear(e) {
    const g = e?.accelerationIncludingGravity;
    const a = e?.acceleration;
    const okG = this.finite3(g);
    const okA = this.finite3(a);
    const nowPerf = performance.now();
    let hp = null;
    if (okG) {
      if (!this.grav || nowPerf - this.grav.t > 1000) {
        // First sample (or long gap): initialise gravity baseline with zero spike.
        this.grav = { x: g.x, y: g.y, z: g.z, t: nowPerf };
        hp = { x: 0, y: 0, z: 0 };
      } else {
        const dt = Math.max(1, Math.min(200, nowPerf - this.grav.t));
        const alpha = dt / (180 + dt);
        this.grav.x += alpha * (g.x - this.grav.x);
        this.grav.y += alpha * (g.y - this.grav.y);
        this.grav.z += alpha * (g.z - this.grav.z);
        this.grav.t = nowPerf;
        hp = { x: g.x - this.grav.x, y: g.y - this.grav.y, z: g.z - this.grav.z };
      }
    }
    if (okA && Math.hypot(a.x, a.y, a.z) > 0.001) this.hasLinear = true;
    if (okA && (this.hasLinear || !okG)) return { x: a.x, y: a.y, z: a.z };
    return hp;
  },

  init({ onRoll, onMove, onPeak, onState } = {}) {
    this.onRoll = onRoll || null;
    this.onMove = onMove || null;
    this.onPeak = onPeak || null;
    this.onState = onState || null;
    if (!this._inited) {
      this._inited = true;
      this._onMotion = e => this.onMotion(e);
      this._onProbe = e => this.onProbe(e);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.peaks = [];
          this.grav = null;
        } else if (this.armed) {
          this.armedAt = Math.max(this.armedAt, Date.now() + this.ARM_MS);
        }
      });
    }
    this.checkPermission();
  },

  probe() {
    this._wantProbe = true;
    if (!this.hasApi() || this.permission !== 'granted' || this.supported || this.probing || this.listening) return;
    this.probing = true;
    window.addEventListener('devicemotion', this._onProbe);
  },

  onProbe(e) {
    if (!this.hasRealReading(e)) return;
    this.supported = true;
    this.stopProbe();
    this.sync();
    this.onState?.();
  },

  stopProbe() {
    this._wantProbe = false;
    if (!this.probing) return;
    this.probing = false;
    window.removeEventListener('devicemotion', this._onProbe);
  },

  arm() {
    if (this.armed) return;
    this.armed = true;
    this.armedAt = Date.now() + this.ARM_MS;
    this.peaks = [];
    this.grav = null;
    this.sync();
  },

  disarm() {
    this.armed = false;
    this.peaks = [];
    this.sync();
  },

  stop() {
    this.disarm();
    this.stopProbe();
  },

  sync() {
    const want = !!(this.armed && this.hasApi() && this.pref() && this.permission === 'granted');
    if (want && !this.listening) {
      this.stopProbe();
      this.listening = true;
      window.addEventListener('devicemotion', this._onMotion);
    } else if (!want && this.listening) {
      this.listening = false;
      window.removeEventListener('devicemotion', this._onMotion);
    }
  },

  async enable() {
    if (!this.hasApi()) return 'unsupported';
    if (this.permission !== 'granted' && typeof window.DeviceMotionEvent.requestPermission === 'function') {
      let res = 'denied';
      try {
        // Call synchronously inside the click handler before awaiting (iOS requirement).
        const req = window.DeviceMotionEvent.requestPermission();
        res = await req;
      } catch {
        res = 'denied';
      }
      if (res === 'granted') {
        this.permission = 'granted';
        this.supported = true;
        this.setPref(true);
        this.peaks = [];
        this.grav = null;
        this.armedAt = Date.now() + 200;
        this.sync();
        this.onState?.();
        return 'granted';
      }
      this.permission = 'denied';
      this.sync();
      this.onState?.();
      return 'denied';
    }
    this.setPref(true);
    this.peaks = [];
    this.grav = null;
    this.armedAt = Date.now() + 200;
    this.sync();
    this.onState?.();
    return 'granted';
  },

  disable() {
    this.setPref(false);
    this.peaks = [];
    this.sync();
    this.onState?.();
  },

  onMotion(e) {
    if (!this.armed || document.visibilityState === 'hidden') return;
    if (document.getElementById('installHelp') || document.getElementById('dialog') || document.getElementById('rulesOverlay')) return;
    if (!this.supported && this.hasRealReading(e)) {
      this.supported = true;
      this.stopProbe();
      this.onState?.();
    }
    const v = this.linear(e);
    if (!v) return;
    const mag = Math.hypot(v.x, v.y, v.z);
    const now = Date.now();
    if (now < this.armedAt || now < this.cooldownUntil) return;
    if (mag >= this.JOSTLE_MIN) this.onMove?.(v.x, v.y, v.z, mag);
    if (mag < this.THRESHOLD) return;
    this.peaks = this.peaks.filter(t => now - t <= this.WINDOW);
    if (this.peaks.length && now - this.peaks[this.peaks.length - 1] < this.PEAK_GAP) return;
    this.peaks.push(now);
    if (this.peaks.length >= this.PEAKS_NEEDED) {
      this.peaks = [];
      this.cooldownUntil = now + this.COOLDOWN_MS;
      this.disarm();
      this.onRoll?.();
    } else {
      this.onPeak?.(mag);
    }
  },
};
