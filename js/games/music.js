/*
 * Name That Tune — plays clips from your own music collection on the TV.
 * The TV laptop picks a music folder (e.g. the shared music drive on the network);
 * nothing is uploaded anywhere, songs are read directly from the folder.
 */
const DECADES = [
  { id: 1960, label: '60s' }, { id: 1970, label: '70s' }, { id: 1980, label: '80s' }, { id: 1990, label: '90s' },
  { id: 2000, label: '00s' }, { id: 2010, label: '10s' }, { id: 2020, label: '20s' },
];
// Versions to avoid when a proper studio recording is also on the drive.
const ODD_VERSION_RE = /\b(live|demo|remix|mix|karaoke|instrumental|acoustic|version|edit|cover|tribute|rehearsal|session|take \d|bbc|unplugged|medley|backing track|in the style of)\b/i;

// Folders where the file name alone can't tell us the artist — worth opening the file to check.
const COMPILATION_PATH_RE = /various|compilation|soundtrack|\bost\b|\bhits\b|now that|best of|greatest|collection|anthology|essential|\b(60|70|80|90|00|10)s\b|sixties|seventies|eighties|nineties|noughties|christmas|xmas|party/i;

// Folders named after these labels: open the files to see who's singing (compilations, box sets).
const LABEL_PATH_RE = /\b(motown|tamla|stax|hitsville)\b/i;
// Takes, sessions and the like, which an artist's every-song list (data/hit-artists.js) shouldn't include.
const EXTRA_SKIP_RE = /\b(anthology|bbc|live|sessions?|demos?|outtakes?|rehearsals?|bootleg|unplugged|karaoke|tribute|covers?|instrumentals?|interview|in the style of)\b/i;
// Ordinary release labels in a title or file name, not a different recording: "(2009 Remaster)", "(Stereo Version)", "- Mono".
const PLAIN_VERSION_RE = /\s*[([][^)\]]*\b(remaster(ed)?|mono|stereo|(single|album|lp|stereo|mono|\d{4}) (mix|version))\b[^)\]]*[)\]]|\s+-\s+[^-]*\b(remaster(ed)?|mono|stereo|(\d{4}|stereo|mono) mix)\b.*$/gi;

/* Artists whose every song counts as a hit (data/hit-artists.js). */
const HitArtists = {
  map: null,   // artist key -> { name (as spelled in the list), from, to, entry }
  load() {
    if (this.map) return;
    this.map = new Map();
    for (const raw of String(window.HIT_ARTISTS_RAW || '').split('\n')) {
      const m = raw.trim().match(/^(.*?)\s*=\s*(\d{4})\s*-\s*(\d{4})$/);
      if (!m || raw.trim().startsWith('//')) continue;
      const names = m[1].split(' | ').map(x => x.trim()).filter(Boolean);
      const entry = { from: +m[2], to: +m[3], keys: names.map(n => Hits._normArtist(n)) };
      // Every way the artist is written, and the listed hits' own artist names (so a
      // "Diana Ross & the Supremes" hit is never a wrong answer for a Supremes song).
      entry.parts = new Set(entry.keys);
      for (const h of Hits.list) if (entry.keys.some(k => h.artistParts.has(k))) for (const v of h.artistParts) entry.parts.add(v);
      for (const n of names) this.map.set(Hits._normArtist(n), { name: n, entry });
    }
  },
  find(artist) {
    this.load();
    return artist ? this.map.get(Hits._normArtist(artist)) || null : null;
  },
};

