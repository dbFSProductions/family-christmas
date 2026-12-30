/* Shared helpers used by both the TV (host) and the players. */

/* Shown small on the TV and phones, so you can tell when GitHub Pages has the new
   version (reload the page if it still shows the old one).
   Leave it as 'dev', and every ?v= in index.html and 3d-test.html as ?v=dev: when a
   change is merged, GitHub puts the next number in by itself before publishing
   (tools/stamp-version.js, .github/workflows/publish.yml). */
const APP_VERSION = 'dev';
const versionHtml = () => `<div class="ver">${APP_VERSION}</div>`;

const $ = (sel, root = document) => root.querySelector(sel);

/* A dice face as a picture (n = null shows a blank, ready-to-roll face). */
function dieSvg(n) {
  const P = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[26, 26], [50, 50], [74, 74]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]] }[n] || [];
  return `<svg viewBox="0 0 100 100" class="die-svg"><rect x="4" y="4" width="92" height="92" rx="18" fill="#fff" stroke="#c9c9c9" stroke-width="3"/>
    ${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#1a1a1a"/>`).join('')}${n ? '' : '<text x="50" y="66" text-anchor="middle" font-size="46" font-weight="900" fill="#bbb">?</text>'}</svg>`;
}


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

/* What has been asked before, kept between games as a list in the order it was asked.
   When everything has been asked, the list isn't wiped (last night's questions could come
   straight back): only the half asked longest ago can come round again. */
const Asked = {
  /* Which of these can be asked now: the ones not asked yet or, if none are left, the
     half asked longest ago. */
  next(can, used) {
    const fresh = can.filter(x => !used.includes(x));
    return fresh.length ? fresh : this.oldest(can, used);
  },
  oldest(can, used) {
    const asked = can.filter(x => used.includes(x)).sort((a, b) => used.lastIndexOf(a) - used.lastIndexOf(b));
    return asked.slice(0, Math.ceil(asked.length / 2));
  },
  add(key, x) { store.set(key, [...store.get(key, []).filter(y => y !== x), x]); },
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

/* Player tokens (Three Kings board game pieces: Melchor, Gaspar, Baltasar, Camel, Star, Treasure Chest, Roscón, Lantern). */
const TOKENS = [
  { emoji: '👑', color: '#d9383a' },
  { emoji: '🤴', color: '#1e88e5' },
  { emoji: '👳', color: '#8e24aa' },
  { emoji: '🐪', color: '#d9822b' },
  { emoji: '⭐', color: '#fbc02d' },
  { emoji: '🎁', color: '#2e9e5b' },
  { emoji: '🍩', color: '#e65100' },
  { emoji: '🪔', color: '#00acc1' },
];

function tokenHtml(p) {
  const t = TOKENS[p.token % TOKENS.length];
  return `<span class="token" style="background:${t.color}" title="${esc(p.name)}">${t.emoji}</span>`;
}

/* Text-to-speech. The voices come from the TV laptop's own browser and operating
   system (nothing is downloaded), so the choice differs between Chrome, Edge and
   Safari, and between Mac and Windows. The TV menu lets you pick one; we remember it. */
const Speech = {
  mode: 'question', // 'off' | 'rules' (everything but the questions: you read those yourselves) | 'question' | 'all'
  voice: null,
  voices: [],
  voiceName: '',    // the chosen voice, saved by name ('' = pick automatically)
  rate: 0.92,
  engine: 'browser', // 'browser' (the laptop's own voices) | 'azure' (js/azure.js) | 'eleven' (js/eleven.js)
  init() {
    this.engine = store.get('bdg-engine', 'browser');
    if (!('speechSynthesis' in window)) { this.mode = 'off'; return; }
    this.voiceName = store.get('bdg-voice', '');
    this.rate = store.get('bdg-rate', 0.92);
    if (this.rate === 1.2) this.setRate(1.3); // Game show used to be 1.2 (v16–v20)
    const pick = () => {
      const all = speechSynthesis.getVoices();
      this.voices = all.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'))
        .sort((a, b) => (b.lang === 'en-GB') - (a.lang === 'en-GB') || a.name.localeCompare(b.name));
      this.voice = (this.voiceName && all.find(v => v.name === this.voiceName)) || this.autoVoice(all);
      this.onVoices?.();
    };
    pick();
    speechSynthesis.onvoiceschanged = pick;
  },
  autoVoice(voices) {
    return voices.find(v => v.lang === 'en-GB' && /natural|neural|online|premium|enhanced/i.test(v.name)) ||
      voices.find(v => v.lang === 'en-GB' && /female|libby|sonia|serena|kate|martha|google uk english female/i.test(v.name)) ||
      voices.find(v => v.lang === 'en-GB') ||
      voices.find(v => v.lang && v.lang.startsWith('en')) || null;
  },
  setVoice(name) {
    this.voiceName = name || '';
    store.set('bdg-voice', this.voiceName);
    const all = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
    this.voice = (this.voiceName && all.find(v => v.name === this.voiceName)) || this.autoVoice(all);
  },
  setRate(r) { this.rate = r; store.set('bdg-rate', r); },
  setEngine(e) { this.engine = e; store.set('bdg-engine', e); },
  /* Is anything being read out right now? We keep our own count rather than trust
     speechSynthesis.speaking, which some browsers leave stuck on "true". */
  busy() {
    const browser = this.talking > 0 && Date.now() < this.talkUntil;
    return !!(browser || this.clouds().some(c => c.busy()));
  },
  /* Is speech that started after `since` (a Date.now()) being heard right now? Not while
     a cloud voice is still fetching it. The TV's dice fades out just as the voice starts. */
  speakingSince(since) {
    if (this.saidAt <= since) return false;
    const browser = this.talking > 0 && Date.now() < this.talkUntil;
    return !!(browser || this.clouds().some(c => c.audible()));
  },
  saidAt: 0,
  talking: 0,
  talkUntil: 0,
  sayGen: 0,
  /* say(text, { finish: true }) marks speech that mustn't be cut off (the scores
     after an answer): anything said next waits for it to end. */
  /* text can also be a list of phrases, read with a real pause (gap ms) between them:
     say(['Word 1.', 'Gobbledygook.', 'What does it mean?'], { gap: 900 }). */
  say(text, { force = false, finish = false, gap = 0 } = {}) {
    if (this.mode === 'off' && !force) return;
    clearInterval(this.waitTimer);
    if (this.finishing && !force && this.busy()) {
      // Wait (up to 20 seconds) for the scores to finish, then say this.
      const until = Date.now() + 20000;
      this.waitTimer = setInterval(() => {
        if (this.busy() && Date.now() < until) return;
        clearInterval(this.waitTimer);
        this.finishing = false;
        this.say(text, { finish, gap });
      }, 200);
      return;
    }
    this.finishing = finish;
    this.saidAt = Date.now();
    const phrases = Array.isArray(text) ? text.map(String).filter(t => t.trim()) : null;
    const chunks = phrases ? phrases.flatMap(t => this.chunks(t)) : this.chunks(text);
    this.cancelBrowser();
    const chain = this.cloudChain();
    for (const c of this.clouds()) if (c !== chain[0]) c.stop();
    if (chain.length) {
      // The cloud voices have no length limit, so send each phrase in one go (fewer
      // requests, which matters on the free tiers: Azure allows 20 a minute).
      // If one can't read it (or today's allowance has run out), the next voice in
      // line carries on from the same place, and after them the laptop's own.
      const run = (i, texts) => {
        const cloud = chain[i];
        if (!cloud) {
          if (phrases && gap) return this.browserPhrases(texts.map(t => this.chunks(t)), gap);
          return this.browserSay(texts.flatMap(t => this.chunks(t)));
        }
        cloud.say(texts.map(t => cloud.join(this.chunks(t))), rest => run(i + 1, rest), phrases ? gap : 0, chain[i + 1]?.title || '');
      };
      run(0, phrases || [text]);
      return;
    }
    if (phrases && gap) return this.browserPhrases(phrases.map(t => this.chunks(t)), gap);
    this.browserSay(chunks);
  },
  /* Phrases with a pause between them, on the laptop voice: each phrase waits for the
     one before to end, then the gap. (Not queued all at once, so the gap is real.) */
  browserPhrases(groups, gap) {
    if (!('speechSynthesis' in window) || !groups.length) return;
    const gen = this.sayGen;
    const all = groups.flat().join(' ');
    this.talking = 1;
    this.talkUntil = Date.now() + 2000 + all.length * 90 / this.rate + groups.length * gap;
    const next = i => {
      if (gen !== this.sayGen) return;
      if (i >= groups.length) { this.talking = 0; return; }
      let left = groups[i].length, done = false;
      // If a browser never says the phrase has ended, carry on anyway.
      const safety = setTimeout(() => finish(), 1500 + groups[i].join(' ').length * 90 / this.rate);
      const finish = () => { if (done) return; done = true; clearTimeout(safety); setTimeout(() => next(i + 1), i + 1 < groups.length ? gap : 0); };
      for (const chunk of groups[i]) {
        const u = new SpeechSynthesisUtterance(chunk);
        if (this.voice) u.voice = this.voice;
        u.lang = this.voice?.lang || 'en-GB';
        u.rate = this.rate;
        u.onend = u.onerror = () => { if (--left <= 0) finish(); };
        this.utterances.push(u);
        speechSynthesis.speak(u);
      }
    };
    setTimeout(() => {
      if (gen !== this.sayGen) return;
      try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch { /* ignore */ }
      next(0);
    }, 120);
  },
  /* Call fn once the TV has finished speaking (at least min ms from now, at most max). */
  afterSpeech(fn, { min = 0, max = 25000 } = {}) {
    const t0 = Date.now();
    const timer = setInterval(() => {
      const t = Date.now() - t0;
      if (t < min || (t < max && this.busy() && this.mode !== 'off')) return;
      clearInterval(timer);
      fn();
    }, 200);
    return timer;
  },
  /* Stop the laptop voice. Anything still waiting to be spoken is dropped. */
  cancelBrowser() {
    this.sayGen++;
    this.talking = 0;
    this.utterances = [];
    if (!('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); } catch { /* ignore */ }
  },
  browserSay(chunks) {
    if (!('speechSynthesis' in window) || !chunks.length) return;
    const gen = this.sayGen;
    this.talking = chunks.length;
    // In case a browser never says it has finished: give up waiting after roughly
    // how long it should take to read.
    this.talkUntil = Date.now() + 2000 + chunks.join(' ').length * 90 / this.rate;
    // Some browsers (Firefox, and Chrome now and then) silently drop speech asked
    // for straight after a cancel, so wait a moment first.
    setTimeout(() => {
      if (gen !== this.sayGen) return;
      try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch { /* ignore */ }
      for (const chunk of chunks) {
        const u = new SpeechSynthesisUtterance(chunk);
        if (this.voice) u.voice = this.voice;
        u.lang = this.voice?.lang || 'en-GB';
        u.rate = this.rate;
        u.onend = u.onerror = () => { if (gen === this.sayGen && this.talking > 0) this.talking--; };
        // Keep hold of them: Chrome can throw away unreferenced ones mid-speech,
        // and then never says they've ended.
        this.utterances.push(u);
        speechSynthesis.speak(u);
      }
    }, 120);
  },
  /* Split at "..." pauses and sentence ends (but not after "Dr." or "Mrs."). */
  chunks(text) {
    // (No lookbehind in this regex: older iPhones can't parse it.)
    return String(text)
      .replace(/([a-z0-9)]{3}[.!?]|[!?])\s+(?=[A-Z0-9"“'])/g, '$1\n')
      .split(/\n|\s*\.\.\.\s*/)
      .map(t => t.trim()).filter(Boolean);
  },
  stop() {
    clearInterval(this.waitTimer);
    this.finishing = false;
    this.cancelBrowser();
    for (const c of this.clouds()) c.stop();
  },
  /* The cloud voices to try, in order: the chosen one, then (for ElevenLabs) Azure as
     its stand-in. Empty: the laptop's own voice. */
  cloudChain() {
    const find = e => this.clouds().find(c => c.engine === e);
    const chain = [find(this.engine)];
    if (this.engine === 'eleven') chain.push(find('azure'));
    return chain.filter(c => c && c.usable());
  },
  /* The cloud voices (Azure, ElevenLabs), on the TV page that loads them. */
  clouds() { return typeof CLOUD_VOICES !== 'undefined' ? CLOUD_VOICES : []; },
  /* Does the TV read the questions out? (Not when it's off, or set to everything but the questions.) */
  readsQuestions() { return this.mode === 'question' || this.mode === 'all'; },
  /* Read a question, plus the options if the mode says so. force is for the TV's
     "Read again" button: it reads even in Rules & scores mode (or with speech off). */
  question(text, options, labels, force = false) {
    if (!force && !this.readsQuestions()) return;
    let s = text;
    if (this.mode === 'all' && options) {
      s += ' ... ' + options.map((o, i) => `${labels ? labels[i] : ANSWER_STYLES[i].name}: ${o}.`).join(' ... ');
    }
    this.say(s, { force });
  },
};

/* "Add to Home Screen" help for the players' phones. Opened from the app, the game
   fills the whole screen with no browser bars, like a proper app. */
const InstallHelp = {
  prompt: null, // Android/Chrome's own install offer, if the browser makes one
  init() {
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); this.prompt = e; });
  },
  standalone() {
    return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  },
  device() {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    return 'other';
  },
  buttonHtml() {
    return this.standalone() ? '' : '<button type="button" class="linkbtn" data-install>📲 Put the game on your Home Screen</button>';
  },
  stepsHtml() {
    const ios = `
      <h3>iPhone or iPad</h3>
      <ol>
        <li>Open this page in <b>Safari</b>. (In another app, use its “Open in Safari” option first.)</li>
        <li>Tap the <b>Share</b> button <span class="kbd">⬆︎</span>: at the bottom of the screen on an iPhone, at the top on an iPad. If you can't see it, tap <span class="kbd">⋯</span> first.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b> <span class="kbd">⊞</span>.</li>
        <li>Tap <b>Add</b>. A 👑 <b>Three Kings</b> icon appears on your Home Screen.</li>
        <li>Close Safari and open the game from the new icon. Type your name and the TV's code once more: the app doesn't share Safari's memory.</li>
      </ol>`;
    const android = `
      <h3>Android</h3>
      <ol>
        <li>Open this page in <b>Chrome</b>.</li>
        <li>Tap the <b>⋮</b> menu at the top right.</li>
        <li>Tap <b>Add to Home screen</b> (some phones say <b>Install app</b>), then <b>Add</b> or <b>Install</b>.</li>
        <li>Open the game from the new 👑 <b>Three Kings Games</b> icon.</li>
      </ol>`;
    const d = this.device();
    return `
      <div class="install-box" role="dialog" aria-label="Put the game on your Home Screen">
        <h2>📲 Put the game on your Home Screen</h2>
        <p>It then opens full screen like an app, without the browser's address bar, and you can find it again in one tap.</p>
        ${this.prompt ? '<button type="button" class="pbig" data-install-now>Install it now</button>' : ''}
        ${d === 'android' ? android + ios : d === 'ios' ? ios + android : ios + android}
        <button type="button" class="pbig blue" data-install-close>Done</button>
      </div>`;
  },
  open() {
    this.close();
    const el = document.createElement('div');
    el.id = 'installHelp';
    el.className = 'install-overlay';
    el.innerHTML = this.stepsHtml();
    el.addEventListener('click', async e => {
      if (e.target === el || e.target.closest('[data-install-close]')) return this.close();
      if (e.target.closest('[data-install-now]') && this.prompt) {
        this.prompt.prompt();
        await this.prompt.userChoice.catch(() => null);
        this.prompt = null;
        this.close();
      }
    });
    document.body.appendChild(el);
  },
  close() { document.getElementById('installHelp')?.remove(); },
};
document.addEventListener('click', e => { if (e.target.closest('[data-install]')) InstallHelp.open(); });

/* In-page "Are you sure?" boxes. The browser's own confirm()/alert() boxes knock
   Firefox (and some TVs) out of full screen, and can swallow the click. */
const Dialog = {
  // opts.guide: a longer message, with its line breaks kept (e.g. step-by-step help).
  open(message, buttons, opts = {}) {
    return new Promise(resolve => {
      document.getElementById('dialog')?.remove();
      const el = document.createElement('div');
      el.id = 'dialog';
      el.className = 'dialog-overlay';
      el.innerHTML = `<div class="dialog-box ${opts.guide ? 'dialog-guide' : ''}" role="alertdialog" aria-modal="true">
          <div class="dialog-msg">${esc(message)}</div>
          <div class="dialog-btns">${buttons.map((b, i) => `<button class="btn ${b.style || ''}" data-dlg="${i}">${esc(b.label)}</button>`).join('')}</div>
        </div>`;
      const done = v => { el.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(buttons.find(b => b.cancel)?.value ?? false); }
        // Enter on a focused button (e.g. Cancel) presses that button, not the main one.
        if (e.key === 'Enter' && !e.target.closest?.('[data-dlg]')) { e.preventDefault(); e.stopPropagation(); done(buttons.find(b => b.primary)?.value ?? true); }
      };
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-dlg]');
        if (b) done(buttons[+b.dataset.dlg].value);
      });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(el);
      el.querySelector('.btn.primary')?.focus();
    });
  },
  confirm(message, yes = 'Yes', no = 'Cancel') {
    return this.open(message, [{ label: no, value: false, cancel: true }, { label: yes, value: true, style: 'primary', primary: true }]);
  },
  alert(message, opts) { return this.open(message, [{ label: 'OK', value: true, style: 'primary', primary: true, cancel: true }], opts); },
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

/* Catch-up (beta test: some questions were too hard for some). Everyone starts on the
   medium questions (which have easy ones mixed in: see triviaDraw). Two wrong in a row
   and they get only easy ones; two right in a row and they go back up. Two right in a
   row on medium brings the hard ones, always with four answers to pick from, until they
   get one wrong. A 🌱 young player (young = true) starts on easy and climbs no higher
   than medium. Kept for one game: g.form[who]. "who" is a player, or 'room' in a quiz
   where everyone answers the same question. */
const Catchup = {
  LEVELS: ['hard', 'medium', 'easy'],
  WRONG: 2,    // wrong answers in a row before the questions go down a level (from hard, 1)
  RIGHT: 2,    // right answers in a row before they go up a level
  // A young player's form is kept apart from their ordinary form, so ticking or
  // unticking 🌱 mid-game starts afresh at that setting's own level.
  key(who, young) { return young ? `young:${who}` : who; },
  level(g, who, young = false) {
    const f = g.form?.[this.key(who, young)];
    return this.LEVELS[f ? f.down : young ? 2 : 1];
  },
  record(g, who, right, young = false) {
    const f = ((g.form ||= {})[this.key(who, young)] ||= { down: young ? 2 : 1, wrong: 0, right: 0 });
    if (right) {
      f.wrong = 0;
      if (f.down > (young ? 1 : 0) && ++f.right >= this.RIGHT) { f.down--; f.right = 0; }
    } else {
      f.right = 0;
      if (f.down < 2 && ++f.wrong >= (f.down === 0 ? 1 : this.WRONG)) { f.down++; f.wrong = 0; }
    }
  },
  /* How the TV and phones mark a question that isn't at the ordinary level. */
  tag(q) { return q.level === 'easy' ? ' · 🌱 easier' : q.level === 'hard' ? ' · 🔥 harder' : ''; },
  mark(q) { return q.level === 'easy' ? ' 🌱' : q.level === 'hard' ? ' 🔥' : ''; },
};

/* The board games' questions are answered out loud. Only the easy ones have no answers to
   pick from (q.opts = null). Medium and hard ones, and easy ones that make no sense
   without them (Blind.needsChoices: dates, Prime Ministers), show four on every phone: q.opts. */
const FourAnswers = {
  draw(catId, want) {
    const { row, level, from } = triviaDraw(catId, want);
    const [q, answer, ...wrong] = row;
    return { cat: catId, q, answer, level, easier: level === 'easy', opts: from !== 'easy' || Blind.needsChoices(q) ? shuffle([answer, ...wrong]) : null };
  },
  /* right: mark the right one (never on the phone of the player answering). */
  html(q, right = false) {
    if (!q.opts) return '';
    return `<div class="sl-opts">${q.opts.map((o, i) => {
      const st = ANSWER_STYLES[i], yes = right && o === q.answer;
      return `<span class="${yes ? 'right' : ''}" style="background:${st.color};color:${st.text}"><b>${yes ? '✅' : st.sym}</b> ${esc(o)}</span>`;
    }).join('')}</div>`;
  },
  /* The answer, for the phones of everyone but the player answering: the right one of
     the four marked, or on its own. */
  answerHtml(q) { return q.opts ? this.html(q, true) : `<div class="sl-pa">Answer: <b>${esc(q.answer)}</b></div>`; },
  /* What the TV's voice says: the four answers too, if it's set to read them. */
  spoken(q) {
    return q.opts && Speech.mode === 'all' ? `${q.q} ... ${q.opts.map((o, i) => `${ANSWER_STYLES[i].name}: ${o}.`).join(' ... ')}` : q.q;
  },
};

/* The board games' ✅ Correct / ❌ Wrong (beta test: a mis-tap couldn't be taken back).
   A press is held for a few seconds, with ↩ Undo on the TV and the other phones, and
   only then counts. Undoing after it counted would mean taking back slices, slides and
   turns. The game supplies judgeNow(right, by), name(pid), later(ms, fn), q and phase. */
const Judging = {
  HOLD_MS: 3000,
  press(g, right, by) {
    if (g.phase !== 'question' || g.judging) return;
    g.judging = { right, by, q: g.q };
    g.h.update();
    g.later(this.HOLD_MS, () => this.apply(g));
  },
  apply(g) {
    const pj = g.judging;
    g.judging = null;
    if (!pj || g.phase !== 'question' || g.q !== pj.q) return;
    g.judgeNow(pj.right, pj.by);
  },
  undo(g) {
    if (g.phase !== 'question' || !g.judging) return;
    clearTimeout(g.timer);
    g.judging = null;
    g.h.update();
  },
  said(g) {
    const pj = g.judging;
    return `${pj.right ? '✅ Correct' : '❌ Wrong'}${pj.by ? ` (said ${g.name(pj.by)})` : ''}`;
  },
  /* The others' phones and the TV while a press is held. Someone else may be about to press
     the same button, so nothing moves: Correct and Wrong stay exactly where they were,
     switched off, and Undo is in a bar away from them: along the bottom of the phones
     (in a strip kept free for it), and below the TV's header. */
  phoneButtons(g) {
    const off = v => ({ off: true, picked: !!g.judging && g.judging.right === (v === 'right') });
    return [['✅ Correct', 'right', 'good'], ['❌ Wrong', 'wrong', 'bad']]
      .map(([label, value, style]) => ({ label, action: 'judge', value, style, ...(g.judging ? off(value) : {}) }));
  },
  phoneBar(g) { return g.judging ? { text: this.said(g), button: { label: '↩ Undo', action: 'undoJudge' } } : null; },
  tvButtons(g) {
    const pj = g.judging;
    const b = (v, icon) => `<button class="btn small${pj ? ` off${pj.right === (v === 'right') ? ' picked' : ''}` : ''}" data-act="judge" data-val="${v}"${pj ? ' disabled' : ''}>${icon}</button>`;
    return `<button class="btn small" data-act="reread" title="Read it again">🔊</button>${b('right', '✅')}${b('wrong', '❌')}${pj
      ? `<div class="judge-bar"><span>${esc(this.said(g))}</span><button class="btn small" data-act="undoJudge" title="Pressed by mistake? Take it back">↩ Undo</button></div>` : ''}`;
  },
  /* The phone of the player answering. Not the answer: if the press is undone, the question is still on. */
  answererView(g, emoji) {
    return { kind: 'message', emoji, head: this.said(g), html: true, text: `<div class="sl-pq">${esc(g.q.q)}</div>${FourAnswers.html(g.q)}Wait a moment: it might be undone.` };
  },
};
