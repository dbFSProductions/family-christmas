/*
 * Snakes & Questions — a board game on the TV, played with dice on the phones.
 *
 * Each player has 2 pieces, which start at home. On your turn you tap Roll on your
 * phone, then choose which piece to move. A 1 or 2 brings a piece out of home onto
 * square 1. The finish (square 48) needs an exact roll: any extra bounces you back.
 *
 * Squares:
 *  - question (the six Triv Purs categories): the OTHER players' phones show the
 *    question and its answer. They read it out, and the first to press Correct or
 *    Wrong decides. Right: the piece stays. Wrong: it goes back to where it was.
 *  - snake: slide down. Ladder: climb up. (Both end on plain or safe squares.)
 *  - roll again.
 *  - safe: nobody can be knocked off it (nor off start or the finish).
 * Land where an opponent's piece is (unless it's safe) and it goes back home.
 * On a question square that only happens if you answer correctly.
 * Full game: the first player with both pieces at the finish wins.
 * Quick game: the first to get either piece to the finish wins.
 */
const SNAKES_COLS = 8, SNAKES_ROWS = 6;
const SNAKES_END = SNAKES_COLS * SNAKES_ROWS; // 48

/* The board, square 1 to 48. Category ids are the Triv Purs ones. */
const SNAKES_BOARD = (() => {
  const S = { start: { t: 'start' }, end: { t: 'end' }, again: { t: 'again' }, safe: { t: 'safe' }, plain: { t: 'plain' } };
  const q = cat => ({ t: 'q', cat });
  const snake = to => ({ t: 'snake', to });
  const ladder = to => ({ t: 'ladder', to });
  return [null,
    /*  1– 8 */ S.start, q('geo'), S.plain, ladder(18), q('tv'), q('hist'), S.again, q('music'),
    /*  9–16 */ q('sci'), q('sport'), S.safe, q('geo'), q('tv'), q('hist'), snake(3), q('music'),
    /* 17–24 */ q('sci'), S.plain, S.plain, q('sport'), S.again, ladder(37), S.safe, q('geo'),
    /* 25–32 */ q('tv'), snake(11), q('hist'), q('music'), q('sci'), ladder(44), q('sport'), q('geo'),
    /* 33–40 */ snake(19), q('tv'), S.plain, q('hist'), S.safe, S.again, q('music'), snake(23),
    /* 41–48 */ q('sci'), S.safe, q('sport'), S.plain, q('geo'), q('tv'), snake(35), S.end,
  ];
})();

/* Where square n sits: row 0 is the bottom, and rows zig-zag. */
function snakesCell(n) {
  const r = Math.floor((n - 1) / SNAKES_COLS), i = (n - 1) % SNAKES_COLS;
  const c = r % 2 === 0 ? i : SNAKES_COLS - 1 - i;
  return { c, r, row: SNAKES_ROWS - 1 - r }; // row: from the top, for the grid
}

class SnakesGame {
  constructor(host, need = 2) {
    this.need = need;   // pieces at the finish to win: 1 (quick) or 2 (full)
    this.h = host;
    this.title = need === 1 ? 'Snakes & Questions — quick' : 'Snakes & Questions';
    this.pieces = {};    // pid -> [pos, pos]; 0 = at home, 48 = finished
    this.phase = 'intro';
    this.dice = null;
    this.moves = [];
    this.msg = '';       // what just happened, shown on the TV and phones
    this.winners = [];
    this.over = false;
    this.turnPid = null;
    Speech.say(`Snakes and Questions! Roll the dice on your phone and move one of your two pieces. A one or two brings a piece out of home. Land on someone and they go back home. ${need === 1 ? 'The first piece to reach the finish wins.' : 'Get both pieces to the finish to win.'}`, { finish: true });
    this.timer = setTimeout(() => this.startTurn(this.h.activePlayers()[0]?.pid), Speech.mode === 'off' ? 600 : 4000);
  }

  destroy() { clearTimeout(this.timer); clearInterval(this.dieTimer); }

