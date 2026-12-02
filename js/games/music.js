/*
 * Name That Tune — plays clips from your own music collection on the TV.
 * The TV laptop picks a music folder (e.g. the shared music drive on the network);
 * nothing is uploaded anywhere, songs are read directly from the folder.
 */
const DECADES = [
  { id: 1960, label: '60s' }, { id: 1970, label: '70s' }, { id: 1980, label: '80s' }, { id: 1990, label: '90s' },
];
// Versions to avoid when a proper studio recording is also on the drive.
const ODD_VERSION_RE = /\b(live|demo|remix|mix|karaoke|instrumental|acoustic|version|edit|cover|tribute|rehearsal|session|take \d|bbc|unplugged|medley|backing track|in the style of)\b/i;

// Folders where the file name alone can't tell us the artist — worth opening the file to check.
const COMPILATION_PATH_RE = /various|compilation|soundtrack|\bost\b|\bhits\b|now that|best of|greatest|collection|anthology|essential|\b(60|70|80|90)s\b|sixties|seventies|eighties|nineties|christmas|xmas|party/i;

const MusicLibrary = {
  files: [],
  // "Big hits" mode: songs on the drive that are on the built-in hit list.
  hitMap: new Map(),   // hit.id -> { hit, files: [] }
  hitTracks: [],
  // "Anything" mode: a random sample of whatever is on the drive.
  readSet: new Set(),
  tracks: [],
  phase: 'idle',       // idle | matching | reading | sampling | done
  done: 0,
  total: 0,
  bound: false,

  bind() {
    if (this.bound) return;
    this.bound = true;
    for (const id of ['musicFolder', 'musicFiles']) {
      const input = document.getElementById(id);
      input.addEventListener('change', () => {
        const files = Array.from(input.files || []).filter(Tags.isAudio);
        input.value = '';
        if (!files.length) { alert('No music files found there. Try a different folder.'); return; }
        this.files = files;
        this.readSet = new Set();
        this.tracks = [];
        this.findHits();
      });
    }
  },

  get busy() { return ['matching', 'reading', 'sampling'].includes(this.phase); },

  addHit(hit, file) {
    let e = this.hitMap.get(hit.id);
    if (!e) { e = { hit, files: [] }; this.hitMap.set(hit.id, e); }
    if (!e.files.includes(file)) e.files.push(file);
  },

  /* Step 1: match every file's folder/file name against the hit list (instant, no file reading).
     Step 2: open only the files whose names *might* be a hit (e.g. tracks on compilations). */
  async findHits() {
    this.hitMap = new Map();
    this.phase = 'matching';
    this.done = 0;
    this.total = this.files.length;
    Host.update();
    const maybe = [];
    for (let i = 0; i < this.files.length; i++) {
      const f = this.files[i];
      const p = Tags.fromPath(f);
      const parts = (f.webkitRelativePath || f.name).split('/');
      const artists = [p.dashArtist, p.folderArtist, parts.length >= 2 ? parts[parts.length - 2] : ''].filter(Boolean);
      const titles = [p.dashTitle, p.title].filter(Boolean);
      let hit = null;
      for (const a of artists) { for (const t of titles) { hit = Hits.match(a, t); if (hit) break; } if (hit) break; }
      if (hit) this.addHit(hit, f);
      else if (titles.some(Hits.titleMightBeHit) || COMPILATION_PATH_RE.test(f.webkitRelativePath || f.name) || titles.some(t => /^(track|audio ?track|piste)\s*\d+$/i.test(t))) maybe.push(f);
      if (i % 2000 === 1999) { this.done = i + 1; Host.update(); await new Promise(r => setTimeout(r, 0)); }
    }
    // Step 2: read the tags of the "maybe" files (capped, so a giant drive stays quick).
    const pending = shuffle(maybe).slice(0, 5000);
    this.phase = 'reading';
    this.done = 0;
    this.total = pending.length;
    Host.update();
    let last = 0;
    const worker = async () => {
      while (pending.length) {
        const f = pending.pop();
        const t = await Tags.read(f);
        const hit = Hits.match(t.artist, t.title);
        if (hit) this.addHit(hit, f);
        this.done++;
        if (Date.now() - last > 400) { last = Date.now(); Host.update(); }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    this.hitTracks = Array.from(this.hitMap.values()).map(e => {
      const good = e.files.filter(f => !ODD_VERSION_RE.test(f.webkitRelativePath || f.name));
      return { hit: e.hit, files: good.length ? good : e.files, artist: e.hit.artist, title: e.hit.title, year: e.hit.year };
    });
    this.phase = 'done';
    Host.update();
  },

  /* "Anything in the folder" mode: read a random sample of song details. */
  async sample(count) {
    if (this.busy) return;
    const pending = shuffle(this.files.filter(f => !this.readSet.has(f))).slice(0, count);
    this.phase = 'sampling';
    this.done = 0;
    this.total = pending.length;
    Host.update();
    let last = 0;
    const worker = async () => {
      while (pending.length) {
        const f = pending.pop();
        this.readSet.add(f);
        const t = await Tags.read(f);
        if (t.artist && t.title) this.tracks.push({ ...t, files: [f] });
        this.done++;
        if (Date.now() - last > 400) { last = Date.now(); Host.update(); }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    this.phase = 'done';
    Host.update();
  },

  hitsInDecades(decades) { return this.hitTracks.filter(t => decades.includes(Math.floor(t.year / 10) * 10)); },

  eligible(mode, decades) { return mode === 'any' ? this.tracks : this.hitsInDecades(decades); },
};

class MusicGame {
  constructor(host) {
    this.h = host;
    this.title = 'Name That Tune';
    this.phase = 'setup';
    this.scores = {};
    this.over = false;
    this.round = 0;
    this.rounds = store.get('bdg-music-rounds', 10);
    this.mode = store.get('bdg-music-mode', 'hits');
    this.decades = store.get('bdg-music-decades', [1960, 1970, 1980, 1990]);
    this.startAt = store.get('bdg-music-start', 'intro');
    this.usedTracks = new Set();
    this.usedArtists = [];
    this.audio = document.getElementById('audio');
    this.clipSeconds = 20;
    this.playing = false;
    MusicLibrary.bind();
    this.audio.onplay = () => { this.playing = true; this.h.update(); };
    this.audio.onpause = () => { this.playing = false; this.h.update(); };
  }

  destroy() {
    this.dead = true;
    clearTimeout(this.beginTimer);
    clearTimeout(this.revealTimer);
    this.stopAudio();
    this.audio.onplay = this.audio.onpause = this.audio.onerror = this.audio.onloadedmetadata = null;
  }

  scoreFor(pid) { return this.phase === 'setup' ? null : (this.scores[pid] || 0); }

  /* ------------------------- Audio ------------------------- */
  stopAudio() {
    clearTimeout(this.clipTimer);
    clearInterval(this.fadeTimer);
    try { this.audio.pause(); } catch { /* ignore */ }
  }

  playClip(fromClipStart, seconds = this.clipSeconds) {
    const a = this.audio;
    clearTimeout(this.clipTimer);
    clearInterval(this.fadeTimer);
    a.volume = 1;
    if (fromClipStart) a.currentTime = this.clipStart || 0;
    a.play().then(() => {
      if (this.playBlocked) { this.playBlocked = false; this.h.update(); }
    }).catch(e => {
      console.warn('play failed', e);
      if (this.dead || e.name === 'AbortError') return;
      this.playBlocked = true;
      this.h.update();
    });
    if (seconds) {
      this.clipTimer = setTimeout(() => {
        this.fadeTimer = setInterval(() => {
          a.volume = Math.max(0, a.volume - 0.08);
          if (a.volume <= 0.01) { clearInterval(this.fadeTimer); a.pause(); a.volume = 1; }
        }, 100);
      }, seconds * 1000);
    }
  }

  /* Browsers (Safari especially) only let a page start sound from a click.
     Playing a split second of silence during the Start click unlocks the
     <audio> element so the songs that follow can play from timers. */
  unlockAudio() {
    if (MusicGame.unlocked) return;
    const a = this.audio;
    const n = 1600; // 0.2s of 8kHz 8-bit silence
    const buf = new ArrayBuffer(44 + n);
    const v = new DataView(buf);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    str(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const onplay = a.onplay, onpause = a.onpause;
    a.onplay = a.onpause = null;
    a.src = url;
    a.play().then(() => { MusicGame.unlocked = true; a.pause(); })
      .catch(e => console.warn('audio unlock failed', e))
      .finally(() => { a.onplay = onplay; a.onpause = onpause; URL.revokeObjectURL(url); });
  }

  loadAndPlay(track) {
    return new Promise(resolve => {
      const a = this.audio;
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(track.file);
      let settled = false;
      const done = ok => { if (!settled) { settled = true; resolve(ok); } };
      a.onerror = () => done(false);
      a.onloadedmetadata = () => {
        if (this.dead) return done(false);
        const d = a.duration;
        if (!isFinite(d) || d < 45) return done(false); // skip interludes and jingles
        this.clipStart = this.startAt === 'middle' ? Math.floor(d * 0.3) : 0;
        this.playClip(true);
        done(true);
      };
      a.src = this.url;
      a.load();
      setTimeout(() => done(false), 15000);
    });
  }

  /* ------------------------- Questions ------------------------- */
  /* A song from the hit list: wrong answers come from the hit list too, so they're fair and familiar. */
  buildHitQuestion(t) {
    const h = t.hit;
    const overlaps = x => [...x.artistParts].some(v => h.artistParts.has(v));
    const types = ['artist', 'artist', 'title', 'title'];
    const y = h.year % 10;
    if (y !== 0 && y !== 9) types.push('decade'); // skip songs right on a decade boundary
    const type = pickRandom(types);
    if (type === 'decade') {
      const opts = ['1960s', '1970s', '1980s', '1990s'];
      return { type, prompt: 'Which decade is this song from?', opts, correct: Math.floor((h.year - 1960) / 10) };
    }
    if (type === 'artist') {
      const artists = [];
      for (const x of shuffle(Hits.list.filter(x => Math.abs(x.year - h.year) <= 4))) {
        if (artists.length >= 3) break;
        if (overlaps(x) || artists.includes(x.artist)) continue;
        if (artists.some(a => Hits.byArtist(a)[0] && [...Hits.byArtist(a)[0].artistParts].some(v => x.artistParts.has(v)))) continue;
        artists.push(x.artist);
      }
      if (artists.length < 3) return null;
      const opts = shuffle([h.artist, ...artists]);
      return { type, prompt: "Who's singing?", opts, correct: opts.indexOf(h.artist) };
    }
    // Title: their other hits first (much harder than random songs!), then hits from the same era.
    const titles = [];
    const keys = new Set([h.titleKey]);
    const same = shuffle(Hits.list.filter(x => x !== h && overlaps(x))); // includes duets, e.g. Queen and Bowie hits for 'Under Pressure'
    const era = shuffle(Hits.list.filter(x => Math.abs(x.year - h.year) <= 3 && x.artist !== h.artist));
    for (const x of [...same, ...era]) {
      if (titles.length >= 3) break;
      if (keys.has(x.titleKey)) continue;
      keys.add(x.titleKey);
      titles.push(x.title);
    }
    if (titles.length < 3) return null;
    const opts = shuffle([h.title, ...titles]);
    return { type, prompt: "What's the song called?", opts, correct: opts.indexOf(h.title) };
  }

  buildQuestion(t, pool) {
    if (t.hit) return this.buildHitQuestion(t);
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const types = ['artist', 'artist', 'title', 'title'];
    if (t.year && t.year >= 1960 && t.year <= 1999 && !t.compilation) types.push('decade');
    const type = pickRandom(types);
    if (type === 'decade') {
      const opts = ['1960s', '1970s', '1980s', '1990s'];
      return { type, prompt: 'Which decade is this song from?', opts, correct: Math.floor((t.year - 1960) / 10) };
    }
    if (type === 'artist') {
      const artists = [];
      const near = shuffle(pool).sort((a, b) => {
        if (!t.year) return 0;
        return Math.abs((a.year || 1980) - t.year) - Math.abs((b.year || 1980) - t.year);
      });
      for (const o of near) {
        if (artists.length >= 3) break;
        if (!same(o.artist, t.artist) && !artists.some(x => same(x, o.artist))) artists.push(o.artist);
      }
      if (artists.length < 3) return null;
      const opts = shuffle([t.artist, ...artists]);
      return { type, prompt: "Who's singing?", opts, correct: opts.indexOf(t.artist) };
    }
    // title: prefer other songs by the same artist — much harder to guess!
    const titles = [];
    const sameArtist = shuffle(pool.filter(o => same(o.artist, t.artist)));
    const others = shuffle(pool);
    for (const o of [...sameArtist, ...others]) {
      if (titles.length >= 3) break;
      if (!same(o.title, t.title) && !titles.some(x => same(x, o.title))) titles.push(o.title);
    }
    if (titles.length < 3) return null;
    const opts = shuffle([t.title, ...titles]);
    return { type, prompt: "What's the song called?", opts, correct: opts.indexOf(t.title) };
  }

  async newQuestion() {
    this.phase = 'loading';
    this.h.update();
    const pool = MusicLibrary.eligible(this.mode, this.decades);
    const distractorPool = MusicLibrary.tracks;
    for (let tries = 0; tries < 30; tries++) {
      let candidates = pool.filter(t => !this.usedTracks.has(t));
      if (!candidates.length) { this.usedTracks.clear(); candidates = pool; }
      // Avoid the same artist twice in a short space of time.
      const fresh = candidates.filter(t => !this.usedArtists.slice(-6).some(a => a.toLowerCase() === t.artist.toLowerCase()));
      const t = pickRandom(fresh.length ? fresh : candidates);
      this.usedTracks.add(t);
      t.file = pickRandom(t.files);
      const q = this.buildQuestion(t, distractorPool);
      if (!q) continue;
      this.track = t;
      this.q = q;
      this.answers = {};
      this.results = {};
      const ok = await this.loadAndPlay(t);
      // The game was left while loading. destroy() already stopped the audio, and the
      // <audio> element may now belong to a new game, so don't touch it.
      if (this.dead || this.h.game !== this) return;
      if (!ok) continue;
      this.usedArtists.push(t.artist);
      this.phase = 'play';
      this.h.update();
      return;
    }
    alert("Sorry — couldn't play songs from that folder. Try a different folder.");
    this.phase = 'setup';
    this.h.update();
  }

  /* ------------------------- Actions ------------------------- */
  onAction(p, action, value) {
    if (this.phase === 'setup' && p.host) {
      if (action === 'pickFolder') document.getElementById('musicFolder').click();
      else if (action === 'pickFiles') document.getElementById('musicFiles').click();
      else if (action === 'scanMore') MusicLibrary.sample(400);
      else if (action === 'rounds') { this.rounds = +value; store.set('bdg-music-rounds', this.rounds); this.h.update(); }
      else if (action === 'mode') {
        this.mode = value; store.set('bdg-music-mode', value);
        if (value === 'any' && !MusicLibrary.tracks.length) MusicLibrary.sample(400);
        this.h.update();
      }
      else if (action === 'decade') {
        const d = +value;
        this.decades = this.decades.includes(d) ? this.decades.filter(x => x !== d) : [...this.decades, d].sort();
        store.set('bdg-music-decades', this.decades);
        this.h.update();
      }
      else if (action === 'startAt') { this.startAt = value; store.set('bdg-music-start', value); this.h.update(); }
      else if (action === 'begin') {
        if (MusicLibrary.busy || MusicLibrary.eligible(this.mode, this.decades).length < 8) return;
        this.unlockAudio(); // must happen inside the click, or Safari blocks the first song
        Speech.say("Name That Tune! Listen carefully, then answer on your device.", { force: false });
        this.beginTimer = setTimeout(() => { if (!this.dead && this.h.game === this) this.newQuestion(); }, Speech.mode === 'off' ? 0 : 3500);
        this.phase = 'loading';
        this.h.update();
      }
      return;
    }
    if (this.phase === 'play') {
      if (action === 'answer' && !p.host) {
        const v = +value;
        if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
      } else if (action === 'replay') this.playClip(true);
      else if (action === 'more') this.playClip(false, 15);
      else if (action === 'stop') this.stopAudio();
      else if (action === 'reveal') this.reveal();
      else if (action === 'skip' && p.host) { this.stopAudio(); this.newQuestion(); }
      else if (action === 'unblock' && p.host) this.playClip(true);
      return;
    }
    if (this.phase === 'reveal') {
      if (action === 'next') this.next();
      else if (action === 'more') this.playClip(false, 0);
      else if (action === 'stop') this.stopAudio();
    }
  }

  onPlayersChanged() { if (this.phase === 'play') this.maybeReveal(); }

  maybeReveal() {
    const ps = this.h.activePlayers();
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'play') return;
    clearTimeout(this.revealTimer);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      if (correct) this.scores[pid] = (this.scores[pid] || 0) + 1;
      this.results[pid] = { correct };
    }
    // Let the song carry on playing while everyone sees the answer.
    if (this.audio.paused) this.playClip(false, 20);
    else { clearTimeout(this.clipTimer); clearInterval(this.fadeTimer); this.audio.volume = 1; this.playClip(false, 20); }
    this.h.update();
  }

  next() {
    this.round++;
    if (this.round >= this.rounds) {
      this.stopAudio();
      this.phase = 'over';
      this.over = true;
      this.winners = topScorers(this.scores, this.h.players.map(p => p.pid));
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(names.length ? `${listNames(names)} ${names.length > 1 ? 'win' : 'wins'} Name That Tune!` : 'Game over!');
      this.h.update();
      return;
    }
    this.stopAudio();
    this.newQuestion();
  }

  /* ------------------------- TV ------------------------- */
  chipWaiting(p) { return this.phase === 'play' && p.connected && !(p.pid in this.answers); }
  chipStatus(p) {
    if (this.phase === 'play' && p.pid in this.answers) return '✓';
    if (this.phase === 'reveal' && this.results[p.pid]?.correct) return '+1';
    return '';
  }

  renderSetup() {
    const L = MusicLibrary;
    const opt = (act, v, label, cur) => `<button class="btn small ${String(cur) === String(v) ? 'on' : ''}" data-act="${act}" data-val="${v}">${label}</button>`;
    let body;
    if (!L.files.length) {
      body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.6em;text-align:left">1. Choose your music</div>
          <p>Pick a folder of music on this laptop — the shared music drive on the network works too
            (open it in Finder / File Explorer first so it shows up). MP3, M4A and FLAC files work best.</p>
          <p class="muted">Pick the top of the whole collection if you like — the game looks for well-known 60s–90s hits
            and ignores the rest. Your browser may say it will “upload” the files. It won't — the songs never leave this laptop.
            Listing a very big folder can take a minute before anything appears.</p>
          <div class="row">
            <button class="btn primary" data-act="pickFolder" data-primary>📁 Choose a music folder</button>
            <button class="btn" data-act="pickFiles">🎵 …or pick some songs</button>
          </div>
        </div>`;
    } else if (L.busy) {
      const label = {
        matching: 'Looking through your music for the big hits…',
        reading: 'Checking song details on compilations and oddly-named files…',
        sampling: 'Reading song details…',
      }[L.phase];
      body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.5em">${label}</div>
          <div class="progress"><div style="width:${L.total ? (100 * L.done) / L.total : 0}%"></div></div>
          <p class="center muted">${L.done.toLocaleString()} of ${L.total.toLocaleString()} · ${L.files.length.toLocaleString()} music files in the folder ·
            ${L.hitTracks.length || L.hitMap.size} hits found so far</p>
        </div>`;
    } else {
      const count = d => L.hitsInDecades([d]).length;
      const pool = L.eligible(this.mode, this.decades).length;
      const enough = pool >= 8;
      const decadeBtns = DECADES.map(d =>
        `<button class="btn small ${this.decades.includes(d.id) ? 'on' : ''}" data-act="decade" data-val="${d.id}">${this.decades.includes(d.id) ? '✔ ' : ''}${d.label} (${count(d.id)})</button>`).join('');
      body = `
        <div class="box">
          <p>Found <b>${L.hitTracks.length.toLocaleString()}</b> well-known hits from the 60s–90s among
            <b>${L.files.length.toLocaleString()}</b> music files.</p>
          <div class="row"><button class="btn small" data-act="pickFolder">📁 Choose a different folder</button></div>
        </div>
        <div class="box">
          <div><b>Which songs?</b></div>
          <div class="opt-group">${opt('mode', 'hits', '⭐ Big hits only', this.mode)}${opt('mode', 'any', '🎲 Anything in the folder', this.mode)}</div>
          ${this.mode === 'hits'
            ? `<div style="margin-top:.8em"><b>Which decades?</b></div><div class="opt-group">${decadeBtns}</div>`
            : `<p class="muted" style="margin:.4em 0 0">Random songs from a sample of ${L.readSet.size} files — expect some surprises!
                 <button class="btn small" data-act="scanMore">➕ Sample 400 more</button></p>`}
          <div style="margin-top:.8em"><b>Play each song from…</b></div>
          <div class="opt-group">${opt('startAt', 'intro', 'The start (intro)', this.startAt)}${opt('startAt', 'middle', 'The middle (chorus-ish)', this.startAt)}</div>
          <div style="margin-top:.8em"><b>How many songs?</b></div>
          <div class="opt-group">${[5, 10, 15, 20].map(n => opt('rounds', n, n, this.rounds)).join('')}</div>
        </div>
        ${enough ? '' : `<div class="box" style="background:#6b2f2f">Not enough songs with that setting (${pool}) — choose more decades or “Anything in the folder”.</div>`}
        <div class="actions"><button class="btn primary" data-act="begin" ${enough ? 'data-primary' : 'disabled'}>▶ Start Name That Tune</button></div>`;
    }
    return `<div class="stage-title" style="font-size:2em">🎵 Name That Tune</div><div class="setup">${body}</div>`;
  }

  renderHost() {
    if (this.phase === 'setup') return this.renderSetup();
    if (this.phase === 'loading') {
      return `<div class="stage-title">🎵 Name That Tune</div><div class="eq paused"><span></span><span></span><span></span><span></span><span></span></div>
        <div class="stage-sub">Finding a song…</div>`;
    }
    if (this.phase === 'play' || this.phase === 'reveal') {
      const revealing = this.phase === 'reveal';
      const tiles = this.q.opts.map((o, i) => {
        const st = ANSWER_STYLES[i];
        const who = revealing ? this.h.players.filter(p => this.answers[p.pid] === i).map(tokenHtml).join('') : '';
        const cls = revealing ? (i === this.q.correct ? 'correct' : 'dim') : '';
        return `<div class="answer ${cls}" style="background:${st.color};color:${st.text}">
          <span class="sym">${st.sym}</span><span>${esc(o)}</span><span class="who">${who}</span></div>`;
      }).join('');
      const eq = `<div class="eq ${this.playing ? '' : 'paused'}"><span></span><span></span><span></span><span></span><span></span></div>`;
      if (!revealing) {
        const waiting = this.h.activePlayers().filter(p => !(p.pid in this.answers)).map(p => p.name);
        return `
          <div class="stage-sub" style="margin:0">Song ${this.round + 1} of ${this.rounds}</div>
          ${eq}
          ${this.playBlocked ? '<div class="box" style="background:#6b2f2f;text-align:center">🔇 The browser stopped the song from playing. <button class="btn small primary" data-act="unblock">▶ Click to play</button></div>' : ''}
          <div class="question-text" style="margin-top:0">${esc(this.q.prompt)}</div>
          <div class="answers">${tiles}</div>
          <div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}</div>
          <div class="actions">
            <button class="btn" data-act="replay">⏮ Play again</button>
            <button class="btn" data-act="more">⏩ Play a bit more</button>
            <button class="btn" data-act="stop">⏸ Pause</button>
            <button class="btn" data-act="reveal">Show the answer</button>
            <button class="btn small" data-act="skip">Skip this song</button>
          </div>`;
      }
      const t = this.track;
      const right = this.h.players.filter(p => this.results[p.pid]?.correct);
      return `
        <div class="stage-sub" style="margin:0">Song ${this.round + 1} of ${this.rounds}</div>
        ${eq}
        <div class="songcard">
          <div class="title">${esc(t.title)}</div>
          <div class="artist">${esc(t.artist)}</div>
          <div class="meta">${esc(t.album || '')}${t.year ? ` · ${t.year}` : ''}</div>
        </div>
        <div class="answers" style="margin-top:1em;font-size:.8em">${tiles}</div>
        <div class="stage-sub" style="margin-top:.8em;color:var(--text)">${right.length ? `✅ ${esc(listNames(right.map(p => p.name)))} got it!` : '😮 Nobody got that one!'}</div>
        <div class="actions">
          <button class="btn primary" data-act="next" data-primary>${this.round + 1 >= this.rounds ? 'Final scores ▶' : 'Next song ▶'}</button>
          ${this.playing ? '<button class="btn" data-act="stop">⏸ Stop music</button>' : '<button class="btn" data-act="more">▶ Keep listening</button>'}
        </div>`;
    }
    return `
      <div class="confetti">🎵🎉🎵</div>
      <div class="winner">${this.winners.length ? `${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!` : 'Game over!'}</div>
      ${this.h.standingsHtml(this.scores, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  viewFor(p) {
    if (this.phase === 'setup') return { kind: 'message', emoji: '🎵', head: 'Name That Tune', text: 'Getting the music ready on the TV…' };
    if (this.phase === 'loading') return { kind: 'message', emoji: '🎧', head: 'Get ready…', text: 'Finding a song' };
    if (this.phase === 'play') {
      return {
        kind: 'choice',
        title: `🎵 Song ${this.round + 1} of ${this.rounds}`,
        prompt: this.q.prompt,
        layout: 'grid',
        action: 'answer',
        selected: this.answers[p.pid] ?? null,
        note: p.pid in this.answers ? 'Answer locked in — you can still change it' : '',
        options: this.q.opts.map((o, i) => ({ value: i, label: o, style: i })),
      };
    }
    if (this.phase === 'reveal') {
      const r = this.results[p.pid];
      const t = this.track;
      const txt = `It was “${esc(t.title)}” by ${esc(t.artist)}${t.year ? ` (${t.year})` : ''}`;
      return {
        kind: 'message',
        mood: r?.correct ? 'good' : 'bad',
        emoji: r?.correct ? '✅' : r ? '❌' : '⏭️',
        head: r?.correct ? 'Correct!' : r ? 'Not this time' : 'You missed that one',
        text: txt,
        html: true,
        buttons: [{ label: 'Next ▶', action: 'next' }],
      };
    }
    return this.h.overView(this.winners, p, `You got ${this.scores[p.pid] || 0} right.`);
  }
}