const MusicLibrary = {
  files: [],
  // "Big hits" mode: songs on the drive that are on the built-in hit list.
  hitMap: new Map(),   // hit.id -> { hit, files: [] }
  extraMap: new Map(), // every-song artists' other songs: id -> { hit, files }
  hitTracks: [],
  // "Anything" mode: a random sample of whatever is on the drive.
  readSet: new Set(),
  tracks: [],
  phase: 'idle',       // idle | matching | reading | sampling | done
  listing: false,      // the chosen folder is still being listed (can take minutes on a NAS)
  listingSince: 0,
  walking: false,      // …by the game itself (walk), rather than by the browser's old folder window
  found: [],           // walk: the music files so far
  where: '',           // walk: the folder it last found something in
  looking: new Set(),  // walk: the folders it's waiting for
  unread: 0,           // walk: folders that couldn't be read
  run: 0,              // goes up when a listing starts or is cancelled, so an old one can't carry on
  movedAt: 0,          // when anything last arrived from the drive
  STALL_MS: 30000,     // nothing for this long: say the drive has stopped answering
  OLD_STALL_MS: 300000, // the old folder window says nothing until it's done, so give it longer
  // Folders that network drives and computers add for themselves (thumbnails, bins, snapshots).
  // By name, not "anything starting with a dot": that would lose "...Baby One More Time".
  SKIP_DIR: /^(\.(Trashes|Trash-\d+|Spotlight-V100|fseventsd|TemporaryItems|DocumentRevisions-V100|AppleDouble|AppleDB|AppleDesktop|snapshots?|zfs|recycle|streams|@__thumb)$|@eaDir$|@Recycle$|@Recently-Snapshot$|#recycle$|#snapshot$|\$RECYCLE\.BIN$|System Volume Information$|lost\+found$)/i,
  done: 0,
  total: 0,
  bound: false,

  bind() {
    if (this.bound) return;
    this.bound = true;
    for (const id of ['musicFolder', 'musicFiles']) {
      const input = document.getElementById(id);
      // Pressing Cancel in the folder window (newer browsers say so).
      input.addEventListener('cancel', () => { this.listing = false; Host.update(); });
      input.addEventListener('change', () => {
        this.run++;
        this.listing = this.walking = false;
        const all = Array.from(input.files || []);
        const files = all.filter(Tags.isAudio);
        input.value = '';
        Host.update();
        if (!files.length) { Dialog.alert(`No music files found there (${all.length.toLocaleString()} other files). Try a different folder.`); return; }
        this.unread = 0;
        this.use(files);
      });
    }
  },

  use(files) {
    this.files = files;
    this.readSet = new Set();
    this.tracks = [];
    return this.findHits();
  },

  get busy() { return this.listing || ['matching', 'reading', 'sampling'].includes(this.phase); },

  /* Has the drive gone quiet? */
  stalled() {
    if (!this.busy) return false;
    const since = this.listing ? Math.max(this.movedAt, this.listingSince) : this.movedAt;
    return Date.now() - since > (this.listing && !this.walking ? this.OLD_STALL_MS : this.STALL_MS);
  },
  moved() { this.movedAt = Date.now(); },

  /* Keep the time and the "stopped answering" message up to date while we wait. */
  tick() {
    this.moved();
    clearInterval(this.listingTick);
    this.listingTick = setInterval(() => { if (!this.busy) clearInterval(this.listingTick); Host.update(); }, 1000);
  },

  /* The old way: open the browser's folder window and show a moving bar until it hands the
     files over, all at once at the end. */
  choose(id) {
    this.run++;
    this.walking = false;
    this.listing = true;
    this.listingSince = Date.now();
    this.tick();
    document.getElementById(id).click();
    Host.update();
  },

  /* Chrome and Edge can let the game go through the folder itself (walk). It shows a real
     count and notices if the drive stops answering. Christmas 2026: the old way sat there for
     11 hours with nothing to say so. Other browsers use the old way. */
  async chooseFolder() {
    if (!window.showDirectoryPicker) { this.choose('musicFolder'); return; }
    let dir;
    try {
      dir = await window.showDirectoryPicker({ id: 'music', mode: 'read' });   // straight from the click: nothing may wait before it
    } catch (e) {
      if (e.name === 'AbortError') return;   // pressed Cancel
      console.warn('Folder window failed', e);
      Dialog.alert('The browser would not open that folder. Press “Try the old way” instead.');
      return;
    }
    await this.walk(dir);
  },

  /* List every music file in a folder, several folders at a time. Only names are looked at:
     a file is opened (open) when its details are wanted or it's played, since opening
     thousands over a network would take far too long. */
  async walk(root) {
    const run = ++this.run;
    this.listing = this.walking = true;
    this.listingSince = Date.now();
    this.found = [];
    this.others = 0;
    this.unread = 0;
    this.where = root.name;
    const looking = this.looking = new Set();
    this.tick();
    Host.update();
    const queue = [{ dir: root, path: root.name }];
    let active = 0;
    await new Promise(resolve => {
      const next = () => {
        if (run !== this.run || (!queue.length && !active)) { resolve(); return; }
        while (active < 8 && queue.length) { active++; look(queue.pop()).finally(() => { active--; next(); }); }
      };
      const look = async ({ dir, path }) => {
        looking.add(path);
        try {
          for await (const h of dir.values()) {
            if (run !== this.run) return;
            this.moved();
            this.where = path;
            const full = `${path}/${h.name}`;
            if (h.kind === 'directory') { if (!this.SKIP_DIR.test(h.name)) queue.push({ dir: h, path: full }); }
            else if (Tags.isAudio(h)) this.found.push({ name: h.name, webkitRelativePath: full, handle: h });
            else this.others++;
            if (queue.length && active < 8) next();
          }
        } catch (e) {
          if (run !== this.run) return;
          console.warn('Folder could not be read', path, e);
          this.moved();
          this.unread++;
        } finally { looking.delete(path); }
      };
      next();
    });
    if (run === this.run) await this.walked();
  },

  /* The listing is finished, or whoever's waiting chose to use what it had found. */
  async walked() {
    this.run++;
    this.listing = this.walking = false;
    const files = this.found;
    this.found = [];
    Host.update();
    if (!files.length) {
      Dialog.alert(this.unread ? 'That folder could not be read. Check you can open it in Finder / File Explorer, then try again.'
        : `No music files found there (${this.others.toLocaleString()} other files). Try a different folder.`);
      return;
    }
    await this.use(files);
  },

  cancel() {
    this.run++;
    this.listing = this.walking = false;
    this.found = [];
    Host.update();
  },

  /* Don't wait any longer: carry on with what there is. */
  useFound() {
    if (this.walking) this.walked();
    else this.stopReading?.();
  },

  /* Wait for the workers reading song details, or for useFound: a read from a drive that has
     stopped answering never comes back, and can't be cancelled. */
  async readAll(n, worker) {
    let stopped = false;
    this.tick();
    await Promise.race([
      Promise.all(Array.from({ length: n }, () => worker(() => stopped))),
      new Promise(res => { this.stopReading = res; }),
    ]);
    stopped = true;
    this.stopReading = null;
  },

  /* The real file behind one that walk found (others are real files already). */
  async open(f) { return f.handle ? f.handle.getFile() : f; },

  /* A song's details, by its tags or else its folder and file names. */
  async details(f) {
    if (!f.handle) return Tags.read(f);
    try {
      const file = await f.handle.getFile();
      Object.defineProperty(file, 'webkitRelativePath', { value: f.webkitRelativePath });   // or the folder names are lost
      return { ...await Tags.read(file), file: f };
    } catch (e) {
      console.warn('Song could not be opened', f.name, e);
      return { file: f, title: '', artist: '', album: '', year: null };
    }
  },

  /* A song by an artist on the every-song list (data/hit-artists.js) that isn't on the hit list.
     t: its details from Tags.read. Live takes, sessions and the like are left out. */
  addExtra(file, t) {
    const a = HitArtists.find(t.artist);
    if (!a || !t.title) return;
    const path = (file.webkitRelativePath || file.name).split('/');
    const plain = s => String(s || '').replace(PLAIN_VERSION_RE, '');
    if (ODD_VERSION_RE.test(plain(t.title)) || ODD_VERSION_RE.test(plain(path[path.length - 1]))) return;
    if (EXTRA_SKIP_RE.test(`${t.title} ${t.album || ''} ${path.slice(-3, -1).join(' ')}`)) return;
    const title = plain(t.title).trim() || t.title;
    const e = a.entry;
    const key = `x:${e.keys[0]}|${Hits._normTitle(title)}`;
    // Remasters often carry their own year (2009): use the song's year only if it's from the artist's time.
    const y = +t.year;
    const year = y >= e.from && y <= e.to ? y : Math.round((e.from + e.to) / 2);
    let x = this.extraMap.get(key);
    if (!x) {
      x = { hit: { id: key, artist: a.name, title, year, titleKey: Hits._normTitle(title), artistParts: e.parts, extra: true }, files: [] };
      this.extraMap.set(key, x);
    }
    if (!x.files.includes(file)) x.files.push(file);
  },

  addHit(hit, file) {
    let e = this.hitMap.get(hit.id);
    if (!e) { e = { hit, files: [] }; this.hitMap.set(hit.id, e); }
    if (!e.files.includes(file)) e.files.push(file);
  },

  /* Step 1: match every file's folder/file name against the hit list (instant, no file reading).
     Step 2: open only the files whose names *might* be a hit (e.g. tracks on compilations). */
  async findHits() {
    this.hitMap = new Map();
    this.extraMap = new Map();
    this.hitTracks = []; // or a second folder shows the first one's count while it's scanned
    this.phase = 'matching';
    this.moved();
    this.done = 0;
    this.total = this.files.length;
    Host.update();
    const maybe = [], extraMaybe = [];
    for (let i = 0; i < this.files.length; i++) {
      const f = this.files[i];
      const p = Tags.fromPath(f);
      const parts = (f.webkitRelativePath || f.name).split('/');
      const artists = [p.dashArtist, p.folderArtist, parts.length >= 2 ? parts[parts.length - 2] : ''].filter(Boolean);
      const titles = [p.dashTitle, p.title].filter(Boolean);
      let hit = null;
      for (const a of artists) { for (const t of titles) { hit = Hits.match(a, t); if (hit) break; } if (hit) break; }
      if (hit) this.addHit(hit, f);
      // An every-song artist (data/hit-artists.js), or a Motown or Stax folder: read the file to see.
      else if (artists.some(a => HitArtists.find(a)) || LABEL_PATH_RE.test(f.webkitRelativePath || '')) extraMaybe.push(f);
      else if (titles.some(Hits.titleMightBeHit) || COMPILATION_PATH_RE.test(f.webkitRelativePath || f.name) || titles.some(t => /^(track|audio ?track|piste)\s*\d+$/i.test(t))) maybe.push(f);
      if (i % 2000 === 1999) { this.done = i + 1; Host.update(); await new Promise(r => setTimeout(r, 0)); }
    }
    // Step 2: read the tags of the "maybe" files (capped, so a giant drive stays quick).
    // Each list has its own cap, so a big Motown box set doesn't crowd out the hits found today.
    const pending = [...shuffle(maybe).slice(0, 5000), ...shuffle(extraMaybe).slice(0, 5000)];
    this.phase = 'reading';
    this.done = 0;
    this.total = pending.length;
    Host.update();
    let last = 0;
    const worker = async stopped => {
      while (pending.length && !stopped()) {
        const f = pending.pop();
        const t = await this.details(f);
        if (stopped()) return;
        this.moved();
        const hit = Hits.match(t.artist, t.title);
        if (hit) this.addHit(hit, f);
        else this.addExtra(f, t);
        this.done++;
        if (Date.now() - last > 400) { last = Date.now(); Host.update(); }
      }
    };
    await this.readAll(8, worker);
    this.hitTracks = Array.from(this.hitMap.values()).map(e => {
      const good = e.files.filter(f => !ODD_VERSION_RE.test(f.webkitRelativePath || f.name));
      return { hit: e.hit, files: good.length ? good : e.files, artist: e.hit.artist, title: e.hit.title, year: e.hit.year };
    });
    // Every-song artists' other songs, unless the same song turned up as a listed hit.
    const listed = new Set(this.hitTracks.map(t => `${Hits._normArtist(t.artist)}|${t.hit.titleKey}`));
    for (const x of this.extraMap.values()) {
      if (x.hit.artistParts && [...x.hit.artistParts].some(k => listed.has(`${k}|${x.hit.titleKey}`))) continue;
      this.hitTracks.push({ hit: x.hit, files: x.files, artist: x.hit.artist, title: x.hit.title, year: x.hit.year, extra: true });
    }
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
    const worker = async stopped => {
      while (pending.length && !stopped()) {
        const f = pending.pop();
        this.readSet.add(f);
        const t = await this.details(f);
        if (stopped()) return;
        this.moved();
        if (t.artist && t.title) this.tracks.push({ ...t, files: [f] });
        this.done++;
        if (Date.now() - last > 400) { last = Date.now(); Host.update(); }
      }
    };
    await this.readAll(6, worker);
    this.phase = 'done';
    Host.update();
  },

  hitsInDecades(decades) { return this.hitTracks.filter(t => decades.includes(Math.floor(t.year / 10) * 10)); },

  /* The songs a game can pick from. An every-song artist's other songs are thinned out to about
     EXTRA_PER_ARTIST a time, so 200 Beatles album tracks don't take over the game. */
  EXTRA_PER_ARTIST: 20,
  eligible(mode, decades) {
    if (mode === 'any') return this.tracks;
    const list = this.hitsInDecades(decades), n = new Map();
    for (const t of list) if (t.extra) n.set(t.artist, (n.get(t.artist) || 0) + 1);
    return list.filter(t => !t.extra || Math.random() < this.EXTRA_PER_ARTIST / n.get(t.artist));
  },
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
    this.decades = store.get('bdg-music-decades', DECADES.map(d => d.id));
    // Saved before the 00s, 10s and 20s were added, with every decade ticked: tick the new
    // ones too, once (bdg-music-decades2 remembers it's done, so 60s–90s can be chosen again).
    if (!store.get('bdg-music-decades2', false)) {
      if (this.decades.join() === '1960,1970,1980,1990') { this.decades = DECADES.map(d => d.id); store.set('bdg-music-decades', this.decades); }
      store.set('bdg-music-decades2', true);
    }
    this.startAt = store.get('bdg-music-start', 'intro');
    this.style = store.get('bdg-music-style', 'ladder'); // 'ladder' (½s, 1s, 2s…) | 'classic' (20s clip)
    this.firstClip = store.get('bdg-music-first', 'half'); // 'half' (½ second) | 'one' (1 second)
    this.usedTracks = new Set();
    this.usedArtists = [];
    this.audio = document.getElementById('audio');
    this.clipSeconds = 20;
    this.playing = false;
    MusicLibrary.bind();
    this.audio.onplay = () => { this.playing = true; this.h.update(); };
    this.audio.onpause = () => { this.playing = false; this.h.update(); };
  }

  get ladder() { return this.style === 'ladder'; }
  get steps() { return (MusicGame.LADDERS[this.firstClip] || MusicGame.LADDERS.half).steps; }
  get pts() { return (MusicGame.LADDERS[this.firstClip] || MusicGame.LADDERS.half).pts; }

  destroy() {
    this.dead = true;
    clearTimeout(this.stageTimer);
    clearTimeout(this.beginTimer);
    clearTimeout(this.revealTimer);
    this.stopAudio();
    this.audio.onplay = this.audio.onpause = this.audio.onerror = this.audio.onloadedmetadata = null;
  }

  scoreFor(pid) { return this.phase === 'setup' ? null : (this.scores[pid] || 0); }

  /* ------------------------- Audio ------------------------- */
  stopAudio() {
    this.clipNo = (this.clipNo || 0) + 1;
    clearTimeout(this.clipTimer);
    clearInterval(this.fadeTimer);
    clearInterval(this.cutTimer);
    try { this.audio.pause(); } catch { /* ignore */ }
  }

  playClip(fromClipStart, seconds = this.clipSeconds) {
    const a = this.audio;
    clearTimeout(this.clipTimer);
    clearInterval(this.fadeTimer);
    clearInterval(this.cutTimer);
    a.volume = 1;
    if (fromClipStart) a.currentTime = this.clipStart || 0;
    // The clip's length is timed from when it actually starts playing, so a song that's
    // slow to load from the music drive still gets its full time.
    // (A newer clip, or stopAudio, changes clipNo: then this one mustn't fade anything.)
    const clip = this.clipNo = (this.clipNo || 0) + 1;
    const fadeLater = () => {
      clearTimeout(this.clipTimer);
      this.clipTimer = setTimeout(() => {
        this.fadeTimer = setInterval(() => {
          a.volume = Math.max(0, a.volume - 0.08);
          if (a.volume <= 0.01) { clearInterval(this.fadeTimer); a.pause(); a.volume = 1; }
        }, 100);
      }, seconds * 1000);
    };
    a.play().then(() => {
      if (this.playBlocked) { this.playBlocked = false; this.h.update(); }
      if (seconds && clip === this.clipNo && !this.dead) fadeLater();
    }).catch(e => {
      console.warn('play failed', e);
      if (this.dead || e.name === 'AbortError') return;
      this.playBlocked = true;
      this.h.update();
    });
  }

  /* Play exactly `seconds` of the song from the clip start, then stop dead.
     Timed off the song's own clock, so a slow start doesn't eat into a 1-second clip. */
  playExactly(seconds, onDone) {
    const a = this.audio;
    this.stopAudio();
    a.volume = 1;
    a.currentTime = this.clipStart || 0;
    const end = (this.clipStart || 0) + seconds;
    const started = Date.now();
    // Keep this clip's own timer: a later clip (e.g. a double-click on "Play this bit again")
    // replaces this.cutTimer, and this clip must not cancel that one.
    const timer = setInterval(() => {
      if (this.dead) return clearInterval(timer);
      if (a.currentTime >= end - 0.02 || a.ended || Date.now() - started > seconds * 1000 + 4000) {
        clearInterval(timer);
        try { a.pause(); } catch { /* ignore */ }
        onDone?.();
      }
    }, 15);
    this.cutTimer = timer;
    a.play().then(() => {
      if (this.playBlocked) { this.playBlocked = false; this.h.update(); }
    }).catch(e => {
      console.warn('play failed', e);
      if (e.name === 'AbortError') return; // replaced by a newer clip, whose timer carries on
      clearInterval(timer);
      if (this.dead) return;
      // The clip never started, so it will never finish: don't leave the ladder waiting for it.
      if (this.cutTimer === timer) this.stagePlaying = false;
      this.playBlocked = true;
      this.h.update();
    });
  }

  /* Many songs open with a moment of silence, which would waste a 1-second clip.
     Decode the start of the file and find where the sound begins. Falls back to 0. */
  async soundStart(file) {
    try {
      const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Ctx) return 0;
      const data = await file.slice(0, 1500000).arrayBuffer();
      const ctx = new Ctx(1, 44100, 44100);
      const buf = await Promise.race([
        new Promise((res, rej) => { const pr = ctx.decodeAudioData(data, res, rej); if (pr?.catch) pr.catch(rej); }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000)),
      ]);
      const rate = buf.sampleRate;
      const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
      const win = Math.round(rate * 0.02);
      for (let i = 0; i + win <= buf.length; i += win) {
        let sum = 0;
        for (const ch of chans) for (let j = i; j < i + win; j++) sum += ch[j] * ch[j];
        if (Math.sqrt(sum / (win * chans.length)) > 0.015) return Math.max(0, i / rate - 0.05);
      }
      return 0;
    } catch { return 0; }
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
    // By the time this settles the first song may already be playing: only pause the
    // silence, never the song, and don't undo handlers someone else has set since.
    a.play().then(() => { MusicGame.unlocked = true; if (a.src === url) a.pause(); })
      .catch(e => console.warn('audio unlock failed', e))
      .finally(() => {
        if (a.onplay === null && a.onpause === null) { a.onplay = onplay; a.onpause = onpause; }
        URL.revokeObjectURL(url);
      });
  }

  /* gen: the question this song is for. If another question has started by the time
     it has loaded (a skip, or this one timed out), it must not start playing. */
  loadAndPlay(track, gen = this.qGen) {
    return new Promise(resolve => {
      const a = this.audio;
      if (this.url) URL.revokeObjectURL(this.url);
      let file;
      let settled = false;
      let giveUp;
      const stale = () => settled || this.dead || gen !== this.qGen;
      const onError = () => done(false);
      const onMeta = async () => {
        if (stale()) return done(false);
        const d = a.duration;
        if (!isFinite(d) || d < 45) return done(false); // skip interludes and jingles
        const start = this.startAt === 'middle' ? Math.floor(d * 0.3) : this.ladder ? await this.soundStart(file) : 0;
        if (stale()) return done(false);
        this.clipStart = start;
        // The song is ready: count everyone in before its first bit (beta test).
        clearTimeout(giveUp);
        await this.countIn(stale);
        if (stale()) return done(false);
        if (this.ladder) this.startLadder();
        else this.playClip(true);
        done(true);
      };
      // Once settled (loaded, failed or given up), let go of the element, unless a newer
      // song has already put its own handlers on it.
      const done = ok => {
        if (settled) return;
        settled = true;
        clearTimeout(giveUp);
        if (a.onloadedmetadata === onMeta) a.onloadedmetadata = null;
        if (a.onerror === onError) a.onerror = null;
        resolve(ok);
      };
      const load = f => {
        file = f;
        this.url = URL.createObjectURL(file);
        a.onerror = onError;
        a.onloadedmetadata = onMeta;
        a.src = this.url;
        a.load();
      };
      giveUp = setTimeout(() => done(false), 15000);
      if (!track.file.handle) load(track.file);
      else MusicLibrary.open(track.file).then(f => { if (stale()) done(false); else load(f); }).catch(onError);
    });
  }

  /* "Get ready… 3, 2, 1" on the TV and the phones, with a bip each second, so nobody
     misses the start of the first bit (1 second in Quickest wins). The first song
     gets a longer, bigger one, straight after everyone has pressed Ready. */
  countIn(stale) {
    return new Promise(resolve => {
      let n = this.firstCount ? MusicGame.COUNT_IN_FIRST : MusicGame.COUNT_IN;
      const tick = () => {
        if (stale() || n <= 0) { this.countdown = 0; this.firstCount = false; return resolve(); }
        this.countdown = n;
        Sfx.play('step', n--);
        this.h.update();
        setTimeout(tick, 1000);
      };
      tick();
    });
  }

  /* ------------------------- Questions ------------------------- */
  /* "Which decade?": four decades in a row (from the 1960s to the 2020s), one of them right. */
  decadeQuestion(year) {
    const d = Math.floor(year / 10) * 10, lo = Math.max(1960, d - 30), hi = Math.min(1990, d);
    const start = lo + 10 * Math.floor(Math.random() * ((hi - lo) / 10 + 1));
    const opts = [0, 1, 2, 3].map(k => `${start + 10 * k}s`);
    return { type: 'decade', prompt: 'Which decade is this song from?', opts, correct: (d - start) / 10 };
  }

  /* A song from the hit list: wrong answers come from the hit list too, so they're fair and familiar. */
  buildHitQuestion(t) {
    const h = t.hit;
    const overlaps = x => [...x.artistParts].some(v => h.artistParts.has(v));
    const types = ['artist', 'artist', 'title', 'title'];
    const y = h.year % 10;
    // Skip songs right on a decade boundary. In the quickest-wins game the decade is
    // too easy to guess without listening, so it's left out there.
    // Not for an every-song artist's other songs either: their year is a guess.
    if (y !== 0 && y !== 9 && !this.ladder && !h.extra) types.push('decade');
    const type = pickRandom(types);
    if (type === 'decade') return this.decadeQuestion(h.year);
    if (type === 'artist') {
      const artists = [];
      for (const x of shuffle(Hits.list.filter(x => Math.abs(x.year - h.year) <= 4))) {
        if (artists.length >= 3) break;
        // Not another recording of this same song (e.g. Band Aid II for Band Aid).
        if (overlaps(x) || artists.includes(x.artist) || x.titleKey === h.titleKey) continue;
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
    if (t.year && t.year >= 1960 && t.year <= 2029 && !t.compilation && !this.ladder) types.push('decade');
    const type = pickRandom(types);
    if (type === 'decade') return this.decadeQuestion(t.year);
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
    // Skip can start a new song while the old one's timers are still waiting:
    // they must not reveal the new song or move it on to a longer clip.
    clearTimeout(this.revealTimer);
    clearTimeout(this.stageTimer);
    this.stagePlaying = false;
    const gen = this.qGen = (this.qGen || 0) + 1;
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
      this.answerStage = {};
      this.changes = {};
      this.answerAt = {};
      this.more = new Set();
      this.stage = 0;
      const ok = await this.loadAndPlay(t, gen);
      // The game was left while loading. destroy() already stopped the audio, and the
      // <audio> element may now belong to a new game, so don't touch it.
      if (this.dead || this.h.game !== this || gen !== this.qGen) return;
      if (!ok) continue;
      this.usedArtists.push(t.artist);
      this.phase = 'play';
      this.h.update();
      return;
    }
    Dialog.alert("Sorry — couldn't play songs from that folder. Try a different folder.");
    this.phase = 'setup';
    this.h.update();
  }

  /* ------------------------- Quickest wins (the ladder) -------------------------
     Each song plays for 1 second, then 2, 4, 8 and 16 (always from the same start).
     Answer as soon as you know it: the shorter the clip you heard, the more you score.
     A wrong answer loses 2 points, and changing your answer after hearing more costs 2,
     so tapping at random after 1 second doesn't pay. */
  startLadder() {
    this.stage = 0;
    this.questionAt = Date.now();
    this.playStage();
  }

  playStage() {
    clearTimeout(this.stageTimer);
    this.more = new Set();
    this.stagePlaying = true;
    this.playExactly(this.steps[this.stage], () => {
      this.stagePlaying = false;
      this.h.update();
      this.checkStage();
    });
    this.h.update();
  }

  /* After a clip: once everyone has answered or asked for more, play the next, longer bit. */
  checkStage() {
    if (this.phase !== 'play' || !this.ladder) return;
    const ps = this.h.activePlayers();
    const allAnswered = ps.length && ps.every(p => p.pid in this.answers);
    if (!allAnswered) clearTimeout(this.revealTimer); // e.g. someone new just joined
    if (this.stagePlaying) return;
    clearTimeout(this.stageTimer);
    if (!ps.length) return;
    if (allAnswered) return this.maybeReveal();
    // While the browser is blocking sound, longer clips would play silently and cost points:
    // wait for the TV's "Click to play".
    if (this.playBlocked) return;
    if (ps.every(p => p.pid in this.answers || this.more.has(p.pid))) {
      this.stageTimer = setTimeout(() => { if (this.phase === 'play' && !this.dead) this.nextStage(); }, 700);
    }
  }

  nextStage() {
    this.stage = Math.min(this.stage + 1, this.steps.length - 1);
    this.playStage();
  }

  stagePoints(pid) {
    return Math.max(0, this.pts[this.answerStage[pid]] - 2 * (this.changes[pid] || 0));
  }

  secs(stage) { const s = this.steps[stage]; return s === 0.5 ? 'half a second' : `${s} second${s === 1 ? '' : 's'}`; }
  short(stage) { const s = this.steps[stage]; return s === 0.5 ? '½s' : `${s}s`; }

  /* ------------------------- Actions ------------------------- */
  onAction(p, action, value) {
    if (this.phase === 'setup' && p.host) {
      if (action === 'pickFolder') MusicLibrary.chooseFolder();
      else if (action === 'pickFolderOld') MusicLibrary.choose('musicFolder');
      else if (action === 'pickFiles') MusicLibrary.choose('musicFiles');
      else if (action === 'cancelListing') MusicLibrary.cancel();
      else if (action === 'useFound') MusicLibrary.useFound();
      else if (action === 'style') { this.style = value; store.set('bdg-music-style', value); this.h.update(); }
      else if (action === 'firstClip') { this.firstClip = value; store.set('bdg-music-first', value); this.h.update(); }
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
        // Beta test: everyone presses Ready on their phone first, then a big countdown.
        Speech.say("Name That Tune! Press Ready on your phone when you're ready to listen.", { force: false });
        this.readyPids = new Set();
        this.phase = 'ready';
        this.h.update();
      }
      return;
    }
    if (this.phase === 'ready') {
      if (action === 'ready' && !p.host) { this.readyPids.add(p.pid); this.h.update(); this.checkReady(); }
      else if (action === 'startAnyway' && p.host) this.go();
      return;
    }
    if (this.phase === 'play' && this.ladder) {
      if (action === 'answer' && !p.host) {
        const v = +value;
        if (!(v >= 0 && v < 4)) return;
        const prev = this.answers[p.pid];
        if (prev === v) return;
        // Changing your mind after hearing more costs 2 points; within the same clip it's free.
        if (prev != null && this.stage > this.answerStage[p.pid]) this.changes[p.pid] = (this.changes[p.pid] || 0) + 1;
        this.answers[p.pid] = v;
        this.answerStage[p.pid] = this.stage;
        this.answerAt[p.pid] = Date.now();
        this.h.update();
        this.checkStage();
      } else if (action === 'more' && !p.host) { this.more.add(p.pid); this.h.update(); this.checkStage(); }
      else if (!p.host) return; // the rest are TV buttons
      else if (action === 'nextStage') { if (!this.stagePlaying) this.nextStage(); }
      else if (action === 'replay') {
        clearTimeout(this.stageTimer);
        this.stagePlaying = true;
        this.playExactly(this.steps[this.stage], () => { this.stagePlaying = false; this.h.update(); this.checkStage(); });
        this.h.update();
      }
      else if (action === 'reveal') this.reveal();
      else if (action === 'skip' && p.host) { this.stopAudio(); this.newQuestion(); }
      else if (action === 'unblock' && p.host) this.playStage();
      return;
    }
    if (this.phase === 'play') {
      if (action === 'answer' && !p.host) {
        const v = +value;
        if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
      } else if (!p.host) return; // the rest are TV buttons
      else if (action === 'replay') this.playClip(true);
      else if (action === 'more') this.playClip(false, 15);
      else if (action === 'stop') this.stopAudio();
      else if (action === 'reveal') this.reveal();
      else if (action === 'skip' && p.host) { this.stopAudio(); this.newQuestion(); }
      else if (action === 'unblock' && p.host) this.playClip(true);
      return;
    }
    if (this.phase === 'reveal') {
      if (action === 'next') this.next();
      else if (!p.host) return;
      else if (action === 'more') this.playClip(false, 0);
      else if (action === 'stop') this.stopAudio();
    }
  }

  onPlayersChanged() {
    if (this.phase === 'ready') return this.checkReady(); // someone left: maybe everyone else is ready
    if (this.phase !== 'play') return;
    if (this.ladder) this.checkStage(); else this.maybeReveal();
  }

  /* Everyone still here has pressed Ready: off we go. */
  checkReady() {
    const ps = this.h.activePlayers();
    if (ps.length && ps.every(p => this.readyPids.has(p.pid))) this.go();
  }

  /* Leave the welcome to finish (up to 6 seconds), then find the first song,
     which gets the big countdown. */
  go() {
    if (this.phase !== 'ready') return;
    this.phase = 'loading';
    this.firstCount = true;
    this.h.update();
    const t0 = Date.now();
    const wait = () => {
      if (this.dead || this.h.game !== this) return;
      if (Speech.busy() && Date.now() - t0 < 6000) { this.beginTimer = setTimeout(wait, 200); return; }
      this.newQuestion();
    };
    wait();
  }

  maybeReveal() {
    const ps = this.h.activePlayers();
    // Cancel any countdown first: someone may have changed their mind or just joined.
    clearTimeout(this.revealTimer);
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'play') return;
    clearTimeout(this.revealTimer);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    clearTimeout(this.stageTimer);
    this.stagePlaying = false;
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      const pts = this.ladder ? (correct ? this.stagePoints(pid) : -MusicGame.WRONG) : (correct ? 1 : 0);
      this.scores[pid] = (this.scores[pid] || 0) + pts;
      this.results[pid] = { correct, pts };
    }
    // Quickest wins: a bonus point for the fastest right answer.
    if (this.ladder) {
      const right = Object.keys(this.results).filter(pid => this.results[pid].correct);
      const fastest = right.sort((x, y) => this.answerAt[x] - this.answerAt[y])[0];
      if (fastest) { this.scores[fastest]++; this.results[fastest].pts++; this.results[fastest].fastest = true; }
      // Play the song from the start of the clip so everyone hears it properly.
      this.stopAudio();
      this.playClip(true, 20);
    }
    // Let the song carry on playing while everyone sees the answer.
    else if (this.audio.paused) this.playClip(false, 20);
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
  chipWaiting(p) {
    if (this.phase === 'ready') return p.connected && !this.readyPids.has(p.pid);
    return this.phase === 'play' && p.connected && !(p.pid in this.answers) && !this.more?.has(p.pid);
  }
  chipStatus(p) {
    if (this.phase === 'ready' && this.readyPids.has(p.pid)) return '✓ Ready';
    if (this.phase === 'play' && p.pid in this.answers) return this.ladder ? `✓ ${this.short(this.answerStage[p.pid])}` : '✓';
    if (this.phase === 'play' && this.more?.has(p.pid)) return '🎧 more';
    if (this.phase === 'reveal' && this.results[p.pid]?.correct) return `+${this.results[p.pid].pts}${this.results[p.pid].fastest ? ' ⚡' : ''}`;
    if (this.phase === 'reveal' && this.ladder && this.results[p.pid]) return `−${MusicGame.WRONG}`;
    return '';
  }

  ladderHtml() {
    return `<div class="ladder">${this.steps.map((s, i) => `
      <span class="rung ${i < this.stage ? 'past' : i === this.stage ? 'now' : ''}">${this.short(i)}<small>${this.pts[i]} pts</small></span>`).join('')}
      <span class="rung wrong">✗<small>wrong −${MusicGame.WRONG}</small></span></div>`;
  }

  renderSetup() {
    const L = MusicLibrary;
    const opt = (act, v, label, cur) => `<button class="btn small ${String(cur) === String(v) ? 'on' : ''}" data-act="${act}" data-val="${v}">${label}</button>`;
    let body;
    if (L.listing) {
      const secs = Math.floor((Date.now() - L.listingSince) / 1000);
      const time = secs < 120 ? `${secs} seconds` : secs < 7200 ? `${Math.floor(secs / 60)} minutes` : `${Math.floor(secs / 3600)} hours`;
      const stuck = L.stalled();
      const n = L.found.length;
      if (L.walking) body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.5em">${stuck ? '⚠️ The music drive has stopped answering' : '📂 Looking through your music folder…'}</div>
          ${stuck ? '' : '<div class="progress indeterminate"><div></div></div>'}
          <p class="center"><b style="font-size:1.4em">${n.toLocaleString()}</b> song${n === 1 ? '' : 's'} found so far · ${time}</p>
          <p class="center muted" style="overflow-wrap:anywhere">${stuck ? 'It stopped in' : 'Now in'}: ${esc((stuck && [...L.looking][0]) || L.where)}</p>
          ${stuck ? '<p class="center">Check you can still open the drive in Finder / File Explorer. If it wakes up, this carries on by itself.</p>' : ''}
          <div class="row" style="justify-content:center">
            ${n ? `<button class="btn small ${stuck ? 'primary' : ''}" data-act="useFound">Use the ${n.toLocaleString()} found so far</button>` : ''}
            ${stuck ? '<button class="btn small" data-act="pickFolderOld">Try the old way</button>' : ''}
            <button class="btn small" data-act="cancelListing">Cancel</button></div>
        </div>`;
      else if (stuck) body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.5em">⚠️ This looks stuck</div>
          <p class="center">It has been ${time}. The browser should have handed over the list of songs by now.</p>
          <p class="center">If the list does arrive, this carries on by itself. Otherwise close this tab, check you can open the drive in Finder / File Explorer, then open the game again.
            ${window.showDirectoryPicker ? '' : 'Using Chrome or Edge on this laptop will help: there the game shows a count as it goes.'}</p>
          <div class="row" style="justify-content:center"><button class="btn small" data-act="cancelListing">Cancel</button></div>
        </div>`;
      else body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.5em">📂 Opening your music folder…</div>
          <div class="progress indeterminate"><div></div></div>
          <p class="center">${secs >= 2 ? `${time} so far. ` : ''}The browser is listing every file in the folder before it hands them over.
            On a network drive with a big collection this can take a few minutes. The bar only means it's waiting: it can't tell how far the browser has got.</p>
          <p class="center muted">If the browser asks whether to “upload” the files, press Upload: nothing leaves this laptop.
            Once the list arrives, a second bar shows the search for hits.</p>
          <div class="row" style="justify-content:center"><button class="btn small" data-act="cancelListing">Cancel</button></div>
        </div>`;
    } else if (!L.files.length) {
      body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.6em;text-align:left">1. Choose your music</div>
          <p>Pick a folder of music on this laptop — the shared music drive on the network works too
            (open it in Finder / File Explorer first so it shows up). MP3, M4A and FLAC files work best.</p>
          <p class="muted">Pick the top of the whole collection if you like — the game looks for well-known hits from the 60s to the 2020s
            (and every song by the Beatles and the Motown and Stax artists) and ignores the rest. Your browser may say it will “upload” the files. It won't — the songs never leave this laptop.
            Listing a very big folder can take a minute before anything appears.</p>
          <div class="row">
            <button class="btn primary" data-act="pickFolder" data-primary>📁 Choose a music folder</button>
            <button class="btn" data-act="pickFiles">🎵 …or pick some songs</button>
          </div>
          ${window.showDirectoryPicker ? '<p class="muted">If the browser won\'t let you pick your folder: <button class="btn small" data-act="pickFolderOld">Try the old way</button></p>' : ''}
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
          ${L.stalled() && L.stopReading ? `<p class="center">⚠️ The music drive has stopped answering. Check you can still open it in Finder / File Explorer, or carry on with what's been found.</p>
          <div class="row" style="justify-content:center"><button class="btn small primary" data-act="useFound">Use what's been found</button></div>` : ''}
        </div>`;
    } else {
      const count = d => L.hitsInDecades([d]).length;
      const pool = L.eligible(this.mode, this.decades).length;
      const enough = pool >= 8;
      const decadeBtns = DECADES.map(d =>
        `<button class="btn small ${this.decades.includes(d.id) ? 'on' : ''}" data-act="decade" data-val="${d.id}">${this.decades.includes(d.id) ? '✔ ' : ''}${d.label} (${count(d.id)})</button>`).join('');
      body = `
        <div class="box">
          <p>Found <b>${L.hitTracks.length.toLocaleString()}</b> well-known hits from the 60s to the 2020s${L.hitTracks.some(t => t.extra) ? ` (${L.hitTracks.filter(t => t.extra).length.toLocaleString()} of them other songs by the Beatles, Motown and Stax artists)` : ''} among
            <b>${L.files.length.toLocaleString()}</b> music files.</p>
          ${L.unread ? `<p>⚠️ ${plural(L.unread, 'folder')} couldn't be read, so some songs may be missing. If the drive dropped out, choose the folder again.</p>` : ''}
          <div class="row"><button class="btn small" data-act="pickFolder">📁 Choose a different folder</button>${window.showDirectoryPicker ? '<button class="btn small" data-act="pickFolderOld">Try the old way</button>' : ''}</div>
        </div>
        <div class="box tune-opts"><div>
          <div><b>Which songs?</b></div>
          <div class="opt-group">${opt('mode', 'hits', '⭐ Big hits only', this.mode)}${opt('mode', 'any', '🎲 Anything in the folder', this.mode)}</div>
          <div style="margin-top:.8em"><b>How to play</b></div>
          <div class="opt-group">${opt('style', 'ladder', '⏱ Quickest wins: a tiny clip, then longer', this.style)}${opt('style', 'classic', '🎧 Classic: a 20-second clip', this.style)}</div>
          ${this.ladder ? `<div style="margin-top:.8em"><b>First clip</b></div>
          <div class="opt-group">${opt('firstClip', 'half', '½ second (hard)', this.firstClip)}${opt('firstClip', 'one', '1 second', this.firstClip)}</div>` : ''}
          </div><div>
          ${this.mode === 'hits'
            ? `<div><b>Which decades?</b></div><div class="opt-group">${decadeBtns}</div>`
            : `<p class="muted" style="margin:.4em 0 0">Random songs from a sample of ${L.readSet.size} files — expect some surprises!
                 <button class="btn small" data-act="scanMore">➕ Sample 400 more</button></p>`}
          <div style="margin-top:.8em"><b>Play each song from…</b></div>
          <div class="opt-group">${opt('startAt', 'intro', 'The start (intro)', this.startAt)}${opt('startAt', 'middle', 'The middle (chorus-ish)', this.startAt)}</div>
          <div style="margin-top:.8em"><b>How many songs?</b></div>
          <div class="opt-group">${[5, 10, 15, 20].map(n => opt('rounds', n, n, this.rounds)).join('')}</div>
        </div></div>
        ${enough ? '' : `<div class="box" style="background:#6b2f2f">Not enough songs with that setting (${pool}) — choose more decades or “Anything in the folder”.</div>`}
        <div class="actions tune-start"><button class="btn primary" data-act="begin" ${enough ? 'data-primary' : 'disabled'}>▶ Start Name That Tune</button></div>`;
    }
    return `<div class="stage-title" style="font-size:2em">🎵 Name That Tune</div><div class="setup">${body}</div>`;
  }

  renderHost() {
    if (this.phase === 'setup') return this.renderSetup();
    if (this.phase === 'ready') {
      const waiting = this.h.activePlayers().filter(p => !this.readyPids.has(p.pid)).map(p => p.name);
      return `<div class="stage-title">🎵 Name That Tune</div>
        <div class="stage-sub">Press <b>Ready</b> on your phone. The first song starts when everyone is ready.</div>
        <div class="stage-sub">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone is ready!'}</div>
        <div class="actions"><button class="btn" data-act="startAnyway">▶ Start anyway</button></div>`;
    }
    if (this.phase === 'loading' && this.countdown) {
      return `<div class="stage-sub" style="margin:0">Song ${this.round + 1} of ${this.rounds}</div>
        <div class="stage-title">🎧 ${this.firstCount ? 'Here comes the first song…' : 'Get ready…'}</div>
        <div class="countdown-big${this.firstCount ? ' first' : ''}">${this.countdown}</div>`;
    }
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
      if (!revealing && this.ladder) {
        const waiting = this.h.activePlayers().filter(p => !(p.pid in this.answers) && !this.more.has(p.pid)).map(p => p.name);
        const status = this.stagePlaying ? `🎵 Listen… ${this.secs(this.stage)}`
          : waiting.length ? `Answer now, or ask for more. Waiting for ${esc(listNames(waiting))}…` : 'Here comes a longer bit…';
        return `
          <div class="stage-sub" style="margin:0">Song ${this.round + 1} of ${this.rounds}</div>
          ${this.ladderHtml()}
          ${eq}
          ${this.playBlocked ? '<div class="box" style="background:#6b2f2f;text-align:center">🔇 The browser stopped the song from playing. <button class="btn small primary" data-act="unblock">▶ Click to play</button></div>' : ''}
          <div class="question-text" style="margin-top:0">${esc(this.q.prompt)}</div>
          <div class="answers">${tiles}</div>
          <div class="stage-sub" style="margin-top:1em">${status}</div>
          <div class="actions">
            <button class="btn" data-act="replay">⏮ Play this bit again</button>
            <button class="btn" data-act="nextStage" ${this.stagePlaying ? 'disabled' : ''}>⏩ Play a longer bit</button>
            <button class="btn" data-act="reveal">Show the answer</button>
            <button class="btn small" data-act="skip">Skip this song</button>
          </div>`;
      }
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
          <div class="meta">${esc(t.album || '')}${t.year && !t.extra ? ` · ${t.year}` : ''}</div>
        </div>
        <div class="answers" style="margin-top:1em;font-size:.8em">${tiles}</div>
        ${this.ladder && right.length
          ? `<div class="blind-calls">${right.sort((x, y) => this.answerAt[x.pid] - this.answerAt[y.pid]).map(p => `<span class="blind-call ok">${tokenHtml(p)} ${esc(p.name)}: ${this.short(this.answerStage[p.pid])} · +${this.results[p.pid].pts}${this.results[p.pid].fastest ? ' ⚡ fastest' : ''}</span>`).join('')}</div>`
          : `<div class="stage-sub" style="margin-top:.8em;color:var(--text)">${right.length > 1 && right.length === this.h.activePlayers().length ? '✅ Everybody got that!' : right.length ? `✅ ${esc(listNames(right.map(p => p.name)))} got it!` : '😮 Nobody got that one!'}</div>`}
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
    if (this.phase === 'ready') {
      if (this.readyPids.has(p.pid)) return { kind: 'message', emoji: '✅', head: "You're ready!", text: 'The first song starts when everyone is ready.' };
      return { kind: 'message', emoji: '🎧', head: 'Name That Tune', text: 'Turn up the TV and get comfy. Ready to listen?', buttons: [{ label: "✋ I'm ready!", action: 'ready' }] };
    }
    if (this.phase === 'loading' && this.countdown) return { kind: 'message', emoji: '🎧', head: `Get ready… ${this.countdown}`, text: `Song ${this.round + 1} of ${this.rounds}: listen!` };
    if (this.phase === 'loading') return { kind: 'message', emoji: '🎧', head: 'Get ready…', text: 'Finding a song' };
    if (this.phase === 'play' && this.ladder) {
      const has = p.pid in this.answers;
      const wants = this.more.has(p.pid);
      let note;
      if (has) {
        const pts = this.stagePoints(p.pid);
        note = `Locked in after ${this.secs(this.answerStage[p.pid])}: ${pts} point${pts === 1 ? '' : 's'} if right, −${MusicGame.WRONG} if wrong. Changing it later costs 2.`;
      } else if (this.stagePlaying) note = `Listen… (${this.secs(this.stage)}). Answer now for ${this.pts[this.stage]} points!`;
      else if (wants) note = 'A longer bit is coming…';
      else note = `Know it? Answer now for ${this.pts[this.stage]} points (−${MusicGame.WRONG} if wrong), or ask for a longer bit.`;
      return {
        kind: 'choice',
        title: `🎵 Song ${this.round + 1} of ${this.rounds} · ⏱ ${this.short(this.stage)}`,
        prompt: this.q.prompt,
        layout: 'grid',
        action: 'answer',
        selected: this.answers[p.pid] ?? null,
        note,
        options: this.q.opts.map((o, i) => ({ value: i, label: o, style: i })),
        buttons: has || wants || this.stage >= this.steps.length - 1 ? [] : [{ label: '🎧 Play a longer bit', action: 'more', style: 'blue' }],
      };
    }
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
      const txt = `It was “${esc(t.title)}” by ${esc(t.artist)}${t.year && !t.extra ? ` (${t.year})` : ''}`;
      return {
        kind: 'message',
        mood: r?.correct ? 'good' : 'bad',
        emoji: r?.correct ? (r.fastest ? '⚡' : '✅') : r ? '❌' : '⏭️',
        head: r?.correct ? (this.ladder ? `Correct! +${r.pts}` : 'Correct!') : r ? (this.ladder ? `Not this time: −${MusicGame.WRONG}` : 'Not this time') : 'You missed that one',
        text: txt + (r?.correct && this.ladder ? `<br>You got it after ${this.secs(this.answerStage[p.pid])}${r.fastest ? ', the fastest! (+1 bonus)' : '.'}` : ''),
        html: true,
        buttons: [{ label: 'Next ▶', action: 'next' }],
      };
    }
    const s = this.scores[p.pid] || 0;
    return this.h.overView(this.winners, p, this.ladder ? `You scored ${s} point${s === 1 || s === -1 ? '' : 's'}.` : `You got ${s} right.`);
  }
}

// "Quickest wins": seconds of song played at each stage, and the points for a right
// answer locked in at that stage. The half-second start is harder and worth more.
MusicGame.LADDERS = {
  half: { steps: [0.5, 1, 2, 4, 8, 16], pts: [6, 5, 4, 3, 2, 1] },
  one:  { steps: [1, 2, 4, 8, 16],      pts: [5, 4, 3, 2, 1] },
};
MusicGame.WRONG = 2;                   // points lost for a wrong answer
MusicGame.COUNT_IN = 3;                // seconds of "Get ready… 3, 2, 1" before each song
MusicGame.COUNT_IN_FIRST = 5;          // …and before the first song, once everyone is ready
