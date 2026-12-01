/*
 * Name That Tune — plays clips from your own music collection on the TV.
 * The TV laptop picks a music folder (e.g. the shared music drive on the network);
 * nothing is uploaded anywhere, songs are read directly from the folder.
 */
const MusicLibrary = {
  files: [],
  readSet: new Set(),
  tracks: [],
  scanning: false,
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
        this.scan(400);
      });
    }
  },

  async scan(count) {
    if (this.scanning) return;
    const pending = shuffle(this.files.filter(f => !this.readSet.has(f))).slice(0, count);
    this.scanning = true;
    this.done = 0;
    this.total = pending.length;
    Host.update();
    let lastUpdate = 0;
    const worker = async () => {
      while (pending.length) {
        const f = pending.pop();
        this.readSet.add(f);
        const t = await Tags.read(f);
        if (t.artist && t.title) this.tracks.push(t);
        this.done++;
        if (Date.now() - lastUpdate > 400) { lastUpdate = Date.now(); Host.update(); }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    this.scanning = false;
    Host.update();
  },

  eligible(era) {
    if (era === 'any') return this.tracks;
    return this.tracks.filter(t => t.year && t.year >= 1960 && t.year <= 1999);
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
    this.era = store.get('bdg-music-era', '6099');
    this.startAt = store.get('bdg-music-start', 'intro');
    this.usedFiles = new Set();
    this.usedArtists = [];
    this.audio = document.getElementById('audio');
    this.clipSeconds = 20;
    this.playing = false;
    MusicLibrary.bind();
    this.audio.onplay = () => { this.playing = true; this.h.update(); };
    this.audio.onpause = () => { this.playing = false; this.h.update(); };
  }

  destroy() {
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
    a.play().catch(e => console.warn('play failed', e));
    if (seconds) {
      this.clipTimer = setTimeout(() => {
        this.fadeTimer = setInterval(() => {
          a.volume = Math.max(0, a.volume - 0.08);
          if (a.volume <= 0.01) { clearInterval(this.fadeTimer); a.pause(); a.volume = 1; }
        }, 100);
      }, seconds * 1000);
    }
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
  buildQuestion(t, pool) {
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
    const pool = MusicLibrary.eligible(this.era);
    // Wrong answers come from the same era where possible.
    const distractorPool = pool.length >= 12 ? pool : MusicLibrary.tracks;
    for (let tries = 0; tries < 30; tries++) {
      let candidates = pool.filter(t => !this.usedFiles.has(t.file));
      if (!candidates.length) { this.usedFiles.clear(); candidates = pool; }
      // Avoid the same artist twice in a short space of time.
      const fresh = candidates.filter(t => !this.usedArtists.slice(-6).some(a => a.toLowerCase() === t.artist.toLowerCase()));
      const t = pickRandom(fresh.length ? fresh : candidates);
      this.usedFiles.add(t.file);
      const q = this.buildQuestion(t, distractorPool);
      if (!q) continue;
      this.track = t;
      this.q = q;
      this.answers = {};
      this.results = {};
      const ok = await this.loadAndPlay(t);
      if (this.h.game !== this) return;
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
      else if (action === 'scanMore') MusicLibrary.scan(400);
      else if (action === 'rounds') { this.rounds = +value; store.set('bdg-music-rounds', this.rounds); this.h.update(); }
      else if (action === 'era') { this.era = value; store.set('bdg-music-era', value); this.h.update(); }
      else if (action === 'startAt') { this.startAt = value; store.set('bdg-music-start', value); this.h.update(); }
      else if (action === 'begin') {
        if (MusicLibrary.eligible(this.era).length < 8) return;
        Speech.say("Name That Tune! Listen carefully, then answer on your device.", { force: false });
        setTimeout(() => this.newQuestion(), Speech.mode === 'off' ? 0 : 3500);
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
          <p class="muted">Your browser may say it will “upload” the files. It won't — the songs never leave this laptop.
            Only a sample of songs is read, so a big collection is fine.</p>
          <div class="row">
            <button class="btn primary" data-act="pickFolder" data-primary>📁 Choose a music folder</button>
            <button class="btn" data-act="pickFiles">🎵 …or pick some songs</button>
          </div>
        </div>`;
    } else if (L.scanning) {
      body = `
        <div class="box">
          <div class="stage-title" style="font-size:1.6em">Reading song details…</div>
          <div class="progress"><div style="width:${L.total ? (100 * L.done) / L.total : 0}%"></div></div>
          <p class="center muted">${L.done} of ${L.total} songs checked (from ${L.files.length.toLocaleString()} in the folder)</p>
        </div>`;
    } else {
      const strict = L.eligible('6099').length;
      const enough = L.eligible(this.era).length >= 8;
      body = `
        <div class="box">
          <p>Found <b>${L.files.length.toLocaleString()}</b> songs. Checked a random <b>${L.readSet.size.toLocaleString()}</b>:
            <b>${L.tracks.length}</b> have song details, and <b>${strict}</b> of those are tagged as 1960–1999.</p>
          <div class="row">
            <button class="btn small" data-act="scanMore">➕ Check another 400 songs</button>
            <button class="btn small" data-act="pickFolder">📁 Choose a different folder</button>
          </div>
        </div>
        <div class="box">
          <div><b>Which songs?</b></div>
          <div class="opt-group">${opt('era', '6099', `1960–1999 only (${strict})`, this.era)}${opt('era', 'any', `Any year (${L.tracks.length})`, this.era)}</div>
          <div style="margin-top:.8em"><b>Play each song from…</b></div>
          <div class="opt-group">${opt('startAt', 'intro', 'The start (intro)', this.startAt)}${opt('startAt', 'middle', 'The middle (chorus-ish)', this.startAt)}</div>
          <div style="margin-top:.8em"><b>How many songs?</b></div>
          <div class="opt-group">${[5, 10, 15, 20].map(n => opt('rounds', n, n, this.rounds)).join('')}</div>
        </div>
        ${enough ? '' : '<div class="box" style="background:#6b2f2f">Not enough songs with that setting — try “Any year” or check more songs.</div>'}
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
