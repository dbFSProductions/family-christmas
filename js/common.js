/* Shared helpers used by both the TV (host) and the players. */

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode etc. */ } },
};

const PARAMS = new URLSearchParams(location.search);
const LOCAL_MODE = PARAMS.has('local'); // same-browser testing without the internet

/* Answer button styles: colour + shape + letter, so nobody needs to read to answer. */
const ANSWER_STYLES = [
  { color: '#d32f2f', text: '#fff', sym: '▲', letter: 'A', name: 'Red' },
  { color: '#1565c0', text: '#fff', sym: '◆', letter: 'B', name: 'Blue' },
  { color: '#2e7d32', text: '#fff', sym: '●', letter: 'C', name: 'Green' },
  { color: '#f9a825', text: '#1a1a1a', sym: '■', letter: 'D', name: 'Yellow' },
  { color: '#6a1b9a', text: '#fff', sym: '★', letter: 'E', name: 'Purple' },
  { color: '#e65100', text: '#fff', sym: '✚', letter: 'F', name: 'Orange' },
  { color: '#00838f', text: '#fff', sym: '♥', letter: 'G', name: 'Teal' },
  { color: '#ad1457', text: '#fff', sym: '♣', letter: 'H', name: 'Pink' },
];

/* Player tokens (like board game pieces). */
const TOKENS = [
  { emoji: '🎅', color: '#e53935' },
  { emoji: '⛄', color: '#29b6f6' },
  { emoji: '🦌', color: '#8d6e63' },
  { emoji: '🎄', color: '#43a047' },
  { emoji: '⭐', color: '#fbc02d' },
  { emoji: '🔔', color: '#ff7043' },
  { emoji: '🎁', color: '#ab47bc' },
  { emoji: '🍪', color: '#c08552' },
];

function tokenHtml(p) {
  const t = TOKENS[p.token % TOKENS.length];
  return `<span class="token" style="background:${t.color}" title="${esc(p.name)}">${t.emoji}</span>`;
}

/* Text-to-speech, preferring a British voice. */
const Speech = {
  mode: 'question', // 'off' | 'question' | 'all'
  voice: null,
  init() {
    if (!('speechSynthesis' in window)) { this.mode = 'off'; return; }
    const pick = () => {
      const voices = speechSynthesis.getVoices();
      this.voice =
        voices.find(v => v.lang === 'en-GB' && /natural|neural|online/i.test(v.name)) ||
        voices.find(v => v.lang === 'en-GB' && /female|libby|sonia|serena|kate|martha|google uk english female/i.test(v.name)) ||
        voices.find(v => v.lang === 'en-GB') ||
        voices.find(v => v.lang && v.lang.startsWith('en')) || null;
    };
    pick();
    speechSynthesis.onvoiceschanged = pick;
  },
  say(text, { force = false } = {}) {
    if (!('speechSynthesis' in window)) return;
    if (this.mode === 'off' && !force) return;
    speechSynthesis.cancel();
    // Chrome's best voices tend to stop part-way through long speech (~15s),
    // so read it out a sentence at a time. The browser queues them in order.
    for (const chunk of this.chunks(text)) {
      const u = new SpeechSynthesisUtterance(chunk);
      if (this.voice) u.voice = this.voice;
      u.lang = this.voice?.lang || 'en-GB';
      u.rate = 0.92;
      speechSynthesis.speak(u);
    }
  },
  /* Split at "..." pauses and sentence ends (but not after "Dr." or "Mrs."). */
  chunks(text) {
    // (No lookbehind in this regex: older iPhones can't parse it.)
    return String(text)
      .replace(/([a-z0-9)]{3}[.!?]|[!?])\s+(?=[A-Z0-9"“'])/g, '$1\n')
      .split(/\n|\s*\.\.\.\s*/)
      .map(t => t.trim()).filter(Boolean);
  },
  stop() { if ('speechSynthesis' in window) speechSynthesis.cancel(); },
  /* Read a question, plus the options if the mode says so. */
  question(text, options, labels) {
    if (this.mode === 'off') return;
    let s = text;
    if (this.mode === 'all' && options) {
      s += ' ... ' + options.map((o, i) => `${labels ? labels[i] : ANSWER_STYLES[i].name}: ${o}.`).join(' ... ');
    }
    this.say(s);
  },
};

/* Keep the screen awake (stops phones locking mid-game). */
const Awake = {
  lock: null,
  async request() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        this.lock = await navigator.wakeLock.request('screen');
      }
    } catch { /* not supported / not allowed */ }
  },
  init() {
    this.request();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.request(); });
    document.addEventListener('click', () => { if (!this.lock || this.lock.released) this.request(); }, { passive: true });
  },
};

function makeId(len = 10) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function makeCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L, O — easy to read aloud
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function cleanName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16); }

function plural(n, word, pl) { return `${n} ${n === 1 ? word : (pl || word + 's')}`; }

function listNames(names) {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}
