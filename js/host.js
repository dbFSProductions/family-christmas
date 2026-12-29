/*
 * The TV screen. Owns all game state; players' devices just show whatever
 * "view" the host sends them and send back button presses.
 */
const HOST_ACTOR = { pid: '__host', host: true, name: 'TV' };

/* ⚙️ Settings → "How to get your own keys": for families whose voucher has run out. */
const KEYS_GUIDE = `🔑 Your own voice keys
Your own keys keep the natural voices going after a voucher. Both have a free plan to start with.

ElevenLabs (characterful voices)
1. Sign up at elevenlabs.io.
2. Open Developers → API Keys and create a key.
3. Copy the key.

Azure (natural voices)
1. Sign up at portal.azure.com.
2. Create a Speech service and pick the free (F0) plan.
3. Under Keys and Endpoint, copy Key 1 and the Location (e.g. uksouth).

Then, in ⚙️ Settings: remove the voucher, pick ElevenLabs or Azure as the TV voice, and paste the key in. It’s kept only in this laptop’s browser.`;

function settingsChoice(selected) {
  return `class="btn${selected ? ' gold' : ''}" aria-pressed="${selected}"`;
}

// Line icons inherit the control colour, including the selected state.
function lobbyIcon(name) {
  const paths = {
    tree: 'M12 2 6 9h3l-5 6h4l-5 5h18l-5-5h4l-5-6h3zM12 20v3',
    crown: 'M3 18h18l-1.5-10-4.5 4.5L12 5l-3 7.5L4.5 8zm0 3h18',
    star: 'm12 2 3.1 6.4 7 1-5 4.9 1.2 7-6.3-3.4-6.3 3.4 1.2-7-5-4.9 7-1z',
    gamepad: 'M7 6h10q3 0 4 5l1 6q0 4-3 2l-4-4H9l-4 4q-3 2-3-2l1-6q1-5 4-5zM6 11h4m-2-2v4m7-1h.1m2.5-2h.1M12 6V3h3',
    phone: 'M7 2h10q1 0 1 1v18q0 1-1 1H7q-1 0-1-1V3q0-1 1-1zM10 5h4m-3 14h2',
    full: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
    unfull: 'M8 4v5H3m13-5v5h5M8 20v-5H3m13 5v-5h5',   // corners pointing in: leave full screen
    gear: 'M10 2h4l.6 2.5 2 .9 2.3-1.2 2.8 3-1.2 2.1.8 2.1 1.2.3v2.2l-2 .6-.9 2 1.1 2-2.9 2.5-2.2-1.3-1.9.7L13 22h-3l-.7-2.3-2-.9L5 20l-2.6-2.8 1.4-2.3-.7-2L1.5 12V9.5l2.2-.6.7-1.8L3.5 5 6 3.5l2.1 1.3 1.4-.5zM16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0',

    sliders: 'M3 6h3m5 0h10M3 18h10m5 0h3M8.5 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M15.5 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5',
    mute: 'M3 9h4l5-5v16l-5-5H3zM16 10l5 5m0-5-5 5',
    trophy: 'M6 3h12v5a6 6 0 0 1-12 0zM6 5H2q0 6 5 6m11-6h4q0 6-5 6M12 14v4m-5 3 2-3h6l2 3z',
    question: 'M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-5 4v-4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM9.6 8a2.5 2.3 0 1 1 4.1 2q-1.7 1-1.7 2m0 2.6v.1',
    answers: 'M16 10V6a3 3 0 0 0-3-3H5a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3v3l4-3h1m0-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-3a2 2 0 0 1-2-2zM13.5 14.5l1.6 1.6 3.4-3.4',
    browser: 'M4 16V5h16v11M2 19h20l-2-3H4z',
    azure: 'M7 19a5 5 0 0 1-1-10 6.5 6.5 0 0 1 12.6 1A4.5 4.5 0 0 1 18 19z',
    eleven: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6',
    prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', play: 'M6 4l13 8-13 8z',
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${name === 'play' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

const GAME_LIST = [
  // Snakes & Questions first: the family's favourite (beta test), simple to pick up.
  { id: 'snakes-quick', title: '🐍 Snakes & Questions — quick', desc: 'Board on the TV, dice on your phone. One piece each: first to the top wins. About half an hour.', rules: ["Roll the dice on your phone and your piece moves.", "On a question square, the others read you a question from their phones. Wrong, and you go back.", "Snakes slide you down. Ladders take you up, if you answer a question at the top.", "Land on someone's piece (not on a safe square) and it goes back to the start.", "The first to the finish wins, if you answer a final question the others choose. Roll too many and you bounce back."],
    make: h => new SnakesGame(h, 1),
    card: { art: 'snakes', title: 'Snakes & Questions', desc: 'Race to the top with one piece, or two.', btn: 'Quick', wide: true } },
  { id: 'snakes',       title: '🐍 Snakes & Questions — full',  desc: 'Two pieces each, and you need both at the top. About an hour.', rules: ["Roll the dice on your phone and move one of your two pieces.", "On a question square, the others read you a question from their phones. Wrong, and you go back.", "Snakes slide you down. Ladders take you up, if you answer a question at the top.", "Land on someone's piece (not on a safe square) and it goes back to the start.", "Get both pieces to the finish to win, answering a final question the others choose for the last one. Roll too many and you bounce back."],
    make: h => new SnakesGame(h, 2), card: { btn: 'Full' } },
  { id: 'cake-quick',   title: '🍰 Trivial Pursuit Board Game — quick', desc: 'A snowy village in 3D on the TV, dice on your phone. Win 3 cake slices, then answer one in the middle. About 40 minutes.', rules: ["Roll the dice on your phone, then choose where to go.", "Answer the question right and you roll again.", "Answer right on a cake square to win its slice of cake.", "With 3 slices, head for the market square in the middle and answer the final question to win."],
    make: h => new CakeGame(h, 3),
    card: { art: 'village', title: 'Trivial Pursuit Board Game', desc: 'Win 3 or 6 cake slices, then face the final question.', btn: 'Quick', wide: true } },
  { id: 'cake',         title: '🍰 Trivial Pursuit Board Game — full',  desc: 'The same, but you need all 6 cake slices. A long game: 1½ hours or more.', rules: ["Roll the dice on your phone, then choose where to go.", "Answer the question right and you roll again.", "Answer right on a cake square to win its slice of cake.", "With all 6 slices, head for the market square in the middle and answer the final question to win."],
    make: h => new CakeGame(h, 6), card: { btn: 'Full' } },
  { id: 'trivia-quick', title: '🎓 Triv Purs Questions Only — quick', desc: 'Pick from 4: right +2. 6 points in a category wins its 🍰. First to 3 🍰 wins.', rules: ["Take turns to choose a category.", "Everyone answers on their phone, picking from 4 answers.", "A right answer scores 2 points in that category. 6 points wins its 🍰.", "The first to win 3 🍰 wins the game."],
    make: h => new TriviaGame(h, 3),
    card: { art: 'quiz', title: 'Triv Purs Questions Only', desc: 'Score 6 points in a category to win a slice of cake.', btn: 'Quick', wide: true } },
  { id: 'trivia-full',  title: '🎓 Triv Purs Questions Only — full',  desc: 'Same rules, but you need all 6 🍰 to win. A longer game.', rules: ["Take turns to choose a category.", "Everyone answers on their phone, picking from 4 answers.", "A right answer scores 2 points in that category. 6 points wins its 🍰.", "The first to win all 6 🍰 wins the game."],
    make: h => new TriviaGame(h, 6), card: { btn: 'Full' } },
  { id: 'trivia-hard',  title: '🧠 Triv Purs Questions Only — buzz in', desc: 'Answers hidden. Buzz, then the first letter: +3 right, −1 wrong. First to 3 🍰 wins.', rules: ["Take turns to choose a category. The answers are hidden.", "Know it? Buzz, then give the first letter: right is +3.", "Wrong or too slow: −1, and you sit out that question.", "If nobody gets it, the rest pick from the 4 answers for +1.", "6 points in a category wins its 🍰. First to win 3 🍰 wins."],
    make: h => new TriviaGame(h, 3, true), card: { btn: 'Buzz in' } },
  { id: 'bluff-5',      title: '🤥 Bluff — 5 words',        desc: 'Fake meanings for odd words: fool the family. Most points after 5 words wins.', rules: ["The TV shows an odd word hardly anyone knows.", "Everyone makes up a meaning on their phone. Make it convincing!", "Then vote for the meaning you think is real.", "+2 for spotting the real one, and +1 for everyone you fool.", "Most points after 5 words wins."],
    make: h => new BluffGame(h, 5),
    card: { art: 'bluff', title: 'Bluff', desc: 'Make up convincing definitions and fool the family.', btn: '5 words', wide: true } },
  { id: 'bluff-8',      title: '🤥 Bluff — 8 words',        desc: 'The same, but over 8 words. Most points wins.', rules: ["The TV shows an odd word hardly anyone knows.", "Everyone makes up a meaning on their phone. Make it convincing!", "Then vote for the meaning you think is real.", "+2 for spotting the real one, and +1 for everyone you fool.", "Most points after 8 words wins."],
    make: h => new BluffGame(h, 8), card: { btn: '8 words' } },
  { id: 'musicquiz',    title: '🎤 Music Quiz',              desc: '16 questions, 60s–2000s. Pick from 4 answers: right +1. Highest score wins.', rules: ["16 questions about songs from the 1960s to the 2000s.", "Everyone answers on their phone, picking from 4 answers.", "A right answer is +1. The highest score wins."],
    make: h => new MusicQuizGame(h, 16),
    card: { art: 'music-quiz', title: 'Music Quiz', desc: '16 questions from the 1960s to the 2000s.', btn: 'Pick from 4' } },
  { id: 'musicquiz-hard', title: '🧠 Music Quiz — buzz in',  desc: '16 questions, answers hidden. Buzz: +3 right, −1 wrong. Highest score wins.', rules: ["16 questions about songs from the 1960s to the 2000s. The answers are hidden.", "Know it? Buzz, then give the first letter: right is +3.", "Wrong or too slow: −1, and you sit out that question.", "If nobody gets it, everyone else picks from the 4 answers for +1.", "The highest score wins."],
    make: h => new MusicQuizGame(h, 16, true), card: { btn: 'Buzz in' } },
  { id: 'brothers',     title: '👬 Brothers… or not Brothers?',  desc: 'A quick one: 10 bands. Are they really related? Right +1. Highest score wins.', rules: ["10 bands. Are they really related?", "For each band, answer on your phone: related, not related, or only some of them.", "A right answer is +1. The highest score wins."],
    make: h => new BrothersGame(h, 10),
    card: { art: 'brothers', title: 'Brothers… or not Brothers?', desc: 'Are they really related?', btn: 'Start' } },
  { id: 'music',        title: '🎵 Name That Tune',          desc: 'Songs from your own music. Name it from the shortest clip. Highest score wins.', make: h => new MusicGame(h),
    card: { art: 'jukebox', title: 'Name That Tune', desc: 'Guess songs from your own music collection.', btn: 'Play', wide: true } },
];

function rulesListHtml(rules) { return `<ul class="rules-list">${rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`; }

/* "How to play": shown before a game when the voice is off (Host.chooseGame).
   Ready, on the TV or any phone, starts the game itself. */
class RulesCard {
  constructor(host, def) {
    this.h = host;
    this.def = def;
    this.over = false;
  }
  onAction(actor, action) {
    if (action === 'rulesReady') this.h.startGame(this.def.id);
  }
  renderHost() {
    return `<div class="rules-card">
        <div class="winner">How to play</div>
        <div class="stage-sub rules-game">${esc(this.def.title)}</div>
        ${rulesListHtml(this.def.rules)}
        <button class="btn primary rules-go" data-act="rulesReady" data-primary>Ready: start the game ▶</button>
        <div class="stage-sub muted">Or press Ready on any phone.</div>
      </div>`;
  }
  viewFor() {
    return {
      kind: 'message', head: '📖 How to play',
      html: true,
      text: rulesListHtml(this.def.rules),
      buttons: [{ label: 'Ready: start the game', action: 'rulesReady', style: 'good' }],
    };
  }
}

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
    Family.init();
    document.title = `${familyTitle()} — TV`;
    const saved = store.get('bdg-host', null);
    this.code = (PARAMS.get('code') || saved?.code || makeCode()).toUpperCase();
    this.players = (saved?.players || []).map(p => ({ ...p, connected: false, lastSeen: 0 }));
    // Keyed by name, and a player can call themselves anything (even "constructor"),
    // so a table with no built-in keys.
    this.trophies = Object.assign(Object.create(null), saved?.trophies);
    Speech.init();
    Speech.mode = store.get('bdg-speech', 'question');
    Speech.onVoices = () => { if (!this.game) this.update(); };
    AzureVoice.init();
    ElevenVoice.init();
    Family.refresh();
    Awake.init();
    // Full screen or a resized window: let the game re-fit its layout (e.g. the quiz board).
    let fitTimer;
    window.addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => this.game?.afterRender?.(), 150); });
    // Its button changes with it, however it's left (Esc doesn't press the button).
    // Only the button: redrawing more could close a setting someone is using.
    for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(ev, () => { const b = $('#hostHeader .fullscreen-btn'); if (b) b.outerHTML = this.fullscreenButton(); });
    }
    this.save();
    this.connect();
    this.bindUi();
    setInterval(() => this.checkTimeouts(), 3000);
    // From the start screen's "Yes, I have a Voice Voucher": straight to the voucher box.
    // (Only once: a restart, which reloads this page, shouldn't open it again.)
    const voucher = PARAMS.has('voucher') && Family.available() && !Family.on();
    if (PARAMS.has('voucher')) history.replaceState(null, '', location.pathname + location.search.replace(/&voucher(=[^&]*)?(?=&|$)/, '') + location.hash);
    if (voucher) this.settingsOpen = true;
    this.update();
    if (voucher) queueMicrotask(() => $('#famPass')?.focus());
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
      players: this.players.map(({ pid, name, wanted, token, easy }) => ({ pid, name, wanted, token, easy: !!easy })),
      trophies: this.trophies,
    });
  },

  joinUrl() {
    const base = location.href.split('#')[0].split('?')[0];
    const extra = (LOCAL_MODE ? '&local' : '') + (PARAMS.get('peerserver') ? '&peerserver=' + PARAMS.get('peerserver') : '');
    const fam = familyName() !== DEFAULT_FAMILY ? '&fam=' + encodeURIComponent(familyName()) : '';
    return `${base}?join=${this.code}${extra}${fam}`;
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
    // Phones make ids of letters and digits. Anything else (such as "__proto__", which
    // would confuse the games' score tables) didn't come from a real phone. Nor did a
    // name every object already has, such as "constructor": the games would think that
    // player had already answered.
    if (!/^[a-z0-9-]{1,40}$/i.test(pid) || pid in Object.prototype) return;
    let p = this.player(pid);
    if (msg.type === 'hello') {
      // The name they typed (before any "Katie 2"): they get it back once it's free.
      const wanted = cleanName(msg.wanted || msg.name) || 'Player';
      // A phone we don't know, with the name of a player whose phone has gone quiet: most
      // likely the same person on a restarted browser. Ask them, rather than make "Katie 2".
      if (!p && msg.canClaim && !msg.fresh) {
        const seat = this.players.find(q => !q.connected &&
          [q.name, q.wanted].some(n => n && n.toLowerCase() === wanted.toLowerCase()));
        if (seat) {
          const t = TOKENS[seat.token % TOKENS.length];
          this.net.send(pid, { type: 'claim', pid: seat.pid, name: seat.name, token: seat.token % TOKENS.length, emoji: t.emoji, color: t.color });
          return;
        }
      }
      const name = this.uniqueName(cleanName(msg.name) || 'Player', pid);
      if (!p) {
        p = { pid, name, token: this.freeToken(), connected: true, lastSeen: Date.now(), easy: !!msg.easy };
        this.players.push(p);
      } else {
        p.name = name;
        if (msg.easySet && typeof msg.easy === 'boolean') p.easy = msg.easy;
      }
      p.wanted = wanted;
      p.connected = true;
      p.lastSeen = Date.now();
      p.appVersion = msg.appVersion || null; // phones from before v6 don't say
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

  /* Two players can't share a name (trophies are kept by name): the second Alex to
     join becomes "Alex 2". Their phone is told, and asks for that name from then on. */
  uniqueName(name, pid) {
    const taken = n => this.players.some(q => q.pid !== pid && q.name.toLowerCase() === n.toLowerCase());
    if (!taken(name)) return name;
    for (let k = 2; ; k++) {
      const n = `${name.slice(0, 15 - String(k).length).trimEnd()} ${k}`;
      if (!taken(n)) return n;
    }
  },

  removePlayer(pid) {
    this.players = this.players.filter(p => p.pid !== pid);
    this.lastViews.delete(pid);
    // "Katie 2" goes back to being Katie once the first Katie has been removed.
    for (const p of this.players) {
      if (!p.wanted || p.name.toLowerCase() === p.wanted.toLowerCase()) continue;
      const n = this.uniqueName(p.wanted, p.pid);
      if (n !== p.name) p.name = n;
    }
    this.net.send(pid, { type: 'removed' });
    this.save();
    this.game?.onPlayersChanged?.();
    this.update();
  },

  /* ------------------------- Actions ------------------------- */
  onAction(actor, action, value) {
    if (action === 'startGame') {
      if (!this.game) this.chooseGame(value);
      return;
    }
    if (action === 'menu') {
      if (this.game && (actor.host || this.game.over)) this.endGame();
      return;
    }
    if (action === 'again') {
      if (this.game && this.game.over) this.startGame(this.game.listId);
      return;
    }
    // Let everyone see the answer (and hear it read out) before a phone can move things on.
    if (action === 'next' && !actor.host && this.game?.revealedAt && Date.now() - this.game.revealedAt < 3000) return;
    this.game?.onAction(actor, action, value);
  },

  /* A game picked from the menu (on the TV or a phone). With the voice off nobody
     hears the rules, so they're shown first, on the TV and the phones, until someone
     presses Ready. Play again skips them: everyone has just played. */
  chooseGame(id) {
    const def = GAME_LIST.find(g => g.id === id);
    if (!def) return;
    if (Speech.mode !== 'off' || !def.rules) { this.startGame(id); return; }
    this.settingsOpen = false;
    Speech.stop();
    this.game?.destroy?.();
    this.game = new RulesCard(this, def);
    this.game.listId = id;
    this.update();
  },

  startGame(id) {
    const def = GAME_LIST.find(g => g.id === id);
    if (!def) return;
    this.settingsOpen = false;
    this.youngOpen = false;
    Speech.stop();
    this.game?.destroy?.();
    this.game = null;
    try {
      this.game = def.make(this);
    } catch (e) {
      // Never just do nothing: say what went wrong, so it can be fixed.
      console.error(e);
      this.game = null;
      Speech.stop();
      this.update();
      Dialog.alert(`${def.title} couldn't start (${APP_VERSION}). Please tell whoever looks after the game: ${e && e.message || e}`);
      return;
    }
    this.game.listId = id;   // for Play again (games keep their own random gameId for the dice)
    this.update();
  },

  endGame() {
    this.game?.destroy?.();
    this.game = null;
    this.youngOpen = false;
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
      let view = !p.appVersion ? this.updateView() : this.game ? this.game.viewFor(p) : this.lobbyView(p);
      const t = TOKENS[p.token % TOKENS.length];
      const score = this.game?.scoreFor ? this.game.scoreFor(p.pid) : null;
      const def = this.rulesDef();
      if (def && p.appVersion) view = { ...view, rules: { title: def.title, list: def.rules } };
      view = { ...view, appVersion: APP_VERSION, family: familyName(), me: { name: p.name, token: p.token % TOKENS.length, emoji: t.emoji, color: t.color, easy: !!p.easy, score, trophies: this.trophyCount(p) } };
      // A countdown's time left changes every moment: on its own it's no reason to send
      // the screen again (and redraw the phone), but whenever the screen is sent it goes
      // with the time left at that moment.
      const json = JSON.stringify(view, (k, v) => (k === 'left' ? undefined : v));
      if (this.lastViews.get(p.pid) === json) continue;
      this.lastViews.set(p.pid, json);
      this.net.send(p.pid, { type: 'view', view });
    }
  },

  /* A phone still running a copy of the game from before v6 can't show the new
     screens (such as the buzzer) and can't update itself. Old copies can still show
     this message, with a link that reloads the game. */
  updateView() {
    const url = `${this.joinUrl()}&fresh=${Math.floor(Date.now() / 600000)}`;
    return {
      kind: 'message', emoji: '🔄', head: 'Please update the game',
      html: true,
      text: `This phone has an old copy of the game.<br><br><a class="pbig" style="display:flex;align-items:center;justify-content:center;text-decoration:none;color:#fff" href="${esc(url)}">Tap here to update</a>`,
    };
  },

  lobbyView() {
    return {
      kind: 'lobby',
      title: '👑 Choose a game',
      prompt: "You're in! Pick a game — or wait for someone else to choose one",
      action: 'startGame',
      install: true,
      games: this.gameCards().map(c => ({
        art: c.art,
        emoji: c.emoji,
        title: c.title,
        desc: c.desc,
        modes: c.versions.map(v => ({ value: v.id, label: v.card.btn, title: v.title })),
      })),
    };
  },

  /* ------------------------- Rendering ------------------------- */
  bindUi() {
    const app = $('#app');
    app.addEventListener('click', async e => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      const val = el.dataset.val;
      switch (act) {
        case 'region': if (TRIVIA_REGIONS.some(r => r.id === val)) store.set('bdg-region', val); this.update(); return;
        case 'speech': Speech.mode = val; store.set('bdg-speech', val); if (val !== 'off') Speech.say('Speech is on.', { force: true }); this.update(); return;
        case 'remove': this.removePlayer(val); return;
        case 'youngPanel': this.youngOpen = !this.youngOpen; this.update(); return;
        case 'easy': { const p = this.player(val); if (p) { p.easy = !p.easy; this.save(); this.update(); } return; }
        case 'newcode': if (await Dialog.confirm('Make a new join code? Everyone will need to join again.', 'New code')) this.newCode(); return;
        case 'fullscreen': this.toggleFullscreen(); return;
        case 'rules': this.rulesOpen = !this.rulesOpen; this.drawRules(); return;
        // Reloading keeps the join code and the players (they're saved), so phones reconnect by themselves.
        case 'restart':
          if (await Dialog.confirm(this.game && !this.game.over
            ? 'Restart the app? Everyone stays joined, but this game ends.'
            : 'Restart the app? Everyone stays joined.', 'Restart')) location.reload();
          return;
        case 'menu':
          if (this.game && !this.game.over && !(this.game instanceof RulesCard) && !(await Dialog.confirm('Stop this game and go back to the menu?', 'Stop the game'))) return;
          this.endGame(); return;
        case 'testVoice': Speech.say('Hello! This is how I will read the questions. Happy Three Kings!', { force: true }); return;
        case 'voiceStep': this.stepVoice(+val); return;
        case 'engine':
          Speech.setEngine(val);
          this.azureEditing = val === 'azure' && !AzureVoice.configured();
          this.elevenEditing = val === 'eleven' && !ElevenVoice.configured();
          this.update(); return;
        case 'elevenEdit': this.elevenEditing = true; this.update(); return;
        case 'elevenForget':
          if (!(await Dialog.confirm('Forget the ElevenLabs key on this laptop?', 'Forget it'))) return;
          ElevenVoice.forget(); this.elevenDraft = ''; this.elevenEditing = true; this.update(); return;
        case 'azureEdit': this.azureEditing = true; this.update(); return;
        case 'azureForget':
          if (!(await Dialog.confirm('Forget the Azure key on this laptop?', 'Forget it'))) return;
          AzureVoice.forget(); this.azureDraft = {}; this.azureEditing = true; this.update(); return;
        case 'rate': Speech.setRate(+val); Speech.say('This is my new speed.', { force: true }); this.update(); return;
        case 'settings':
          this.settingsOpen = !this.settingsOpen;
          if (!this.settingsOpen && this.nameDraft != null) this.saveName(this.nameDraft);  // ✓ Done keeps a typed name
          // Fresh numbers (e.g. what's left on your ElevenLabs plan, used on other TVs too).
          if (this.settingsOpen && Family.on()) Family.refresh();
          this.update(); return;
        // "Got a Voice Voucher?": open ⚙️ Settings with the cursor in the voucher box.
        case 'passSignIn': this.settingsOpen = true; this.update(); queueMicrotask(() => $('#famPass')?.focus()); return;  // after the redraw
        case 'familyOut':
          if (!(await Dialog.confirm('Remove the Voice Voucher from this laptop? The TV goes back to its own voice (your family name stays).', 'Remove'))) return;
          Family.signOut(); this.signedOut(); return;
        case 'keysHelp': Dialog.alert(KEYS_GUIDE, { guide: true }); return;
        case 'resetTrophies': if (await Dialog.confirm('Reset the trophy count?', 'Reset')) { this.trophies = Object.create(null); this.save(); this.update(); } return;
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
      if (e.target.id === 'azureStylePick') {
        AzureVoice.setStyle(e.target.value);
        Speech.say(`Welcome to ${theFamilyTitle()}! Here comes your next question.`, { force: true });
        e.target.blur();
        this.update();
      }
      if (e.target.id === 'elevenMoodPick') {
        ElevenVoice.setMood(e.target.value);
        Speech.say(`Welcome to ${theFamilyTitle()}! Here comes your next question.`, { force: true });
        e.target.blur();
        this.update();
      }
      if (e.target.id === 'elevenVoicePick') {
        ElevenVoice.setVoice(e.target.value);
        Speech.say('Hello! This is my voice.', { force: true });
        e.target.blur();
        this.update();
      }
      if (e.target.id === 'azureVoicePick') {
        AzureVoice.setVoice(e.target.value);
        Speech.say('Hello! This is my voice.', { force: true });
        e.target.blur();
        this.update();
      }
    });
    // Keep what's typed in the Azure boxes if the screen redraws.
    app.addEventListener('input', e => {
      if (e.target.id === 'azRegion') this.azureDraft = { ...this.azureDraft, region: e.target.value };
      if (e.target.id === 'azKey') this.azureDraft = { ...this.azureDraft, key: e.target.value };
      if (e.target.id === 'elKey') this.elevenDraft = e.target.value;
      if (e.target.id === 'famPass') this.familyDraft = e.target.value;
      if (e.target.id === 'famName') this.nameDraft = e.target.value;
    });
    app.addEventListener('submit', async e => {
      if (e.target.id === 'nameForm') {
        e.preventDefault();
        document.activeElement?.blur();
        this.saveName($('#famName').value);
        this.update();
        return;
      }
      if (e.target.id === 'familyForm') {
        e.preventDefault();
        document.activeElement?.blur();
        if (await Family.signIn($('#famPass').value)) this.signedIn();
        this.update();
        return;
      }
      if (e.target.id === 'elevenForm') {
        e.preventDefault();
        document.activeElement?.blur();
        const ok = await ElevenVoice.save($('#elKey').value);
        if (ok) { this.elevenEditing = false; this.elevenDraft = ''; Speech.say('Hello! I am your ElevenLabs voice.', { force: true }); }
        this.update();
        return;
      }
      if (e.target.id !== 'azureForm') return;
      e.preventDefault();
      document.activeElement?.blur();
      const ok = await AzureVoice.save($('#azRegion').value, $('#azKey').value);
      if (ok) { this.azureEditing = false; this.azureDraft = {}; Speech.say('Hello! I am your Azure voice.', { force: true }); }
      this.update();
    });
    // A redraw would close a list or wipe a box while it's in use, so it waits until
    // the box is left. (Slightly later, so a click on a button still lands.)
    app.addEventListener('focusout', () => { if (this._deferRender) setTimeout(() => this.update(), 300); });
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea, select') || document.getElementById('dialog')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || document.getElementById('installHelp')) return;
      // The rules are open: Enter or Escape closes them (rather than pressing a game button).
      if (this.rulesOpen && ['Enter', 'Escape', ' '].includes(e.key)) { e.preventDefault(); this.rulesOpen = false; this.drawRules(); return; }
      // A focused button or link presses itself: don't press the main button instead.
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, a, [role=button]')) {
        const btn = $('#app [data-primary]');
        if (btn) { e.preventDefault(); btn.click(); }
      }
    });
  },

  /* A Voice Voucher was accepted: the shared voices on (ElevenLabs, Archer reading calmly,
     if it has characters left; otherwise Azure), and the settings tucked away. */
  async signedIn() {
    store.set('bdg-voucher-asked', true);
    this.familyDraft = '';
    this.settingsOpen = false;
    this.azureEditing = this.elevenEditing = false;
    Speech.setEngine(Family.hasLeft('eleven') ? 'eleven' : Family.allows('azure') ? 'azure' : Family.allows('eleven') ? 'eleven' : Speech.engine);
    document.title = `${familyTitle()} — TV`;
    this.lastViews.clear();
    this.update();
    // The voice lists first: until then there's no voice to read with.
    const clouds = Speech.clouds();
    for (const c of clouds) { c.stop(); c.clearCache(); c.failedAt = 0; c.ensure(); }
    await Promise.all(clouds.filter(c => c.configured()).map(c => c.loadVoices()));
    Speech.say(`Welcome to ${theFamilyTitle()}!`, { force: true });
    this.update();
  },

  /* The family name typed in ⚙️ Settings: on the TV and (with the next screen) the phones. */
  saveName(name) {
    this.nameDraft = null;
    setFamilyName(name);
    document.title = `${familyTitle()} — TV`;
    this.lastViews.clear();
  },

  /* Voucher removed (or it stopped working): back to this laptop's own voice. */
  signedOut() {
    Speech.stop();
    for (const c of Speech.clouds()) { c.clearCache(); c.voices = []; c.ok = false; if (c.configured()) c.loadVoices(); }
    if (!Speech.clouds().some(c => c.engine === Speech.engine && c.configured())) Speech.setEngine('browser');
    this.settingsOpen = true;
    document.title = `${familyTitle()} — TV`;
    this.lastViews.clear();
    this.update();
  },

  /* A short message across the top of the TV (e.g. "ElevenLabs used up: Azure takes over"),
     outside #app so a redraw doesn't wipe it. Only on the TV: spoken, it would talk over a question. */
  notice(text) {
    let el = document.getElementById('notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'notice';
      el.setAttribute('role', 'status');
      el.addEventListener('click', () => el.classList.remove('show'));
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => el.classList.remove('show'), 12000);
  },

  /* The voice settings (and the family pass) are kept off the games menu, behind ⚙️ Settings. */
  settingsShown() { return !!this.settingsOpen; },

  /* ◀ ▶ next to the voice list: move to the next voice and hear it straight away. */
  stepVoice(dir) {
    const sample = 'Hello! Which famous river flows through London? Happy Three Kings!';
    if (Speech.engine === 'azure' && AzureVoice.voices.length) {
      const list = AzureVoice.voices, i = list.findIndex(v => v.name === AzureVoice.settings.voice);
      AzureVoice.setVoice(list[(i + dir + list.length) % list.length].name);
    } else if (Speech.engine === 'eleven' && ElevenVoice.voices.length) {
      const list = ElevenVoice.voices, i = list.findIndex(v => v.name === ElevenVoice.settings.voice);
      ElevenVoice.setVoice(list[(i + dir + list.length) % list.length].name);
      this.update();
      // Its own sample clip is free; reading our sample would use up the allowance.
      if (ElevenVoice.preview()) return;
    } else if (Speech.voices.length) {
      const list = Speech.voices, i = list.findIndex(v => v.name === (Speech.voiceName || Speech.voice?.name));
      Speech.setVoice(list[(i + dir + list.length) % list.length].name);
    } else return;
    Speech.say(sample, { force: true });
    this.update();
  },

  isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },
  /* Corners pointing out to go full screen, and in to leave it. */
  fullscreenButton() {
    const full = this.isFullscreen(), label = full ? 'Leave full screen' : 'Full screen';
    return `<button class="btn small fullscreen-btn" data-act="fullscreen" title="${label}" aria-label="${label}">${lobbyIcon(full ? 'unfull' : 'full')}</button>`;
  },

  toggleFullscreen() {
    const d = document, el = d.documentElement;
    try {
      if (this.isFullscreen()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
    } catch (e) { console.warn('full screen failed', e); }
  },

  render() {
    const app = $('#app');
    const el = document.activeElement;
    // Don't redraw under someone using a voice setting, unless a game has started or
    // ended meanwhile (a phone can start one): then the screen has to change.
    this._deferRender = !!(el && /^(SELECT|INPUT)$/.test(el.tagName) && el.closest('.speechbox')) && this._drawnGame === this.game;
    if (this._deferRender) return;
    this._drawnGame = this.game;
    const main = this.game ? this.game.renderHost() : this.renderLobby();
    app.innerHTML = `
      <div class="host${this.game ? '' : ' tv-lobby'}">
        <header id="hostHeader">${this.headerHtml()}</header>
        <main>${main}</main>
        ${!this.game || this.game.hideFooter?.() ? '' : `<footer>${this.footerHtml()}</footer>`}
      </div>`;
    if (!this.game) this.drawQr();
    this.game?.afterRender?.();
    this.drawRules();
  },

  /* "How to play" again, mid-game (beta test: some players still weren't sure).
     The rules sit over the game, which carries on underneath, until closed. They're
     outside #app, so the game's own redraws leave them alone. */
  rulesDef() {
    if (!this.game || this.game instanceof RulesCard) return null;
    const def = GAME_LIST.find(g => g.id === this.game.listId);
    return def?.rules ? def : null;
  },

  drawRules() {
    const def = this.rulesDef();
    if (!def) this.rulesOpen = false;
    let el = document.getElementById('rulesOverlay');
    if (!this.rulesOpen) { el?.remove(); this.rulesShown = null; return; }
    if (el && this.rulesShown === def) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'rulesOverlay';
      el.className = 'dialog-overlay rules-overlay';
      el.addEventListener('click', e => {
        if (e.target === el || e.target.closest('[data-close-rules]')) { this.rulesOpen = false; this.drawRules(); }
      });
      document.body.appendChild(el);
    }
    this.rulesShown = def;
    el.innerHTML = `<div class="dialog-box rules-box" role="dialog" aria-label="How to play">
        <div class="winner">📖 How to play</div>
        <div class="stage-sub rules-game">${esc(def.title)}</div>
        ${rulesListHtml(def.rules)}
        <div class="dialog-btns"><button class="btn primary" data-close-rules>✓ Got it</button></div>
      </div>`;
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
      ? `${this.game.headerHtml?.() || ''}<div class="joininfo">Join: <b>${esc(this.code)}</b></div>`
      : '';
    return `
      <div class="brand">${this.game ? '👑' : lobbyIcon('crown')}${this.game?.headerHtml ? '' : ' ' + esc(familyTitle())}</div>
      ${joinBits}
      <div class="tools">
        <span class="status-pill ${ok ? 'ok' : ''}">${esc(statusText)}${LOCAL_MODE ? ' (local test)' : ''}</span>
        ${this.netStatus !== 'ready' && this.net?.idTakenTries() > 3 ? '<button class="btn small" data-act="newcode">New code</button>' : ''}
        ${this.rulesDef() ? `<button class="btn small" data-act="rules" title="How to play this game">📖 Rules</button>` : ''}
        ${this.youngToggleShown() ? `<button class="btn small ${this.youngOpen ? 'gold' : ''}" data-act="youngPanel" aria-expanded="${!!this.youngOpen}" aria-label="Young players" title="🌱 Young players: switch easier questions on or off, without stopping the game">🌱</button>` : ''}
        ${this.game ? '<button class="btn small" data-act="menu">☰ Menu</button>' : ''}
        ${!this.game && Family.available() && !Family.on() && !this.settingsOpen ? `<button class="btn small gold pass-hint" data-act="passSignIn" title="Type the Voice Voucher you were given, to use the natural voices">🎙️ Got a Voice Voucher?</button>` : ''}
        ${!this.game ? (this.settingsOpen
          // While Settings is open, the same button closes it: "✓ Done".
          ? `<button class="btn small gold" data-act="settings" title="Close Settings: back to the games">✓ Done</button>`
          : `<button class="btn small" data-act="settings" title="Settings: your family name and the TV's voice">${lobbyIcon('gear')} Settings</button>`) : ''}
        <button class="btn small" data-act="restart" title="Restart the app (e.g. if the sound stops). Everyone stays joined." aria-label="Restart">↻</button>
        ${this.fullscreenButton()}
      </div>
      ${this.youngToggleShown() && this.youngOpen ? this.youngPanelHtml() : ''}`;
  },

  /* 🌱 Young player can be switched during a game that has easier questions, from the
     TV's header (the lobby has its own buttons). It counts from the next question. */
  youngToggleShown() { return !!(this.game?.easyQuestions && !this.game.over && this.players.length); },
  youngPanelHtml() {
    return `<div class="young-panel players-list" role="group" aria-label="Young players">
      <div class="young-title">🌱 Young player: easier questions, from the next one</div>
      ${this.players.map(p => `
        <div class="p ${p.connected ? '' : 'off'}">
          <span class="name" title="${esc(p.name)}">${esc(p.name)}</span>
          <button class="btn easy ${p.easy ? 'gold' : ''}" data-act="easy" data-val="${esc(p.pid)}" aria-pressed="${!!p.easy}" aria-label="Young player: ${esc(p.name)}" title="Young player: easier questions for this player">🌱</button>
        </div>`).join('')}
      <button class="btn small" data-act="youngPanel">✓ Done</button>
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
        ${tokenHtml(p)} <span>${esc(p.name)}</span>${p.easy && this.game?.easyQuestions ? ' <span title="Young player: easier questions">🌱</span>' : ''}${trophies}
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
            <span class="portrait">
              <img src="icons/lobby/player-${p.token % TOKENS.length}.webp" alt="${TOKENS[p.token % TOKENS.length].emoji}">
              <span class="dot" title="${p.connected ? 'Connected' : 'Not connected'}"></span>
            </span>
            <span class="name" title="${esc(p.name)}">${esc(p.name)}</span>
            ${this.trophyCount(p) ? `<span class="trophies" title="Games won">🏆${this.trophyCount(p)}</span>` : ''}
            <button class="btn easy ${p.easy ? 'gold' : ''}" data-act="easy" data-val="${esc(p.pid)}" aria-pressed="${!!p.easy}" aria-label="Young player: ${esc(p.name)}" title="Young player: easier questions for this player. In Triv Purs Questions Only, everyone gets an easier one when they choose the category.">🌱</button>
            <button class="x" data-act="remove" data-val="${esc(p.pid)}" title="Remove" aria-label="Remove ${esc(p.name)}">✕</button>
          </div>`).join('')
      : `<div class="waiting-players">
          <img src="icons/lobby/player-1.webp" alt=""><img src="icons/lobby/player-0.webp" alt=""><img src="icons/lobby/player-2.webp" alt="">
          <strong>Waiting for players</strong>
          Scan the code with each phone, laptop or iPad to join.
        </div>`;
    // Left: the QR code, with the players under it (scrolling if there are lots).
    // Right: the games, or ⚙️ Settings while that's open.
    const right = this.settingsShown() ? this.settingsHtml() : `
          <h1 class="game-heading">${lobbyIcon('star')} Choose a game ${lobbyIcon('gamepad')}</h1>
          <div class="games">
            ${this.gameCardsHtml()}
          </div>`;
    return `
      <div class="lobby ${this.settingsShown() ? 'settings-open' : ''}">
        <div class="lobby-left">
          <div class="joinbox">
            <h2>${lobbyIcon('phone')} Play on your phone!</h2>
            <div class="qr" id="qr"></div>
            <div class="join-txt">
              <strong>Scan to join</strong>
              <div>or go to <span class="url">${esc(this.joinUrl().replace(/\?.*$/, '').replace(/^https:\/\//, '').replace(/\/$/, '')).replace(/\//g, '/<wbr>')}</span></div>
              <div>and enter the code</div>
              <div class="code">${esc(this.code)}</div>
              <div class="join-wifi">📶 Phones and this laptop on the same Wi-Fi</div>
            </div>
          </div>
          <div class="playersbox">
            <div class="players-title"><h2>Players${this.players.length ? ` (${this.players.length})` : ''}</h2>
              ${this.players.length ? '<span class="easy-key">🌱 Young player</span>' : ''}
              ${Object.keys(this.trophies).length ? '<button class="btn small" data-act="resetTrophies">Reset 🏆</button>' : ''}</div>
            <div class="players-list">${players}</div>
          </div>
        </div>
        <div class="lobby-right">${right}
        </div>
      </div>`;
  },

  /* One card per game, shared by the TV and phone lobbies. A game with several versions
     (quick, full, buzz in…) gets one card with a button for each: the first version has
     the card's title, the ones straight after it just a button. */
  gameCards() {
    const cards = [];
    for (let i = 0; i < GAME_LIST.length; i++) {
      const g = GAME_LIST[i];
      if (!g.card.title) continue;   // a later version: a button on the card before
      const versions = [g];
      for (let k = i + 1; GAME_LIST[k] && !GAME_LIST[k].card.title; k++) versions.push(GAME_LIST[k]);
      cards.push({ ...g.card, emoji: g.title.split(' ')[0], versions });
    }
    return cards;
  },

  gameCardsHtml() {
    return this.gameCards().map(({ art, title, desc, wide, versions }) => {
      // Only a single-mode game can start from the whole tile.
      const action = versions.length === 1 ? ` data-act="startGame" data-val="${versions[0].id}"` : '';
      return `<div class="gamecard pair ${wide ? 'wide' : 'compact'}" data-art="${art}"${action}>
        <img class="game-art" src="icons/lobby/${art}.webp" alt="">
        <div class="pair-txt"><div class="t">${esc(title)}</div><div class="d">${esc(desc)}</div></div>
        <div class="pair-btns">${versions.map(x => `<button class="btn" data-act="startGame" data-val="${x.id}" title="${esc(x.title)}" aria-label="${esc(title)} – ${esc(x.card.btn)}">${esc(x.card.btn)}</button>`).join('')}</div>
      </div>`;
    }).join('');
  },

  /* Which questions suit the family: UK, worldwide, or worldwide plus Catalan ones (data/trivia-regions.js). */
  regionHtml() {
    const now = triviaRegion();
    const tip = { uk: 'All the questions, including the very British ones',
      world: 'Leaves out the very British questions', cat: 'Leaves out the very British questions and adds Catalan ones' };
    return `
      <div class="regionbox" role="group" aria-label="Questions for">
        <span>Questions for</span>${TRIVIA_REGIONS.map(r =>
          `<button ${settingsChoice(now === r.id)} data-act="region" data-val="${r.id}" title="${tip[r.id]}">${esc(r.label)}</button>`).join('')}
      </div>`;
  },

  settingsHtml() {
    const mode = (value, label, icon) => `
      <button ${settingsChoice(Speech.mode === value)} data-act="speech" data-val="${value}">
        ${lobbyIcon(icon)}<span>${label}</span>
      </button>`;
    return `
      <div class="settings-title">
        <h2>${lobbyIcon('sliders')} Settings <span class="ver-inline">${APP_VERSION}</span></h2>
        ${this.regionHtml()}
      </div>
      ${this.familyHtml()}
      <section class="speechbox">
        <h3>What the TV reads aloud</h3>
        <div class="speech-modes">
          ${mode('off', 'Off', 'mute')}
          ${mode('rules', 'Rules &amp; scores', 'trophy')}
          ${mode('question', 'Questions', 'question')}
          ${mode('all', 'Questions + answers', 'answers')}
        </div>
      </section>
      <section class="speechbox voice-panel">
        <h3>TV voice</h3>
        <div class="voice-row">
          <span>Source</span>
          <div class="voice-options">${this.engineHtml()}</div>
        </div>
        ${this.voiceHtml()}
        ${this.familyUsageHtml()}
      </section>`;
  },

  /* Your family name (always), and the Voice Voucher: a box to type it in, or "in use"
     with a Remove button. */
  familyHtml() {
    const F = Family;
    const name = familyName() === DEFAULT_FAMILY ? '' : familyName();
    const nameRow = `
      <form id="nameForm" class="fam-row" autocomplete="off">
        <label class="section-h" for="famName">🏠 Family name</label>
        <input id="famName" type="text" maxlength="30" placeholder="e.g. Smith" value="${esc(this.nameDraft ?? name)}" spellcheck="false">
        <button class="btn small" type="submit">Save</button>
      </form>`;
    if (!F.available()) return `<div class="speechbox familybox">${nameRow}</div>`;
    const what = F.isOwner() ? 'Your own code is in use.' : F.kind === 'family' ? 'Your family pass is in use.' : 'A voucher is in use.';
    const voucherRow = !F.on() ? `
      <form id="familyForm" class="fam-row" autocomplete="off">
        <label class="section-h" for="famPass">🎙️ Voice Voucher</label>
        <input id="famPass" type="password" placeholder="e.g. holly4827" value="${esc(this.familyDraft ?? '')}" spellcheck="false" ${F.busy ? 'disabled' : ''}>
        <button class="btn small primary" type="submit" ${F.busy ? 'disabled' : ''}>Use voucher</button>
      </form>` : `
      <div class="fam-row">
        <span class="section-h">🎙️ Voice Voucher</span>
        <span class="fam-in-use">${what}</span>
        <button class="btn small" data-act="familyOut">Remove</button>
      </div>`;
    const tip = F.on() ? '' : 'Been given a voucher? It gives the TV natural voices for a while. ';
    return `
      <div class="speechbox familybox">
        ${nameRow}${voucherRow}
        <div class="muted voice-tip ${F.status && !F.busy && !F.on() ? 'warn' : ''}">${F.status && !F.on() ? esc(F.status) + ' ' : ''}${tip}<button class="linkbtn small" data-act="keysHelp">🔑 How to get your own keys</button></div>
      </div>`;
  },

  // A voice sample can cost characters. Leave the focused controls alone when its count arrives.
  renderFamilyUsage() {
    const panel = $('.voice-panel');
    if (!panel) return;
    panel.querySelectorAll('.fam-line').forEach(line => line.remove());
    panel.insertAdjacentHTML('beforeend', this.familyUsageHtml());
  },

  /* Keep both voice allowances with the small print, whichever source is selected. */
  familyUsageHtml() {
    const F = Family;
    if (!F.on()) return '';
    const n = x => x.toLocaleString('en-GB');
    const line = (k, icon, title, instead) => {
      const u = F.usage[k];
      if (!u.limit) return '';
      if (F.unlimited(k)) return this.ownerLine(k, icon, title, n);
      if (F.total(k)) {
        if (F.limitReached(k)) return `<div class="fam-line warn">${icon} This voucher’s ${title} characters are used up, so ${instead} is reading instead.</div>`;
        return `<div class="fam-line">${icon} ${title}: ${n(Math.min(u.used, u.limit))} of ${n(u.limit)} characters.</div>`;
      }
      const again = F.monthly(k) ? F.backWhen(k) : 'after midnight (GMT)';
      if (F.limitReached(k)) return `<div class="fam-line warn">${icon} You’ve reached ${F.periodWord(k)} limit of ${title} voices, so ${instead} is reading instead. It starts again ${again}.</div>`;
      return `<div class="fam-line">${icon} ${title}: ${n(Math.min(u.used, u.limit))} of ${n(u.limit)} characters.</div>`;
    };
    return line('eleven', '🎙️', 'ElevenLabs', AzureVoice.usable() ? 'the Azure voice' : 'the laptop’s voice') +
      line('azure', '☁️', 'Azure', 'the laptop’s voice');
  },

  /* Your own code: no allowance of its own. ElevenLabs says what's left on your plan;
     Azure can't, so the Azure portal is where to look. */
  ownerLine(k, icon, title, n) {
    const a = Family.account?.[k];
    if (k === 'eleven' && a && +a.limit) {
      const left = Math.max(0, a.limit - a.used);
      const again = a.resets ? ` (starts again on ${new Date(a.resets + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })})` : '';
      return `<div class="fam-line">${icon} ${title}: ${n(left)} left of ${n(a.limit)} on your plan${again}.</div>`;
    }
    if (k === 'eleven') return `<div class="fam-line">${icon} ${title}: no limit on your own code (your plan’s count couldn’t be read just now).</div>`;
    return `<div class="fam-line">${icon} ${title}: no limit on your own code. The Azure portal shows what’s left.</div>`;
  },

  voiceHtml() {
    if (Speech.engine === 'azure') return this.azureHtml();
    if (Speech.engine === 'eleven') return this.elevenHtml();
    if (!('speechSynthesis' in window)) return '';
    return this.laptopVoiceHtml();
  },

  // All three providers share the same picker, preview and speed controls. ElevenLabs
  // (Eleven v4) has no speed setting: it always speaks at its own pace, so the speeds are greyed
  // out while it's the voice speaking (not once Azure or the laptop has taken over from it).
  voiceControlsHtml(id, options, mood = '') {
    const fixed = typeof ElevenVoice !== 'undefined' && ElevenVoice.active();
    const rate = (r, label) => `<button ${settingsChoice(!fixed && Math.abs(Speech.rate - r) < 0.01)} data-act="rate" data-val="${r}"${fixed ? ' disabled' : ''}>${label}</button>`;
    const step = (direction, label) => {
      const title = label + ' voice' + (Speech.engine === 'eleven' ? ' (plays its sample)' : '');
      return `<button class="btn" data-act="voiceStep" data-val="${direction}" aria-label="${title}" title="${title}">${lobbyIcon(direction < 0 ? 'prev' : 'next')}</button>`;
    };
    return `
      <div class="voice-row">
        <label for="${id}">Voice</label>
        <div class="voice-picker">
          ${step(-1, 'Previous')}
          <select id="${id}">${options}</select>
          ${step(1, 'Next')}
          <button class="btn" data-act="testVoice">${lobbyIcon('play')} Test voice</button>
        </div>
      </div>
      ${mood ? `<div class="voice-row">${mood}</div>` : ''}
      <div class="voice-row">
        <span>Speed</span>
        <div class="voice-options">
          ${rate(0.8, 'Slower')}${rate(0.92, 'Normal')}${rate(1.05, 'Faster')}${rate(1.3, 'Game show')}
        </div>
      </div>
      ${fixed ? '<div class="voice-note">ElevenLabs always speaks at its own normal speed.</div>' : ''}`;
  },

  /* Where the voices come from: this laptop, Azure (js/azure.js) or ElevenLabs (js/eleven.js). */
  engineHtml() {
    const b = (v, label, title) => `<button ${settingsChoice(Speech.engine === v)} data-act="engine" data-val="${v}" title="${title}">${lobbyIcon(v)} ${label}</button>`;
    // With a voucher that doesn't include ElevenLabs (and no key of your own), there's no ElevenLabs.
    const eleven = !Family.on() || ElevenVoice.configured();
    return b('browser', 'Laptop', "This laptop's built-in voices") + b('azure', 'Azure', Family.on() ? 'Natural voices, with your Voice Voucher' : 'Natural voices from your Azure account') +
      (eleven ? b('eleven', 'ElevenLabs', Family.on() ? 'Characterful voices, with your Voice Voucher' : 'Characterful voices from your ElevenLabs account') : '');
  },

  cloudStatusHtml(voice) {
    // The family usage line already explains the limit and when it resets.
    if (voice.limitReached()) return '';
    return `
      <div class="muted voice-tip voice-status ${voice.ok ? '' : 'warn'}">
        <span>${esc(voice.status)}</span>
        ${voice.viaFamily() ? '' : `
          <button class="linkbtn small" data-act="${voice.engine}Edit">Change key</button>
          <button class="linkbtn small" data-act="${voice.engine}Forget">Forget key</button>`}
      </div>`;
  },

  azureHtml() {
    const A = AzureVoice;
    if (this.azureEditing || !A.configured()) {
      const d = this.azureDraft || {};
      return `
        <form id="azureForm" class="azure-form" autocomplete="off">
          <input id="azKey" type="password" placeholder="Azure Speech key" value="${esc(d.key ?? '')}" spellcheck="false">
          <input id="azRegion" placeholder="Region, e.g. uksouth" value="${esc(d.region ?? A.settings?.region ?? '')}" spellcheck="false">
          <button class="btn small primary" type="submit">Save</button>
          ${A.configured() ? '<button class="btn small" type="button" data-act="engine" data-val="azure">Cancel</button>' : ''}
        </form>
        <div class="muted voice-tip">${A.status ? esc(A.status) + ' ' : ''}From your Speech resource in the Azure portal ▸ Keys and Endpoint.
          The key is kept only in this laptop's browser.</div>`;
    }
    const opts = A.voices.map(v => `<option value="${esc(v.name)}" ${v.name === A.settings.voice ? 'selected' : ''}>${esc(v.label)}${v.styles.length ? ' 🎭' : ''}</option>`).join('');
    const styles = A.styles();
    const nice = st => st.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
    const mood = styles.length ? `
        <label for="azureStylePick">Mood</label>
        <select id="azureStylePick" title="Try Excited or Cheerful with 🎤 Game show">
          <option value="" ${A.settings.style ? '' : 'selected'}>Normal</option>
          ${styles.map(st => `<option value="${esc(st)}" ${st === A.settings.style ? 'selected' : ''}>${esc(nice(st))}</option>`).join('')}
        </select>` : '';
    return `
      ${this.voiceControlsHtml('azureVoicePick', opts || `<option>${esc(A.settings.voice || '')}</option>`, mood)}
      ${this.cloudStatusHtml(A)}`;
  },

  elevenHtml() {
    const E = ElevenVoice;
    if (this.elevenEditing || !E.configured()) {
      return `
        <form id="elevenForm" class="azure-form" autocomplete="off">
          <input id="elKey" type="password" placeholder="ElevenLabs API key" value="${esc(this.elevenDraft ?? '')}" spellcheck="false">
          <button class="btn small primary" type="submit">Save</button>
          ${E.configured() ? '<button class="btn small" type="button" data-act="engine" data-val="eleven">Cancel</button>' : ''}
        </form>
        <div class="muted voice-tip">${E.status ? esc(E.status) + ' ' : ''}From the API Keys page of your ElevenLabs account.
          The key is kept only in this laptop's browser.</div>`;
    }
    const opts = E.voices.map(v => `<option value="${esc(v.name)}" ${v.name === E.settings.voice ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
    const mood = E.mood().id;
    return `
      ${this.voiceControlsHtml('elevenVoicePick', opts || `<option>${esc(E.settings.voice || '')}</option>`, `
        <label for="elevenMoodPick">Mood</label>
        <select id="elevenMoodPick" title="An ElevenLabs stage direction, added before every line">
          ${ELEVEN_MOODS.map(m => `<option value="${m.id}" ${m.id === mood ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
        </select>`)}
      ${this.cloudStatusHtml(E)}`;
  },

  laptopVoiceHtml() {
    const cur = Speech.voiceName;
    const short = n => n.replace(/^(Microsoft|Google)\s+/, '').replace(/\s+-\s+English.*$/, '');
    const opts = Speech.voices.map(v =>
      `<option value="${esc(v.name)}" ${v.name === cur ? 'selected' : ''}>${esc(short(v.name))} (${esc(v.lang)})</option>`).join('');
    return `
      ${this.voiceControlsHtml('voicePick', `
          <option value="" ${cur ? '' : 'selected'}>Automatic${Speech.voice && !cur ? ` (${esc(short(Speech.voice.name))})` : ''}</option>
          ${opts}`)}
      <div class="muted voice-tip">Try Edge for natural voices. On Mac, add voices in System Settings ▸ Accessibility ▸ Spoken Content.</div>`;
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

  /* Grow a score board to the largest text size that fits on screen without
     scrolling, and with no text spilling out of (or cut off in) its boxes. */
  fitBoard(b, boxes, maxEm = 2.2) {
    const m = document.querySelector('.host main');
    if (!b || !m) return;
    const fits = () => m.scrollHeight <= m.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1
      && [...b.querySelectorAll(boxes)].every(el => el.scrollWidth <= el.clientWidth + 1);
    let lo = 0.7, hi = maxEm;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      b.style.fontSize = `${mid}em`;
      if (fits()) lo = mid; else hi = mid;
    }
    b.style.fontSize = `${lo}em`;
  },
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
      head: iWon ? (winners.length > 1 ? 'You tied for the win!' : 'You won!') : names.length ? `${listNames(names)} won!` : 'Game over!',
      text: extraText,
      buttons: [
        { label: '🔁 Play again', action: 'again', style: 'gold' },
        { label: '☰ Back to games menu', action: 'menu', style: 'blue' },
      ],
    };
  },
};

/* Pick winners: highest score, even a negative one (games with minus points).
   Nobody wins if everyone is level on zero or less: nobody scored. */
function topScorers(scores, pids) {
  const all = pids.map(pid => scores[pid] || 0);
  if (!all.length) return [];
  const max = Math.max(...all);
  if (max <= 0 && all.every(s => s === max)) return [];
  return pids.filter(pid => (scores[pid] || 0) === max);
}
