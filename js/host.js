/*
 * The TV screen. Owns all game state; players' devices just show whatever
 * "view" the host sends them and send back button presses.
 */
const HOST_ACTOR = { pid: '__host', host: true, name: 'TV' };

const GAME_LIST = [
  { id: 'trivia-quick', title: '🎓 Christmas Quiz — quick', desc: 'Multiple choice. First to 3 cheeses.', make: h => new TriviaGame(h, 3) },
  { id: 'trivia-full',  title: '🎓 Christmas Quiz — full',  desc: 'Win a cheese in all 6 categories to win.', make: h => new TriviaGame(h, 6) },
  { id: 'trivia-hard',  title: '🧠 Christmas Quiz — buzz in', desc: 'Harder: answers hidden. Buzz in to win cheeses.', make: h => new TriviaGame(h, 3, true) },
  { id: 'bluff-5',      title: '🤥 Bluff — 5 words',        desc: 'Invent fake meanings for strange words. Fool the family!', make: h => new BluffGame(h, 5) },
  { id: 'bluff-8',      title: '🤥 Bluff — 8 words',        desc: 'The longer game of fibbing.', make: h => new BluffGame(h, 8) },
  { id: 'musicquiz',    title: '🎤 Music Quiz',              desc: '16 questions on 60s, 70s, 80s and 90s music.', make: h => new MusicQuizGame(h, 16) },
  { id: 'musicquiz-hard', title: '🧠 Music Quiz — buzz in',  desc: 'Harder: answers hidden. Buzz in for 3 points.', make: h => new MusicQuizGame(h, 16, true) },
  { id: 'music',        title: '🎵 Name That Tune',          desc: 'Clips from your own music collection, played on the TV.', make: h => new MusicGame(h) },
];