  P(pid) { return this.pieces[pid] || (this.pieces[pid] = [0, 0]); }
  name(pid) { return this.h.player(pid)?.name || 'Someone'; }
  sq(n) { return SNAKES_BOARD[n]; }
  cat(id) { return TRIVIA_CATEGORIES.find(c => c.id === id); }
  isSafe(n) { const t = this.sq(n)?.t; return t === 'safe' || t === 'start' || t === 'end'; }
  /* Who's standing on square n, apart from pid. */
  othersOn(n, pid) {
    const out = [];
    for (const p of this.h.players) {
      if (p.pid === pid) continue;
      this.P(p.pid).forEach((pos, i) => { if (pos === n) out.push({ pid: p.pid, i }); });
    }
    return out;
  }
  later(ms, fn) { clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.h.game === this) fn(); }, ms); }

  /* ------------------------- Turns ------------------------- */
  startTurn(pid, again = false) {
    if (!pid || !this.h.player(pid)?.connected) pid = this.nextPid(pid);
    if (!pid) { this.phase = 'roll'; this.turnPid = null; this.h.update(); return; }
    this.turnPid = pid;
    this.again = again;
    this.phase = 'roll';
    this.dice = null;
    this.moves = [];
    this.q = null;
    Speech.say(again ? `${this.name(pid)}, roll again!` : `${this.name(pid)}, roll the dice.`);
    this.h.update();
  }

  /* The next connected player after pid, in joining order. */
  nextPid(pid) {
    const ps = this.h.players;
    const i = ps.findIndex(p => p.pid === pid);
    for (let k = 1; k <= ps.length; k++) {
      const p = ps[(i + k + ps.length) % ps.length];
      if (p.connected) return p.pid;
    }
    return null;
  }

  nextTurn() { this.startTurn(this.nextPid(this.turnPid)); }

  roll() {
    if (this.phase !== 'roll' || !this.turnPid) return;
    // Tests can line up rolls in this.nextDice.
    this.dice = this.nextDice?.shift() || 1 + Math.floor(Math.random() * 6);
    this.phase = 'rolling';
    this.h.update();
    this.later(1100, () => this.afterRoll());
  }

  afterRoll() {
    this.moves = [0, 1].map(i => this.planMove(this.turnPid, i, this.dice));
    const ok = this.moves.filter(m => m.ok);
    const who = this.name(this.turnPid);
    if (!ok.length) {
      this.phase = 'nomove';
      const home = this.P(this.turnPid).every(p => p === 0);
      this.msg = home ? `${who} rolled a ${this.dice}: you need a 1 or 2 to leave home.` : `${who} rolled a ${this.dice} and can't move.`;
      Speech.say(home ? `${who} rolled a ${this.dice}. You need a one or a two to leave home.` : `${who} rolled a ${this.dice} and can't move.`, { finish: true });
      this.h.update();
      this.later(2800, () => this.nextTurn());
      return;
    }
    this.phase = 'choose';
    Speech.say(`${who} rolled a ${this.dice}. Which piece?`);
    this.h.update();
  }

  /* What moving piece i by d would do, for the buttons and the TV. */
  planMove(pid, i, d) {
    const from = this.P(pid)[i];
    const m = { i, from, ok: false };
    if (from === SNAKES_END) return { ...m, note: 'Already at the finish' };
    if (from === 0 && d > 2) return { ...m, note: 'Needs a 1 or 2 to leave home' };
    const path = [];
    let to;
    if (from === 0) { to = 1; path.push(1); }
    else {
      let pos = from, dir = 1;
      for (let k = 0; k < d; k++) {
        if (pos === SNAKES_END) dir = -1;
        pos += dir;
        path.push(pos);
      }
      to = pos;
    }
    const s = this.sq(to);
    const rest = s.t === 'snake' || s.t === 'ladder' ? s.to : to;
    const bump = this.isSafe(rest) ? [] : this.othersOn(rest, pid);
    const bounced = from + d > SNAKES_END;
    const bits = [];
    if (from === 0) bits.push('Leaves home');
    if (bounced) bits.push(`bounces back to ${to}`);
    if (s.t === 'q') bits.push(`${this.cat(s.cat).icon} ${this.cat(s.cat).name} question`);
    else if (s.t === 'snake') bits.push(`🐍 Snake! Down to ${s.to}`);
    else if (s.t === 'ladder') bits.push(`🪜 Ladder! Up to ${s.to}`);
    else if (s.t === 'again') bits.push('🎲 Roll again');
    else if (s.t === 'safe') bits.push('🛡️ Safe square');
    else if (s.t === 'end') bits.push('🏁 Reaches the finish!');
    if (bump.length) {
      const names = listNames([...new Set(bump.map(b => this.name(b.pid)))]);
      bits.push(`💥 Sends ${names} home${s.t === 'q' ? ' if you get it right' : ''}!`);
    }
    return { ...m, ok: true, to, rest, path, bump, note: bits.join(' · ') || `Square ${to}` };
  }

  choose(i) {
    if (this.phase !== 'choose') return;
    const m = this.moves[+i];
    if (!m?.ok) return;
    this.phase = 'moving';
    this.move = m;
    this.msg = '';
    this.hop(this.turnPid, m.i, m.path, () => this.land());
  }

  /* Move a piece one square at a time along path, then call done. */
  hop(pid, i, path, done) {
    const steps = path.slice();
    const tick = () => {
      if (!steps.length) return done();
      this.P(pid)[i] = steps.shift();
      this.h.update();
      this.later(300, tick);
    };
    tick();
  }

  land() {
    const pid = this.turnPid, m = this.move, s = this.sq(m.to), who = this.name(pid);
    if (s.t === 'q') return this.ask(s.cat);
    if (s.t === 'snake' || s.t === 'ladder') {
      this.msg = s.t === 'snake' ? `🐍 ${who} slid down a snake to ${s.to}.` : `🪜 ${who} climbed a ladder to ${s.to}!`;
      this.phase = 'slide';
      this.h.update();
      this.later(900, () => { this.P(pid)[m.i] = s.to; this.settle(s.t === 'snake' ? 'Oh no, a snake!' : 'A ladder!'); });
      return;
    }
    this.msg = '';
    this.settle('', s.t === 'again');
  }

  /* The piece has come to rest: knock off anyone there, then the next turn. */
  settle(said = '', again = false) {
    const pid = this.turnPid, who = this.name(pid), at = this.P(pid)[this.move.i];
    const lines = said ? [said] : [];
    const bumped = this.isSafe(at) ? [] : this.othersOn(at, pid);
    for (const b of bumped) this.P(b.pid)[b.i] = 0;
    if (bumped.length) {
      const names = listNames([...new Set(bumped.map(b => this.name(b.pid)))]);
      this.msg = `${this.msg ? this.msg + ' ' : ''}💥 ${who} sent ${names} back home!`;
      lines.push(`${who} sends ${names} back home!`);
    }
    if (at === SNAKES_END) {
      const done = this.P(pid).filter(p => p === SNAKES_END).length >= this.need;
      if (done) return this.finish(pid);
      this.msg = `${this.msg ? this.msg + ' ' : ''}🏁 ${who} has a piece at the finish!`;
      lines.push(`${who} has a piece at the finish!`);
    }
    if (again) {
      this.msg = `${this.msg ? this.msg + ' ' : ''}🎲 ${who} rolls again.`;
      if (lines.length) Speech.say(lines.join(' '), { finish: true });
      this.later(lines.length ? 2200 : 600, () => this.startTurn(pid, true));
      this.phase = 'pause';
      this.h.update();
      return;
    }
    if (lines.length) Speech.say(lines.join(' '), { finish: true });
    this.phase = 'pause';
    this.h.update();
    this.later(lines.length ? 2200 : 700, () => this.nextTurn());
  }

  finish(pid) {
    this.phase = 'over';
    this.over = true;
    this.winners = [pid];
    this.h.finishGame(this.winners);
    Speech.say(`${this.name(pid)} ${this.need === 1 ? 'reaches the finish' : 'has both pieces at the finish'} and wins Snakes and Questions!`);
    this.h.update();
  }

  /* ------------------------- Questions ------------------------- */
  draw(catId) {
    const all = TRIVIA_QUESTIONS[catId];
    const key = 'bdg-used-' + catId;
    let used = store.get(key, []);
    // Read out with no options, "Which of these…" questions can't be answered.
    const ok = i => !/\b(of these|following)\b/i.test(all[i][0]);
    let avail = all.map((_, i) => i).filter(i => ok(i) && !used.includes(i));
    if (!avail.length) { used = []; avail = all.map((_, i) => i).filter(ok); }
    const i = pickRandom(avail);
    used.push(i);
    store.set(key, used);
    return { cat: catId, q: all[i][0], answer: all[i][1] };
  }

  ask(catId) {
    this.q = this.draw(catId);
    this.phase = 'question';
    const c = this.cat(catId), who = this.name(this.turnPid);
    this.msg = '';
    Speech.say(this.judges().length
      ? `${c.name} question for ${who}! Someone read it out from your phone.`
      : `${c.name} question for ${who}! ${this.q.q}`);
    this.h.update();
  }

  /* Everyone else who's here can read the question out and judge the answer. */
  judges() { return this.h.activePlayers().filter(p => p.pid !== this.turnPid); }

  judge(right, by) {
    if (this.phase !== 'question') return;
    const pid = this.turnPid, who = this.name(pid), m = this.move;
    this.q.result = right;
    this.q.by = by;
    if (right) {
      this.msg = `✅ ${who} got it right${by ? ` (said ${this.name(by)})` : ''}: “${this.q.answer}”.`;
      this.settle(`Correct! ${who} stays on square ${m.to}.`);
      return;
    }
    this.msg = `❌ Not quite${by ? ` (said ${this.name(by)})` : ''}: it was “${this.q.answer}”. ${who} goes back.`;
    Speech.say(`Wrong! It was ${this.q.answer}. ${who} goes back.`, { finish: true });
    this.phase = 'moving';
    const back = [];
    for (let k = m.path.length - 2; k >= 0; k--) back.push(m.path[k]);
    back.push(m.from);
    this.h.update();
    this.later(1200, () => this.hop(pid, m.i, back, () => { this.phase = 'pause'; this.h.update(); this.later(900, () => this.nextTurn()); }));
  }

  /* ------------------------- Actions ------------------------- */
  onAction(p, action, value) {
    const mine = p.host || p.pid === this.turnPid;
    if (action === 'roll' && mine) this.roll();
    else if (action === 'piece' && mine) this.choose(value);
    else if (action === 'judge' && this.phase === 'question' && (p.host || p.pid !== this.turnPid)) this.judge(value === 'right', p.host ? null : p.pid);
    else if (action === 'skip' && p.host && (this.phase === 'roll' || this.phase === 'choose')) this.nextTurn();
    else if (action === 'reread' && p.host && this.phase === 'question') Speech.say(`${this.q.q}`, { force: true });
  }

  onPlayersChanged() {
    // Someone whose phone drops off keeps their turn (the TV has Skip turn).
    if (this.phase === 'roll' && !this.turnPid) this.startTurn(this.h.activePlayers()[0]?.pid);
    else this.h.update();
  }

  /* ------------------------- TV ------------------------- */
  hideFooter() { return true; }

  pieceHtml(pid, i, extra = '') {
    const p = this.h.player(pid);
    if (!p) return '';
    const t = TOKENS[p.token % TOKENS.length];
    const turn = pid === this.turnPid && this.phase !== 'over';
    const moving = turn && this.move && this.move.i === i && ['moving', 'slide'].includes(this.phase);
    return `<span class="sl-piece ${turn ? 'turn' : ''} ${moving ? 'moving' : ''} ${extra}" style="background:${t.color}" title="${esc(p.name)} ${i + 1}">${t.emoji}<b>${i + 1}</b></span>`;
  }

  squareHtml(n) {
    const s = this.sq(n), { c, row } = snakesCell(n);
    let bg = '#2b4466', icon = '', label = '';
    if (s.t === 'q') { const k = this.cat(s.cat); bg = k.color; icon = k.icon; }
    else if (s.t === 'start') { bg = '#3a6b47'; icon = '🚪'; label = 'Start'; }
    else if (s.t === 'end') { bg = '#ffcf4a'; icon = '🏁'; label = 'Finish'; }
    else if (s.t === 'again') { bg = '#eceff1'; icon = '🎲'; label = 'Again'; }
    else if (s.t === 'safe') { bg = '#78909c'; icon = '🛡️'; label = 'Safe'; }
    else if (s.t === 'snake') { bg = '#4a2c2c'; icon = '🐍'; label = `→ ${s.to}`; }
    else if (s.t === 'ladder') { bg = '#3e5f2c'; icon = '🪜'; label = `→ ${s.to}`; }
    const light = ['again', 'end', 'q'].includes(s.t) && !(s.t === 'q' && ['geo', 'sci'].includes(s.cat)) ? 'light' : '';
    return `<div class="sl-sq ${light} t-${s.t}" style="grid-column:${c + 1};grid-row:${row + 1};background:${bg}">
      <span class="n">${n}</span><span class="ic">${icon}</span>${label ? `<span class="lb">${label}</span>` : ''}</div>`;
  }

  /* Snakes and ladders drawn over the board, in units of one square. */
  overlaySvg() {
    const at = n => { const { c, row } = snakesCell(n); return [c + 0.5, row + 0.5]; };
    let out = '';
    SNAKES_BOARD.forEach((s, n) => {
      if (!s || (s.t !== 'snake' && s.t !== 'ladder')) return;
      let [x1, y1] = at(n), [x2, y2] = at(s.to);
      // Start and end a little way in from each square's middle, so its icon stays clear.
      const ux = (x2 - x1) / Math.hypot(x2 - x1, y2 - y1), uy = (y2 - y1) / Math.hypot(x2 - x1, y2 - y1);
      x1 += ux * 0.3; y1 += uy * 0.3; x2 -= ux * 0.3; y2 -= uy * 0.3;
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
      if (s.t === 'ladder') {
        const w = 0.11;
        let rungs = '';
        const k = Math.max(3, Math.round(len / 0.28));
        for (let j = 1; j < k; j++) {
          const t = j / k, cx = x1 + dx * t, cy = y1 + dy * t;
          rungs += `<line x1="${cx + nx * w}" y1="${cy + ny * w}" x2="${cx - nx * w}" y2="${cy - ny * w}"/>`;
        }
        out += `<g class="ladder"><line x1="${x1 + nx * w}" y1="${y1 + ny * w}" x2="${x2 + nx * w}" y2="${y2 + ny * w}"/>
          <line x1="${x1 - nx * w}" y1="${y1 - ny * w}" x2="${x2 - nx * w}" y2="${y2 - ny * w}"/>${rungs}</g>`;
      } else {
        const a = 0.28;
        const c1 = [x1 + dx / 3 + nx * a, y1 + dy / 3 + ny * a], c2 = [x1 + 2 * dx / 3 - nx * a, y1 + 2 * dy / 3 - ny * a];
        const d = `M${x1},${y1} C${c1} ${c2} ${x2},${y2}`;
        out += `<g class="snake"><path class="body" d="${d}"/><path class="stripe" d="${d}"/>
          <circle class="head" cx="${x1}" cy="${y1}" r="0.12"/></g>`;
      }
    });
    return `<svg class="sl-over" viewBox="0 0 ${SNAKES_COLS} ${SNAKES_ROWS}" preserveAspectRatio="none">${out}</svg>`;
  }

  /* The pieces on the board, and markers where the dice would take them. */
  piecesLayerHtml() {
    const at = {};
    for (const p of this.h.players) {
      this.P(p.pid).forEach((pos, i) => { if (pos > 0) (at[pos] = at[pos] || []).push(this.pieceHtml(p.pid, i)); });
    }
    const marks = {};
    if (this.phase === 'choose') {
      for (const m of this.moves) if (m.ok) (marks[m.to] = marks[m.to] || []).push(m.i + 1);
    }
    const cells = new Set([...Object.keys(at), ...Object.keys(marks)].map(Number));
    return [...cells].map(n => {
      const { c, row } = snakesCell(n);
      const mk = marks[n] ? `<span class="sl-mark">${marks[n].map(k => `<b>${k}</b>`).join('')}</span>` : '';
      return `<div class="sl-cell ${marks[n] ? 'target' : ''}" style="grid-column:${c + 1};grid-row:${row + 1}">${mk}<div class="sl-stack ${(at[n] || []).length > 6 ? 'lots' : (at[n] || []).length > 2 ? 'many' : ''}">${(at[n] || []).join('')}</div></div>`;
    }).join('');
  }

  sideHtml() {
    const turn = this.turnPid && this.h.player(this.turnPid);
    const who = turn ? esc(turn.name) : '';
    let main = '';
    const die = (n, cls = '') => `<div class="sl-die ${cls}">${dieSvg(n)}</div>`;
    if (this.phase === 'intro') main = `<div class="sl-big">🐍 Snakes &amp; Questions</div><div class="sl-msg">Get ready…</div>`;
    else if (this.phase === 'roll') {
      main = turn ? `${die(null)}<div class="sl-msg">Tap <b>🎲 Roll</b> on your phone</div>
        <div class="actions"><button class="btn" data-act="roll">🎲 Roll for ${who}</button><button class="btn" data-act="skip">Skip turn</button></div>`
        : '<div class="sl-msg">Waiting for players…</div>';
    } else if (this.phase === 'rolling') main = die(this.dice, 'rolling');
    else if (this.phase === 'choose') {
      main = `${die(this.dice)}<div class="sl-msg">${who}, choose a piece</div>
        <div class="sl-moves">${this.moves.map(m => `<button class="sl-move" data-act="piece" data-val="${m.i}" ${m.ok ? '' : 'disabled'}>
          ${this.pieceHtml(this.turnPid, m.i)}<span>${m.ok ? `→ ${m.to}` : ''}<small>${esc(m.note)}</small></span></button>`).join('')}</div>
        <div class="actions"><button class="btn small" data-act="skip">Skip turn</button></div>`;
    } else if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      main = `<div class="sl-q" style="border-color:${c.color}">
          <div class="cat-banner" style="background:${c.color}">${c.icon} ${esc(c.name)}</div>
          <div class="sl-qtext">${esc(this.q.q)}</div>
          <div class="sl-msg">${who}, answer out loud! ${this.judges().length ? 'Everyone else has the answer on their phone.' : ''}</div>
        </div>
        <div class="actions"><button class="btn" data-act="judge" data-val="right">✅ Right</button><button class="btn" data-act="judge" data-val="wrong">❌ Wrong</button><button class="btn" data-act="reread">🔊 Read it</button></div>`;
    } else if (this.phase === 'nomove') main = `${die(this.dice)}<div class="sl-msg">${esc(this.msg)}</div>`;
    else main = this.dice ? die(this.dice) : '';
    const showMsg = this.msg && !['nomove', 'intro'].includes(this.phase);
    return `
      ${turn && this.phase !== 'intro' ? `<div class="sl-turn">${tokenHtml(turn)} <span>${who}'s turn</span></div>` : ''}
      <div class="sl-main">${main}</div>
      ${showMsg ? `<div class="sl-news">${esc(this.msg)}</div>` : ''}
      <div class="sl-homes ${this.h.players.length > 4 ? 'two' : ''}">${this.h.players.map(p => this.homeRowHtml(p)).join('')}</div>`;
  }

  /* A row per player: their pieces still at home, and how many have finished. */
  homeRowHtml(p) {
    const ps = this.P(p.pid);
    const home = ps.map((pos, i) => pos === 0 ? this.pieceHtml(p.pid, i, 'small') : '').join('');
    const done = ps.filter(pos => pos === SNAKES_END).length;
    const where = ps.map(pos => pos === 0 ? '🏠' : pos === SNAKES_END ? '🏁' : pos).join(' · ');
    return `<div class="sl-home ${p.connected ? '' : 'off'} ${p.pid === this.turnPid ? 'turn' : ''}">
      ${tokenHtml(p)}<span class="nm">${esc(p.name)}</span><span class="where">${where}</span>
      <span class="hp">${home}${'🏁'.repeat(done)}</span></div>`;
  }

  renderHost() {
    if (this.phase === 'over') {
      return `<div class="confetti">🐍🎉🪜</div>
        <div class="winner">${esc(this.name(this.winners[0]))} wins!</div>
        <div class="stage-sub">${this.need === 1 ? 'First to the finish.' : 'Both pieces home at the finish.'}</div>
        ${this.h.overActionsHtml()}`;
    }
    return `<div class="sl">
      <div class="sl-board">
        <div class="sl-grid">${SNAKES_BOARD.map((s, n) => n ? this.squareHtml(n) : '').join('')}</div>
        ${this.overlaySvg()}
        <div class="sl-grid sl-layer">${this.piecesLayerHtml()}</div>
      </div>
      <div class="sl-side">${this.sideHtml()}</div>
    </div>`;
  }

  /* While the dice rolls, flick through faces on the TV. */
  afterRender() {
    clearInterval(this.dieTimer);
    const el = document.querySelector('.sl-die.rolling');
    if (!el) return;
    this.dieTimer = setInterval(() => {
      const d = document.querySelector('.sl-die.rolling');
      if (!d) return clearInterval(this.dieTimer);
      d.innerHTML = dieSvg(1 + Math.floor(Math.random() * 6));
    }, 90);
  }

  /* ------------------------- Phones ------------------------- */
  whereText(pid) {
    const ps = this.P(pid);
    return ps.map((pos, i) => `Piece ${i + 1}: ${pos === 0 ? 'at home' : pos === SNAKES_END ? 'finished 🏁' : `square ${pos}`}`).join(' · ');
  }

  viewFor(p) {
    const me = p.pid === this.turnPid;
    const who = this.name(this.turnPid);
    const where = this.whereText(p.pid);
    if (this.phase === 'intro') return { kind: 'message', emoji: '🐍', head: 'Snakes & Questions', text: 'Get ready to roll…' };
    if (this.phase === 'over') return this.h.overView(this.winners, p, this.need === 1 ? 'First piece to the finish wins.' : 'Both pieces at the finish wins.');
    if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      if (me) {
        return { kind: 'message', emoji: c.icon, head: `${c.name} question!`, text: `${this.q.q}\n\nSay your answer out loud. The others will say if you're right.` };
      }
      return {
        kind: 'message', emoji: c.icon, head: `Read this out to ${who}:`, html: true,
        text: `<div class="sl-pq">${esc(this.q.q)}</div><div class="sl-pa">Answer: <b>${esc(this.q.answer)}</b></div>Then press whether ${esc(who)} got it right.`,
        buttons: [{ label: '✅ Correct', action: 'judge', value: 'right', style: 'good' }, { label: '❌ Wrong', action: 'judge', value: 'wrong', style: 'bad' }],
      };
    }
    if (me && this.phase === 'roll') return { kind: 'roll', title: this.again ? 'Roll again!' : 'Your turn!', prompt: where, action: 'roll' };
    if (me && this.phase === 'rolling') return { kind: 'roll', title: 'Rolling…', rolling: true, action: 'roll' };
    if (me && this.phase === 'choose') {
      return {
        kind: 'choice', die: this.dice, title: `You rolled a ${this.dice}!`, prompt: 'Which piece?', layout: 'list', action: 'piece',
        options: this.moves.map(m => ({
          value: m.i, disabled: !m.ok, color: TOKENS[p.token % TOKENS.length].color, sym: String(m.i + 1),
          label: m.ok ? `Piece ${m.i + 1}: ${m.from === 0 ? 'home' : m.from} → ${m.to}` : `Piece ${m.i + 1}`, note: m.note,
        })),
      };
    }
    const head = me ? '' : this.turnPid ? `${who}'s turn` : 'Waiting…';
    let text = this.msg || '';
    if (!me && this.phase === 'rolling') text = `${who} is rolling…`;
    if (!me && this.phase === 'choose') text = `${who} rolled a ${this.dice} and is choosing a piece.`;
    return { kind: 'message', emoji: me ? '🎲' : '🐍', die: ['choose', 'nomove'].includes(this.phase) ? this.dice : null, head: head || (this.phase === 'nomove' ? 'No move' : 'Moving…'), text: `${text}${text ? '\n\n' : ''}You: ${where}` };
  }
}