const Host = {
  code: null,
  players: [],
  trophies: {},
  game: null,
  net: null,
  netStatus: 'connecting',
  lastViews: new Map(),
  _pending: false,

  start() {
    document.title = 'Boxing Day Games — TV';
    const saved = store.get('bdg-host', null);
    this.code = (PARAMS.get('code') || saved?.code || makeCode()).toUpperCase();
    this.players = (saved?.players || []).map(p => ({ ...p, connected: false, lastSeen: 0 }));
    this.trophies = saved?.trophies || {};
    Speech.init();
    Speech.mode = store.get('bdg-speech', 'question');
    Speech.onVoices = () => { if (!this.game) this.update(); };
    Awake.init();
    this.save();
    this.connect();
    this.bindUi();
    setInterval(() => this.checkTimeouts(), 3000);
    this.update();
  },

  connect() {
    if (this.net) this.net.destroy();
    this.net = Net.host(this.code, {
      onMessage: (pid, msg) => this.onMessage(pid, msg),
      onDisconnect: pid => this.setConnected(pid, false),
      onStatus: s => { this.netStatus = s; this.renderHeader(); },
    });
  },

  newCode() {
    this.code = makeCode();
    this.save();
    this.connect();
    this.update();
  },

  save() {
    store.set('bdg-host', {
      code: this.code,
      players: this.players.map(({ pid, name, token }) => ({ pid, name, token })),
      trophies: this.trophies,
    });
  },

  joinUrl() {
    const base = location.href.split('#')[0].split('?')[0];
    const extra = (LOCAL_MODE ? '&local' : '') + (PARAMS.get('peerserver') ? '&peerserver=' + PARAMS.get('peerserver') : '');
    return `${base}?join=${this.code}${extra}`;
  },

  /* ------------------------- Players ------------------------- */
  player(pid) { return this.players.find(p => p.pid === pid); },
  activePlayers() { return this.players.filter(p => p.connected); },
  freeToken() {
    const used = new Set(this.players.map(p => p.token));
    for (let i = 0; i < TOKENS.length; i++) if (!used.has(i)) return i;
    return this.players.length % TOKENS.length;
  },

  onMessage(pid, msg) {
    let p = this.player(pid);
    if (msg.type === 'hello') {
      const name = cleanName(msg.name) || 'Player';
      if (!p) {
        p = { pid, name, token: this.freeToken(), connected: true, lastSeen: Date.now() };
        this.players.push(p);
      } else p.name = name;
      p.connected = true;
      p.lastSeen = Date.now();
      this.lastViews.delete(pid);
      this.save();
      this.game?.onPlayersChanged?.();
      this.update();
      return;
    }
    if (!p) { this.net.send(pid, { type: 'who' }); return; }
    p.lastSeen = Date.now();
    if (!p.connected) this.setConnected(pid, true);
    if (msg.type === 'ping') { this.net.send(pid, { type: 'pong' }); return; }
    if (msg.type === 'act') this.onAction(p, msg.action, msg.value);
  },

  setConnected(pid, on) {
    const p = this.player(pid);
    if (!p || p.connected === on) return;
    p.connected = on;
    if (on) this.lastViews.delete(pid);
    this.game?.onPlayersChanged?.();
    this.update();
  },

  checkTimeouts() {
    const now = Date.now();
    for (const p of this.players) {
      if (p.connected && !LOCAL_MODE && now - p.lastSeen > 13000) this.setConnected(p.pid, false);
    }
  },

  removePlayer(pid) {
    this.players = this.players.filter(p => p.pid !== pid);
    this.lastViews.delete(pid);
    this.net.send(pid, { type: 'removed' });
    this.save();
    this.game?.onPlayersChanged?.();
    this.update();
  },

  /* ------------------------- Actions ------------------------- */
  onAction(actor, action, value) {
    if (action === 'startGame') {
      if (!this.game) this.startGame(value);
      return;
    }
    if (action === 'menu') {
      if (this.game && (actor.host || this.game.over)) this.endGame();
      return;
    }
    if (action === 'again') {
      if (this.game && this.game.over) this.startGame(this.game.gameId);
      return;
    }
    // Let everyone see the answer (and hear it read out) before a phone can move things on.
    if (action === 'next' && !actor.host && this.game?.revealedAt && Date.now() - this.game.revealedAt < 3000) return;
    this.game?.onAction(actor, action, value);
  },

  startGame(id) {
    const def = GAME_LIST.find(g => g.id === id);
    if (!def) return;
    Speech.stop();
    this.game?.destroy?.();
    this.game = def.make(this);
    this.game.gameId = id;
    this.update();
  },

  endGame() {
    this.game?.destroy?.();
    this.game = null;
    Speech.stop();
    this.update();
  },

  /* Called by a game once it has finished. */
  finishGame(winnerPids) {
    for (const pid of winnerPids) {
      const p = this.player(pid);
      if (p) this.trophies[p.name] = (this.trophies[p.name] || 0) + 1;
    }
    this.save();
  },

  trophyCount(p) { return this.trophies[p.name] || 0; },

  /* ------------------------- Update & views ------------------------- */
  update() {
    if (this._pending) return;
    this._pending = true;
    queueMicrotask(() => {
      this._pending = false;
      this.render();
      this.pushViews();
    });
  },

  pushViews() {
    for (const p of this.players) {
      if (!p.connected) continue;
      let view = this.game ? this.game.viewFor(p) : this.lobbyView(p);
      const t = TOKENS[p.token % TOKENS.length];
      const score = this.game?.scoreFor ? this.game.scoreFor(p.pid) : null;
      view = { ...view, me: { name: p.name, emoji: t.emoji, color: t.color, score, trophies: this.trophyCount(p) } };
      const json = JSON.stringify(view);
      if (this.lastViews.get(p.pid) === json) continue;
      this.lastViews.set(p.pid, json);
      this.net.send(p.pid, { type: 'view', view });
    }
  },

  lobbyView() {
    return {
      kind: 'choice',
      title: "You're in! 🎉",
      prompt: 'Pick a game — or wait for someone else to choose one',
      layout: 'list',
      action: 'startGame',
      install: true,
      options: GAME_LIST.map((g, i) => ({ value: g.id, label: g.title, note: g.desc, style: i })),
    };
  },

  /* ------------------------- Rendering ------------------------- */
  bindUi() {
    const app = $('#app');
    app.addEventListener('click', e => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      const val = el.dataset.val;
      switch (act) {
        case 'speech': Speech.mode = val; store.set('bdg-speech', val); if (val !== 'off') Speech.say('Speech is on.', { force: true }); this.update(); return;
        case 'remove': this.removePlayer(val); return;
        case 'newcode': if (confirm('Make a new join code? Everyone will need to join again.')) this.newCode(); return;
        case 'fullscreen': document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); return;
        case 'menu':
          if (this.game && !this.game.over && !confirm('Stop this game and go back to the menu?')) return;
          this.endGame(); return;
        case 'testVoice': Speech.say('Hello! This is how I will read the questions. Merry Christmas!', { force: true }); return;
        case 'rate': Speech.setRate(+val); Speech.say('This is my new speed.', { force: true }); this.update(); return;
        case 'resetTrophies': if (confirm('Reset the trophy count?')) { this.trophies = {}; this.save(); this.update(); } return;
      }
      this.onAction(HOST_ACTOR, act, val);
    });
    app.addEventListener('change', e => {
      if (e.target.id === 'voicePick') {
        Speech.setVoice(e.target.value);
        Speech.say('Hello! This is my voice.', { force: true });
        e.target.blur();
        this.update();
      }
    });
    // A re-render would close the voice list while it's open, so wait until it's closed.
    app.addEventListener('focusout', e => { if (e.target.id === 'voicePick' && this._deferRender) this.update(); });
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea, select')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const btn = $('#app [data-primary]');
        if (btn) { e.preventDefault(); btn.click(); }
      }
    });
  },

  render() {
    const app = $('#app');
    this._deferRender = document.activeElement?.id === 'voicePick';
    if (this._deferRender) return;
    const main = this.game ? this.game.renderHost() : this.renderLobby();
    app.innerHTML = `
      <div class="host">
        <header id="hostHeader">${this.headerHtml()}</header>
        <main>${main}</main>
        <footer>${this.footerHtml()}</footer>
      </div>`;
    if (!this.game) this.drawQr();
    this.game?.afterRender?.();
  },

  renderHeader() {
    const h = $('#hostHeader');
    if (h) h.innerHTML = this.headerHtml();
  },

  headerHtml() {
    const statusText = {
      connecting: 'Connecting…', ready: 'Online', reconnecting: 'Reconnecting…',
      'code-busy': 'Waiting for code to free up…',
    }[this.netStatus] || this.netStatus;
    const ok = this.netStatus === 'ready';
    const joinBits = this.game
      ? `<div class="joininfo">Join: <b>${esc(this.code)}</b></div>`
      : '';
    return `
      <div class="brand">🎄 Boxing Day Games <span class="ver-inline">${APP_VERSION}</span></div>
      ${joinBits}
      <div class="tools">
        <span class="status-pill ${ok ? 'ok' : ''}">${esc(statusText)}${LOCAL_MODE ? ' (local test)' : ''}</span>
        ${this.netStatus !== 'ready' && this.net?.idTakenTries() > 3 ? '<button class="btn small" data-act="newcode">New code</button>' : ''}
        ${this.game ? '<button class="btn small" data-act="menu">☰ Menu</button>' : ''}
        <button class="btn small" data-act="fullscreen" title="Full screen">⛶</button>
      </div>`;
  },

  footerHtml() {
    if (!this.players.length) return '<span class="muted">Nobody has joined yet</span>';
    return this.players.map(p => {
      const score = this.game?.scoreFor ? this.game.scoreFor(p.pid) : null;
      const extra = this.game?.chipExtra ? this.game.chipExtra(p) : '';
      const status = this.game?.chipStatus ? this.game.chipStatus(p) : '';
      const waiting = this.game?.chipWaiting ? this.game.chipWaiting(p) : false;
      const trophies = !this.game && this.trophyCount(p) ? ` <span title="Games won">🏆${this.trophyCount(p)}</span>` : '';
      return `<div class="chip ${p.connected ? '' : 'off'} ${waiting ? 'waiting' : ''}">
        ${tokenHtml(p)} <span>${esc(p.name)}</span>${trophies}
        ${extra}
        ${score != null ? `<span class="score">${score}</span>` : ''}
        ${status ? `<span class="status ${String(status).startsWith('−') ? 'neg' : ''}">${status}</span>` : ''}
      </div>`;
    }).join('');
  },

  renderLobby() {
    const players = this.players.length
      ? this.players.map(p => `
          <div class="p ${p.connected ? '' : 'off'}">
            ${tokenHtml(p)}<span class="name">${esc(p.name)}</span>
            ${this.trophyCount(p) ? `<span title="Games won">🏆 ${this.trophyCount(p)}</span>` : ''}
            <span class="dot" title="${p.connected ? 'Connected' : 'Not connected'}"></span>
            <button class="x" data-act="remove" data-val="${esc(p.pid)}" title="Remove">✕</button>
          </div>`).join('')
      : '<div class="muted">Scan the code with each phone, laptop or iPad to join.</div>';
    const speechBtn = (v, label) => `<button class="btn small ${Speech.mode === v ? 'gold' : ''}" data-act="speech" data-val="${v}">${label}</button>`;
    return `
      <div class="lobby">
        <div>
          <div class="joinbox">
          <div class="section-h">Scan to join</div>
          <div class="qr" id="qr"></div>
          <div style="margin-top:.6em">or go to <span class="url">${esc(this.joinUrl().replace(/\?.*$/, ''))}</span></div>
          <div>and enter the code</div>
          <div class="code">${esc(this.code)}</div>
          </div>
          <div class="speechbox">
            <div class="section-h">Read questions aloud</div>
            <div class="row">
              ${speechBtn('off', '🔇 Off')}${speechBtn('question', '🔈 Questions')}${speechBtn('all', '🔊 Questions + answers')}
            </div>
            ${this.voiceHtml()}
          </div>
        </div>
        <div>
          <div class="section-h row" style="justify-content:space-between">Players
            ${Object.keys(this.trophies).length ? '<button class="btn small" data-act="resetTrophies">Reset 🏆</button>' : ''}</div>
          <div class="players-list ${this.players.length > 4 ? 'two' : ''}">${players}</div>
          <div class="section-h">Choose a game</div>
          <div class="games">
            ${GAME_LIST.map(g => `<button class="gamecard" data-act="startGame" data-val="${g.id}"><div class="t">${g.title}</div><div class="d">${esc(g.desc)}</div></button>`).join('')}
          </div>
        </div>
      </div>`;
  },

  voiceHtml() {
    if (!('speechSynthesis' in window) || Speech.mode === 'off') return '';
    const cur = Speech.voiceName;
    const short = n => n.replace(/^(Microsoft|Google)\s+/, '').replace(/\s+-\s+English.*$/, '');
    const opts = Speech.voices.map(v =>
      `<option value="${esc(v.name)}" ${v.name === cur ? 'selected' : ''}>${esc(short(v.name))} (${esc(v.lang)})</option>`).join('');
    const rateBtn = (r, label) => `<button class="btn small ${Math.abs(Speech.rate - r) < 0.01 ? 'gold' : ''}" data-act="rate" data-val="${r}">${label}</button>`;
    return `
      <div class="row voice-row">
        <label for="voicePick">Voice</label>
        <select id="voicePick">
          <option value="" ${cur ? '' : 'selected'}>Automatic${Speech.voice && !cur ? ` (${esc(short(Speech.voice.name))})` : ''}</option>
          ${opts}
        </select>
        <button class="btn small" data-act="testVoice">▶ Test</button>
        ${rateBtn(0.8, '🐢 Slower')}${rateBtn(0.92, 'Normal')}${rateBtn(1.05, 'Faster')}
      </div>
      <div class="muted voice-tip">Voices come from this laptop's browser. Edge has the most natural ones; on a Mac, add more in System Settings ▸ Accessibility ▸ Spoken Content.</div>`;
  },

  drawQr() {
    const el = $('#qr');
    if (!el || typeof qrcode === 'undefined') return;
    const qr = qrcode(0, 'M');
    qr.addData(this.joinUrl());
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  },

  /* Shared bits of host UI the games use. */
  standingsHtml(scores, winners) {
    const rows = this.players
      .map(p => ({ p, s: scores[p.pid] || 0 }))
      .sort((a, b) => b.s - a.s);
    return `<div class="result-list">${rows.map(({ p, s }) => `
      <div class="result-row ${winners.includes(p.pid) ? 'win' : ''}">
        ${tokenHtml(p)}<span class="name">${esc(p.name)} ${winners.includes(p.pid) ? '🏆' : ''}</span><span class="pts">${s}</span>
      </div>`).join('')}</div>`;
  },

  overActionsHtml() {
    return `<div class="actions">
      <button class="btn primary" data-act="again" data-primary>🔁 Play again</button>
      <button class="btn" data-act="menu">☰ Back to the games menu</button>
    </div>`;
  },

  overView(winners, p, extraText = '') {
    const names = winners.map(pid => this.player(pid)?.name).filter(Boolean);
    const iWon = winners.includes(p.pid);
    return {
      kind: 'message',
      mood: iWon ? 'good' : '',
      emoji: iWon ? '🏆' : '🎉',
      head: iWon ? (winners.length > 1 ? 'You tied for the win!' : 'You won!') : `${listNames(names)} won!`,
      text: extraText,
      buttons: [
        { label: '🔁 Play again', action: 'again', style: 'gold' },
        { label: '☰ Back to games menu', action: 'menu', style: 'blue' },
      ],
    };
  },
};

/* Pick winners: highest score, ignoring nobody-scored. */
function topScorers(scores, pids) {
  const max = Math.max(0, ...pids.map(pid => scores[pid] || 0));
  if (max === 0) return [];
  return pids.filter(pid => (scores[pid] || 0) === max);
}
