/*
 * Snakes & Questions — a board game on the TV, played with dice on the phones.
 *
 * Each player has 2 pieces, which both start on square 1. On your turn you tap Roll
 * on your phone, then choose which piece to move. The finish (square 50) needs an exact roll: any extra bounces you back.
 *
 * Squares:
 *  - question (the six Triv Purs categories): the OTHER players' phones show the
 *    question and its answer. They read it out, and the first to press Correct or
 *    Wrong decides. Right: the piece stays. Wrong: it goes back to where it was.
 *  - snake: slide down to a plain or safe square.
 *  - ladder: climb up to a question square, which you have to answer to stay there.
 *  - roll again.
 *  - safe: nobody can be knocked off it (nor off start or the finish).
 * A square holds at most 2 pieces (except the start and the finish).
 * Land where an opponent's piece is (unless it's safe) and it goes back to the start.
 * If two players' pieces are there, the player who landed chooses which one goes.
 * A safe square with 2 pieces on it is full: you can't move there.
 * On a question square that only happens if you answer correctly.
 * Full game: the first player with both pieces at the finish wins.
 * Quick game: the first to get either piece to the finish wins.
 */
const SNAKES_COLS = 10, SNAKES_ROWS = 5; // an odd number of rows puts the finish top right
const SNAKES_END = SNAKES_COLS * SNAKES_ROWS; // 50

/* The board, square 1 to 50. Category ids are the Triv Purs ones. */
const SNAKES_BOARD = (() => {
  const S = { start: { t: 'start' }, end: { t: 'end' }, again: { t: 'again' }, safe: { t: 'safe' }, plain: { t: 'plain' } };
  const q = cat => ({ t: 'q', cat });
  const snake = to => ({ t: 'snake', to });
  const ladder = to => ({ t: 'ladder', to });
  return [null,
    /*  1–10 */ S.start, q('geo'), q('tv'), ladder(18), q('hist'), S.plain, ladder(15), q('music'), S.again, q('sci'),
    /* 11–20 */ q('sport'), q('geo'), ladder(29), S.safe, q('sci'), snake(6), q('tv'), q('music'), q('hist'), S.plain,
    /* 21–30 */ q('music'), S.safe, q('sci'), ladder(45), q('sport'), snake(14), q('geo'), q('tv'), q('sport'), q('hist'),
    /* 31–40 */ S.again, q('music'), q('sci'), S.safe, q('sport'), q('geo'), snake(22), q('tv'), snake(20), q('hist'),
    /* 41–50 */ q('music'), q('sci'), S.again, q('sport'), q('hist'), S.safe, q('geo'), snake(34), q('tv'), S.end,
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
    this.easyQuestions = true;   // players with 🌱 easier questions get the easier bank (see draw)
    this.pieces = {};    // pid -> [pos, pos]; 1 = start, 50 = finished
    this.phase = 'intro';
    this.dice = null;
    this.moves = [];
    this.msg = '';       // what just happened, shown on the TV and phones
    this.winners = [];
    this.over = false;
    this.turnPid = null;
    this.rollNo = 0;     // which roll this is, so the 3D dice knows a new roll from a redraw
    // Roll ids start with this, so a phone left open while the TV reloads never takes
    // the new game's roll 1 for a roll it has already shown.
    this.gameId = makeId(6);
    Dice3D.load();       // fetch Three.js for the TV's 3D dice (each phone loads its own)
    // If the TV loses (or gets back) its 3D, switch between it and the flat dice.
    Dice3D.onState = () => { if (this.h.game === this) this.h.update(); };
    Speech.say(`Snakes and Questions! Roll the dice on your phone and move one of your two pieces. Land on someone and they go back to the start. ${need === 1 ? 'The first piece to reach the finish wins.' : 'Get both pieces to the finish to win.'}`, { finish: true });
    // The first turn waits for the introduction to finish (see the board game).
    this.timer = Speech.afterSpeech(() => { if (this.h.game === this) this.startTurn(this.h.activePlayers()[0]?.pid); },
      { min: Speech.mode === 'off' ? 600 : 4000, max: 45000 });
  }

  destroy() { clearTimeout(this.timer); clearInterval(this.timer); clearInterval(this.dieTimer); Dice3D.stop(); Dice3D.onState = null; }

  P(pid) { return this.pieces[pid] || (this.pieces[pid] = [1, 1]); }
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
  later(ms, fn) { clearTimeout(this.timer); clearInterval(this.timer); this.timer = setTimeout(() => { if (this.h.game === this) fn(); }, ms); }

  /* ------------------------- Turns ------------------------- */
  startTurn(pid, again = false) {
    // "Roll again" was earned by pid: whoever takes over from them just rolls.
    if (!pid || !this.h.player(pid)?.connected) { pid = this.nextPid(pid); again = false; }
    this.pending = null;
    if (!pid) { this.phase = 'roll'; this.turnPid = null; this.h.update(); return; }
    this.turnPid = pid;
    this.turnIdx = this.h.players.findIndex(p => p.pid === pid);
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
    let i = ps.findIndex(p => p.pid === pid);
    // The player whose turn it was has been removed: carry on from their place in the order.
    if (i < 0 && pid && pid === this.turnPid && this.turnIdx >= 0) i = this.turnIdx - 1;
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
    this.rollNo++;
    Sfx.play('dice', 1100);
    this.h.update();
    this.later(1100, () => this.afterRoll());
  }

  afterRoll() {
    this.moves = [0, 1].map(i => this.planMove(this.turnPid, i, this.dice));
    const ok = this.moves.filter(m => m.ok);
    const who = this.name(this.turnPid);
    if (!ok.length) {
      this.phase = 'nomove';
      this.msg = `${who} rolled a ${this.dice} and can't move.`;
      Speech.say(this.msg, { finish: true });
      this.h.update();
      this.later(2800, () => this.nextTurn());
      return;
    }
    this.phase = 'choose';
    // Nothing to choose when only one piece can move, or both are on the same square:
    // show the roll for a moment, then move it.
    const same = ok.length === 2 && ok[0].from === ok[1].from;
    this.auto = ok.length === 1 || same ? ok[0].i : null;
    if (this.auto != null) {
      Speech.say(`${who} rolled a ${this.dice}.`);
      this.h.update();
      this.later(1600, () => this.choose(this.auto));
      return;
    }
    Speech.say(`${who} rolled a ${this.dice}. Which piece do you want to move?`);
    this.h.update();
  }

  /* What moving piece i by d would do, for the buttons and the TV. */
  planMove(pid, i, d) {
    const from = this.P(pid)[i];
    const m = { i, from, ok: false };
    if (from === SNAKES_END) return { ...m, note: 'Already at the finish' };
    const path = [];
    let to;
    let pos = from, dir = 1;
    for (let k = 0; k < d; k++) {
      if (pos === SNAKES_END) dir = -1;
      pos += dir;
      path.push(pos);
    }
    to = pos;
    const s = this.sq(to);
    const rest = s.t === 'snake' || s.t === 'ladder' ? s.to : to;
    const bump = this.isSafe(rest) ? [] : this.othersOn(rest, pid);
    const there = this.othersOn(rest, pid).length + this.P(pid).filter((p, j) => j !== i && p === rest).length;
    if (this.sq(rest).t === 'safe' && there >= 2) return { ...m, note: `🛡️ Square ${rest} is safe and full` };
    const bounced = from + d > SNAKES_END;
    const bits = [];
    if (bounced) bits.push(`bounces back to ${to}`);
    if (s.t === 'q') bits.push(`${this.cat(s.cat).icon} ${this.cat(s.cat).name} question`);
    else if (s.t === 'snake') bits.push(`🐍 Snake! Down to ${s.to}`);
    else if (s.t === 'ladder') { const c = this.cat(this.sq(s.to).cat); bits.push(`🪜 Ladder up to ${s.to}, if you answer ${c ? `a ${c.icon} ${c.name} question` : 'a question'}`); }
    else if (s.t === 'again') bits.push('🎲 Roll again');
    else if (s.t === 'safe') bits.push('🛡️ Safe square');
    else if (s.t === 'end') bits.push('🏁 Reaches the finish!');
    if (bump.length) {
      const names = [...new Set(bump.map(b => this.name(b.pid)))];
      const who = names.length > 1 ? `${names.join(' or ')} (you choose)` : names[0];
      bits.push(`💥 Sends ${who} back to the start${this.sq(rest).t === 'q' ? ' if you get it right' : ''}!`);
    }
    return { ...m, ok: true, to, rest, path, bump, note: bits.join(' · ') || `Square ${to}` };
  }

  choose(i) {
    if (this.phase !== 'choose') return;
    const m = this.moves[+i];
    if (!m?.ok) return;
    this.phase = 'moving';
    this.auto = null;
    this.move = m;
    this.msg = '';
    this.hop(this.turnPid, m.i, m.path, () => this.land());
  }

  /* Move a piece one square at a time along path, then call done. */
  hop(pid, i, path, done) {
    const steps = path.slice();
    let n = 0;
    const tick = () => {
      if (!steps.length) return done();
      const prev = this.P(pid)[i];
      const next = steps.shift();
      this.P(pid)[i] = next;
      this._anim = { pid, i, kind: 'hop', from: prev, to: next, duration: 240 };
      Sfx.play('step', n++);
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
      this._anim = { pid, i: m.i, kind: s.t, from: m.to, to: s.to, duration: 820 };
      Sfx.play(s.t);
      this.h.update();
      this.later(900, () => {
        this.P(pid)[m.i] = s.to;
        const top = this.sq(s.to);
        if (top.t === 'q') { Speech.say('A ladder! Answer this to stay at the top.', { finish: true }); return this.ask(top.cat); }
        this.settle(s.t === 'snake' ? 'Oh no, a snake!' : 'A ladder!');
      });
      return;
    }
    this.msg = '';
    this.settle('', s.t === 'again');
  }

  /* The piece has come to rest: knock off anyone there, then the next turn. */
  settle(said = '', again = false) {
    const pid = this.turnPid, at = this.P(pid)[this.move.i];
    const victims = this.isSafe(at) ? [] : this.othersOn(at, pid);
    // Two different players there: the one who landed picks who goes back.
    if (new Set(victims.map(v => v.pid)).size > 1) {
      this.pending = { said, again, victims };
      this.phase = 'bump';
      if (said) Speech.say(said, { finish: true });
      Speech.say(`${this.name(pid)}, who goes back to the start? ${listNames(victims.map(v => this.name(v.pid))).replace(' and ', ' or ')}?`);
      this.h.update();
      return;
    }
    this.afterBump(said, again, victims[0]);
  }

  pickBump(k) {
    if (this.phase !== 'bump') return;
    const v = this.pending.victims[+k];
    if (!v) return;
    const { said, again } = this.pending;
    this.pending = null;
    this.afterBump(said, again, v);
  }

  /* Send one piece (if any) back to the start, then the finish, roll again or the next turn. */
  afterBump(said, again, bumped) {
    const pid = this.turnPid, who = this.name(pid), at = this.P(pid)[this.move.i];
    const lines = said && this.phase !== 'bump' ? [said] : [];
    if (bumped) {
      const bumpedFrom = this.P(bumped.pid)[bumped.i];
      this.P(bumped.pid)[bumped.i] = 1;
      this._anim = { pid: bumped.pid, i: bumped.i, kind: 'bump', from: bumpedFrom, to: 1, duration: 520 };
      Sfx.play('bump');
      const name = this.name(bumped.pid);
      this.msg = `${this.msg ? this.msg + ' ' : ''}💥 ${who} sent ${name} back to the start!`;
      lines.push(`${who} sends ${name} back to the start!`);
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
    if (!this.h.player(pid)) return this.nextTurn();   // removed just as they got there
    this.phase = 'over';
    this.over = true;
    this.winners = [pid];
    this.h.finishGame(this.winners);
    Speech.say(`${this.name(pid)} ${this.need === 1 ? 'reaches the finish' : 'has both pieces at the finish'} and wins Snakes and Questions!`);
    this.h.update();
  }

  /* ------------------------- Questions ------------------------- */
  /* The question bank follows the player answering (🌱 easier questions or not). */
  draw(catId, easy = false) {
    const { all, key } = triviaBank(catId, easy);
    let used = store.get(key, []);
    // Read out with no options, "Which of these…" questions can't be answered.
    const ok = i => !Blind.needsChoices(all[i][0]);
    let avail = all.map((_, i) => i).filter(i => ok(i) && !used.includes(i));
    if (!avail.length) { used = []; avail = all.map((_, i) => i).filter(ok); }
    const i = pickRandom(avail);
    used.push(i);
    store.set(key, used);
    return { cat: catId, q: all[i][0], answer: all[i][1] };
  }

  ask(catId) {
    this.q = this.draw(catId, !!this.h.player(this.turnPid)?.easy);
    this.phase = 'question';
    const c = this.cat(catId), who = this.name(this.turnPid);
    this.msg = '';
    // The TV reads the question; the others have it (and the answer) on their phones.
    Speech.say(Speech.readsQuestions() ? `${c.name} question for ${who}! ${this.q.q}` : `${c.name} question for ${who}!`);
    this.h.update();
  }

  /* Everyone else who's here can read the question out and judge the answer. */
  judges() { return this.h.activePlayers().filter(p => p.pid !== this.turnPid); }

  judge(right, by) {
    if (this.phase !== 'question') return;
    const pid = this.turnPid, who = this.name(pid), m = this.move;
    this.q.result = right;
    this.q.by = by;
    Sfx.play(right ? 'right' : 'wrong');
    if (right) {
      this.msg = `✅ ${who} got it right${by ? ` (said ${this.name(by)})` : ''}: “${this.q.answer}”.`;
      this.settle(`Correct! ${who} stays on square ${this.P(pid)[m.i]}.`);
      return;
    }
    this.msg = `❌ Not quite${by ? ` (said ${this.name(by)})` : ''}: it was “${this.q.answer}”. ${who} goes back.`;
    Speech.say(`Wrong! It was ${this.q.answer}. ${who} goes back.`, { finish: true });
    this.phase = 'moving';
    const back = [];
    for (let k = m.path.length - 2; k >= 0; k--) back.push(m.path[k]);
    back.push(m.from);
    this.h.update();
    // Off a ladder top, slide back down to its foot first.
    if (this.P(pid)[m.i] !== m.to) back.unshift(m.to);
    this.later(1200, () => this.hop(pid, m.i, back, () => { this.phase = 'pause'; this.h.update(); this.later(900, () => this.nextTurn()); }));
  }

  /* ------------------------- Actions ------------------------- */
  onAction(p, action, value) {
    const mine = p.host || p.pid === this.turnPid;
    if (action === 'roll' && mine) this.roll();
    else if (action === 'piece' && mine) this.choose(value);
    else if (action === 'bump' && mine) this.pickBump(value);
    else if (action === 'judge' && this.phase === 'question' && (p.host || p.pid !== this.turnPid)) this.judge(value === 'right', p.host ? null : p.pid);
    else if (action === 'skip' && p.host && (this.phase === 'roll' || this.phase === 'choose')) this.nextTurn();
    else if (action === 'reread' && p.host && this.phase === 'question') Speech.say(`${this.q.q}`, { force: true });
  }

  onPlayersChanged() {
    // Someone whose phone drops off keeps their turn (the TV has Skip turn), but someone
    // removed from the game can't take it: move on, stopping their move if it's under way.
    // (In 'pause' their move is over and the next turn is already on its way.)
    const i = this.h.players.findIndex(p => p.pid === this.turnPid);
    if (i >= 0) this.turnIdx = i;   // players before them may have gone: keep their place right
    // Forget the pieces of anyone who has gone.
    const here = new Set(this.h.players.map(p => p.pid));
    for (const pid of Object.keys(this.pieces)) if (!here.has(pid)) delete this.pieces[pid];
    if (this.turnPid && i < 0 && ['roll', 'rolling', 'choose', 'question', 'bump', 'moving', 'slide'].includes(this.phase)) {
      clearTimeout(this.timer);
      this._anim = null;
      this.nextTurn();
    } else if (this.phase === 'roll' && !this.turnPid) this.startTurn(this.h.activePlayers()[0]?.pid);
    else {
      // A bump choice can name someone who has just been removed: don't offer them,
      // and don't leave the turn stuck if they were the only choice.
      if (this.phase === 'bump' && this.pending) {
        this.pending.victims = this.pending.victims.filter(v => here.has(v.pid));
        if (!this.pending.victims.length) {
          const { said, again } = this.pending;
          this.pending = null;
          this.afterBump(said, again, null);
          return;
        }
      }
      this.h.update();
    }
  }

  /* ------------------------- TV ------------------------- */
  hideFooter() { return true; }

  pieceHtml(pid, i, extra = '') {
    const p = this.h.player(pid);
    if (!p) return '';
    const t = TOKENS[p.token % TOKENS.length];
    const turn = pid === this.turnPid && this.phase !== 'over';
    const moving = turn && this.move && this.move.i === i && ['moving', 'slide'].includes(this.phase);
    // A counter standing on the board: its shadow, and the token itself, which lifts off when it jumps.
    return `<span class="sl-piece ${turn ? 'turn' : ''} ${moving ? 'moving' : ''} ${extra}" data-p="${esc(pid)}-${i}" title="${esc(p.name)} ${i + 1}"><span class="sl-shadow"></span><span class="sl-token" style="background-color:${t.color}">${t.emoji}<b>${i + 1}</b></span></span>`;
  }

  tileSvg(type) {
    const S = {
      start: '<svg class="sl-ico" viewBox="0 0 32 32" aria-hidden="true"><path d="M8 27V7l15 5.5L8 18" fill="#ffe58f" stroke="#22442a" stroke-width="2" stroke-linejoin="round"/><rect x="6" y="5" width="3.5" height="23" rx="1.7" fill="#fff7d1" stroke="#22442a" stroke-width="1.5"/></svg>',
      end: '<svg class="sl-ico" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 24h22l-2-12-5.5 4.5L16 8l-3.5 8.5L7 12z" fill="#fff7d1" stroke="#6b4400" stroke-width="1.8" stroke-linejoin="round"/><rect x="5" y="24" width="22" height="3.5" rx="1.5" fill="#ffd166" stroke="#6b4400" stroke-width="1.5"/><circle cx="16" cy="6.5" r="2" fill="#fff"/><circle cx="6.5" cy="10.5" r="1.7" fill="#fff"/><circle cx="25.5" cy="10.5" r="1.7" fill="#fff"/></svg>',
      again: '<svg class="sl-ico" viewBox="0 0 32 32" aria-hidden="true"><path d="M24 12a9 9 0 1 0 1.5 8.5" fill="none" stroke="#1b3350" stroke-width="3.2" stroke-linecap="round"/><path d="M25.5 6.5v7h-7" fill="none" stroke="#1b3350" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15.5" cy="16" r="2.2" fill="#d64541"/></svg>',
      safe: '<svg class="sl-ico" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4L6 8.2v7.2c0 6.2 4.3 11.4 10 13.1 5.7-1.7 10-6.9 10-13.1V8.2L16 4z" fill="#dce7ee" stroke="#263845" stroke-width="2" stroke-linejoin="round"/><path d="M16 7.5l-6.5 2.7v5c0 4.5 2.8 8.3 6.5 9.8 3.7-1.5 6.5-5.3 6.5-9.8v-5L16 7.5z" fill="#81c784" opacity=".85"/><path d="M12.5 16l2.5 2.5 4.8-5" fill="none" stroke="#1b3b24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      snake: '<svg class="sl-ico sl-ico-sub" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v11m0 0l-4-4m4 4l4-4" fill="none" stroke="#ff9aa2" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      ladder: '<svg class="sl-ico sl-ico-sub" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V8m0 0l-4 4m4-4l4 4" fill="none" stroke="#ffe08a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };
    return S[type] || '';
  }

  squareHtml(n) {
    const s = this.sq(n), { c, row } = snakesCell(n);
    let bg = '#253d5c', icon = '', label = '';
    if (s.t === 'q') { const k = this.cat(s.cat); bg = k.color; icon = k.icon; }
    else if (s.t === 'start') { bg = '#2e6b44'; icon = this.tileSvg('start'); label = 'Start'; }
    else if (s.t === 'end') { bg = '#f7be38'; icon = this.tileSvg('end'); label = 'Finish'; }
    else if (s.t === 'again') { bg = '#eef3f7'; icon = this.tileSvg('again'); label = 'Again'; }
    else if (s.t === 'safe') { bg = '#5c7585'; icon = this.tileSvg('safe'); label = 'Safe'; }
    else if (s.t === 'snake') { bg = '#4d2530'; icon = this.tileSvg('snake'); label = `→ ${s.to}`; }
    else if (s.t === 'ladder') { bg = '#335932'; icon = this.tileSvg('ladder'); label = `→ ${s.to}`; }
    const light = ['again', 'end', 'q'].includes(s.t) && !(s.t === 'q' && ['geo', 'sci'].includes(s.cat)) ? 'light' : '';
    const alt = (c + row) % 2 === 1 ? 'alt' : '';
    return `<div class="sl-sq ${light} ${alt} t-${s.t}" data-sq="${n}" style="grid-column:${c + 1};grid-row:${row + 1};--sq-bg:${bg}">
      <span class="n">${n}</span><span class="ic">${icon}</span>${label ? `<span class="lb">${label}</span>` : ''}</div>`;
  }

  /* Geometry for a snake's cubic Bezier curve in board-unit coordinates. */
  snakeCurve(n, to, k) {
    const at = sq => { const { c, row } = snakesCell(sq); return [(c + 0.5) * k, row + 0.5]; };
    let [x1, y1] = at(n), [x2, y2] = at(to);
    const baseLen = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / baseLen, uy = (y2 - y1) / baseLen;
    x1 += ux * 0.28; y1 += uy * 0.28; x2 -= ux * 0.26; y2 -= uy * 0.26;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const dir = n % 2 === 0 ? 1 : -1;
    const amp = Math.min(0.42, Math.max(0.24, len * 0.16)) * dir;
    const c1x = x1 + dx * 0.33 + nx * amp, c1y = y1 + dy * 0.33 + ny * amp;
    const c2x = x1 + dx * 0.67 - nx * amp, c2y = y1 + dy * 0.67 - ny * amp;
    return { x1, y1, c1x, c1y, c2x, c2y, x2, y2, dx, dy, len, nx, ny };
  }

  /* Snakes and ladders drawn over the board, in units of one square. */
  overlaySvg() {
    const k = this.cellAspect || 1.6;
    const at = n => { const { c, row } = snakesCell(n); return [(c + 0.5) * k, row + 0.5]; };
    const palettes = [
      { id: 'coral', body: ['#ffb347', '#ef476f', '#9c2457'], head: ['#ff9b83', '#d93669'], belly: '#ffd166', stroke: '#70264c', dash: '1 11' },
      { id: 'emerald', body: ['#a7f3d0', '#10b981', '#065f46'], head: ['#6ee7b7', '#059669'], belly: '#fef08a', stroke: '#064e3b', dash: '4 8' },
      { id: 'amethyst', body: ['#e9d5ff', '#a855f7', '#581c87'], head: ['#d8b4fe', '#7e22ce'], belly: '#fde68a', stroke: '#3b0764', dash: '2 9' },
      { id: 'turquoise', body: ['#99f6e4', '#06b6d4', '#164e63'], head: ['#67e8f9', '#0891b2'], belly: '#fef9c3', stroke: '#083344', dash: '5 7' },
      { id: 'crimson', body: ['#fda4af', '#e11d48', '#881337'], head: ['#fb7185', '#be123c'], belly: '#fde047', stroke: '#4c0519', dash: '1 9' },
    ];
    let snakeIdx = 0;
    let defs = `
      <linearGradient id="slLadder" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#ffe7ad"/><stop offset=".45" stop-color="#c97d32"/><stop offset="1" stop-color="#703e19"/></linearGradient>
      <linearGradient id="slRung" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff0c2"/><stop offset=".55" stop-color="#d68b3c"/><stop offset="1" stop-color="#874c1d"/></linearGradient>`;
    // Light comes from the top left (as on the 3D dice), so everything casts a soft shadow
    // down and to the right. The shadows are all drawn first, so none falls on a snake or ladder.
    const SH = 'translate(.05 .09)';
    let out = '', shadows = '';
    SNAKES_BOARD.forEach((s, n) => {
      if (!s || (s.t !== 'snake' && s.t !== 'ladder')) return;
      if (s.t === 'ladder') {
        let [x1, y1] = at(n), [x2, y2] = at(s.to);
        const ux = (x2 - x1) / Math.hypot(x2 - x1, y2 - y1), uy = (y2 - y1) / Math.hypot(x2 - x1, y2 - y1);
        x1 += ux * 0.28; y1 += uy * 0.28; x2 -= ux * 0.28; y2 -= uy * 0.28;
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
        const w = 0.12;
        let rungs = '', pegs = '';
        const count = Math.max(3, Math.round(len / 0.27));
        for (let j = 1; j < count; j++) {
          const t = j / count, cx = x1 + dx * t, cy = y1 + dy * t;
          rungs += `<line class="rung-shadow" x1="${cx + nx * w}" y1="${cy + ny * w}" x2="${cx - nx * w}" y2="${cy - ny * w}"/>
            <line class="rung" x1="${cx + nx * w}" y1="${cy + ny * w}" x2="${cx - nx * w}" y2="${cy - ny * w}"/>`;
          pegs += `<circle class="peg" cx="${cx + nx * w}" cy="${cy + ny * w}" r=".022"/><circle class="peg" cx="${cx - nx * w}" cy="${cy - ny * w}" r=".022"/>`;
        }
        const rails = [1, -1].map(sg => `M${x1 + sg * nx * w},${y1 + sg * ny * w} L${x2 + sg * nx * w},${y2 + sg * ny * w}`).join(' ');
        let rungPath = '';
        for (let j = 1; j < count; j++) {
          const t = j / count, cx = x1 + dx * t, cy = y1 + dy * t;
          rungPath += `M${cx + nx * w},${cy + ny * w} L${cx - nx * w},${cy - ny * w} `;
        }
        shadows += `<g class="ladder-cast" transform="${SH}"><path class="soft" d="${rails}"/><path class="rails" d="${rails}"/><path class="rungs" d="${rungPath}"/></g>`;
        out += `<g class="ladder">
          <line class="rail-shadow" x1="${x1 + nx * w}" y1="${y1 + ny * w}" x2="${x2 + nx * w}" y2="${y2 + ny * w}"/>
          <line class="rail-shadow" x1="${x1 - nx * w}" y1="${y1 - ny * w}" x2="${x2 - nx * w}" y2="${y2 - ny * w}"/>
          ${rungs}
          <line class="rail" x1="${x1 + nx * w}" y1="${y1 + ny * w}" x2="${x2 + nx * w}" y2="${y2 + ny * w}"/>
          <line class="rail" x1="${x1 - nx * w}" y1="${y1 - ny * w}" x2="${x2 - nx * w}" y2="${y2 - ny * w}"/>
          <line class="rail-hi" x1="${x1 + nx * w}" y1="${y1 + ny * w}" x2="${x2 + nx * w}" y2="${y2 + ny * w}"/>
          <line class="rail-hi" x1="${x1 - nx * w}" y1="${y1 - ny * w}" x2="${x2 - nx * w}" y2="${y2 - ny * w}"/>
          ${pegs}</g>`;
      } else {
        const pal = palettes[snakeIdx++ % palettes.length];
        const gId = `slS_${n}`, hId = `slH_${n}`;
        defs += `<linearGradient id="${gId}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${pal.body[0]}"/><stop offset=".5" stop-color="${pal.body[1]}"/><stop offset="1" stop-color="${pal.body[2]}"/></linearGradient>
          <linearGradient id="${hId}" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="${pal.head[0]}"/><stop offset="1" stop-color="${pal.head[1]}"/></linearGradient>`;
        const g = this.snakeCurve(n, s.to, k);
        const d = `M${g.x1},${g.y1} C${g.c1x},${g.c1y} ${g.c2x},${g.c2y} ${g.x2},${g.y2}`;
        const headAngle = Math.atan2(g.c1y - g.y1, g.c1x - g.x1) * 180 / Math.PI;
        const tailAngle = Math.atan2(g.y2 - g.c2y, g.x2 - g.c2x) * 180 / Math.PI;
        shadows += `<g class="snake-cast" transform="${SH}"><path class="soft" d="${d}"/><path class="core" d="${d}"/>
          <ellipse cx="${g.x1}" cy="${g.y1}" rx=".15" ry=".13"/><ellipse class="soft" cx="${g.x1}" cy="${g.y1}" rx=".19" ry=".17"/></g>`;
        // A round body: a dark outline, the colours, darker underneath, then highlights on top.
        out += `<g class="snake">
          <path class="shadow" d="${d}"/>
          <path class="outline" d="${d}" style="stroke:${pal.stroke}"/>
          <path class="body" d="${d}" style="stroke:url(#${gId})"/>
          <path class="under" d="${d}" transform="translate(.012 .022)"/>
          <path class="belly" d="${d}" style="stroke:${pal.belly};stroke-dasharray:${pal.dash}"/>
          <path class="hi" d="${d}" transform="translate(-.01 -.022)"/>
          <path class="gloss" d="${d}" transform="translate(-.016 -.034)"/>
          <g class="snake-tail" transform="translate(${g.x2} ${g.y2}) rotate(${tailAngle}) scale(.22)">
            <path d="M-.12 -.26 L.48 0 L-.12 .26 Z" fill="${pal.body[2]}" stroke="${pal.stroke}" stroke-width=".07" stroke-linejoin="round"/>
          </g>
          <g class="snake-head" transform="translate(${g.x1} ${g.y1}) rotate(${headAngle}) scale(.36)">
            <path class="face" style="fill:url(#${hId});stroke:${pal.stroke}" d="M-.32 0 C-.32-.16-.22-.24-.1-.23 C-.01-.33.14-.31.2-.22 C.26-.18.29-.11.31-.08 C.41-.045.41.045.31.08 C.29.11.26.18.2.22 C.14.31-.01.33-.1.23 C-.22.24-.32.16-.32 0Z"/>
            <path class="brow" style="stroke:${pal.stroke}" d="M-.08-.16 Q.01-.23.1-.16 M-.08.16 Q.01.23.1.16"/>
            <circle class="eye-white" style="stroke:${pal.stroke}" cx=".035" cy="-.105" r=".08"/><circle class="eye-white" style="stroke:${pal.stroke}" cx=".035" cy=".105" r=".08"/>
            <circle class="pupil" cx=".065" cy="-.105" r=".04"/><circle class="pupil" cx=".065" cy=".105" r=".04"/>
            <circle class="eye-glint" cx=".078" cy="-.12" r=".014"/><circle class="eye-glint" cx=".078" cy=".09" r=".014"/>
            <circle class="nostril" style="fill:${pal.stroke}" cx=".255" cy="-.035" r=".018"/><circle class="nostril" style="fill:${pal.stroke}" cx=".255" cy=".035" r=".018"/>
            <path class="tongue" d="M.38 0 L.53 0 M.53 0 L.62-.068 M.53 0 L.62.068"/>
          </g></g>`;
      }
    });
    return `<svg class="sl-over" viewBox="0 0 ${SNAKES_COLS * k} ${SNAKES_ROWS}" preserveAspectRatio="none" aria-hidden="true"><defs>${defs}</defs><g class="cast">${shadows}</g>${out}</svg>`;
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
      return `<div class="sl-cell ${marks[n] ? 'target' : ''}" style="grid-column:${c + 1};grid-row:${row + 1}">${mk}<div class="sl-stack ${`n${Math.min((at[n] || []).length, 9)}`}">${(at[n] || []).join('')}</div></div>`;
    }).join('');
  }

  /* The TV's only words: one line in the header saying whose turn it is and what's
     happening, with small buttons for when someone is away from their phone. */
  headerHtml() {
    if (this.phase === 'intro' || this.phase === 'over') return '';
    const turn = this.turnPid && this.h.player(this.turnPid);
    if (!turn) return '<div class="sl-status">Waiting for players…</div>';
    const who = esc(turn.name);
    const die = this.dice && this.phase !== 'roll' && this.phase !== 'rolling' ? `<span class="sl-mini">${dieSvg(this.dice)}</span>` : '';
    let text = '', btns = '';
    if (this.phase === 'roll') {
      text = this.msg ? esc(this.msg) : 'tap 🎲 Roll on your phone';
      btns = `<button class="btn small" data-act="roll" title="Roll for them">🎲</button><button class="btn small" data-act="skip">Skip</button>`;
    } else if (this.phase === 'rolling') text = 'rolling…';
    else if (this.phase === 'choose' && this.auto != null) text = `moving to square ${this.moves[this.auto].to}…`;
    else if (this.phase === 'choose') {
      text = 'choose a piece';
      btns = this.moves.filter(m => m.ok).map(m => `<button class="btn small" data-act="piece" data-val="${m.i}">Move ${m.i + 1}</button>`).join('')
        + '<button class="btn small" data-act="skip">Skip</button>';
    } else if (this.phase === 'bump') {
      text = 'who goes back to the start?';
      btns = this.pending.victims.map((v, k) => `<button class="btn small" data-act="bump" data-val="${k}">${esc(this.name(v.pid))}</button>`).join('');
    } else if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      text = `${c.icon} ${esc(c.name)} question: answer out loud!`;
      btns = '<button class="btn small" data-act="reread" title="Read it again">🔊</button><button class="btn small" data-act="judge" data-val="right">✅</button><button class="btn small" data-act="judge" data-val="wrong">❌</button>';
    } else text = esc(this.msg);
    return `<div class="sl-status">${tokenHtml(turn)}<b>${who}</b>${die}<span class="tx">${text}</span>${btns}</div>`;
  }

  renderHost() {
    if (this.phase === 'over') {
      return `<div class="confetti">🐍🎉🪜</div>
        <div class="winner">${esc(this.name(this.winners[0]))} wins!</div>
        <div class="stage-sub">${this.need === 1 ? 'First to the finish.' : 'Both pieces at the finish.'}</div>
        ${this.h.overActionsHtml()}`;
    }
    const callout = this.phase === 'slide' && this.msg
      ? `<div class="sl-pop sl-callout-wrap"><div class="sl-callout ${this.sq(this.move?.to)?.t === 'snake' ? 'bad' : 'good'}">${esc(this.msg)}</div></div>`
      : '';
    return `<div class="sl">
      <div class="sl-board"${this.cellPx ? ` style="--cell:${this.cellPx}px"` : ''}>
        <div class="sl-grid">${SNAKES_BOARD.map((s, n) => n ? this.squareHtml(n) : '').join('')}</div>
        ${this.overlaySvg()}
        <div class="sl-grid sl-layer">${this.piecesLayerHtml()}</div>
      </div>
      ${this.phase === 'rolling' && !Dice3D.ready ? `<div class="sl-pop"><div class="sl-die rolling">${dieSvg(this.dice)}</div></div>` : ''}
      ${callout}
      ${this.phase === 'intro' ? '<div class="sl-pop"><div class="sl-big">🐍 Snakes &amp; Questions<small>Get ready to roll…</small></div></div>' : ''}
    </div>`;
  }

  /* Run smooth piece animations (hop arc, snake curve slide, ladder climb, bump) after DOM render. */
  playPieceAnim() {
    const a = this._anim;
    if (!a) return;
    this._anim = null;
    const b = document.querySelector('.sl-board');
    const el = b?.querySelector(`.sl-piece[data-p="${CSS.escape(a.pid)}-${a.i}"]`);
    if (!b || !el || !el.animate) return;
    const cw = b.clientWidth / SNAKES_COLS, ch = b.clientHeight / SNAKES_ROWS;
    const cellCenter = sq => { const { c, row } = snakesCell(sq); return [(c + 0.5) * cw, (row + 0.5) * ch]; };
    const [fx, fy] = cellCenter(a.from), [tx, ty] = cellCenter(a.to);
    // The piece moves over the board; the token lifts off it, and its shadow shrinks and fades as it rises.
    const tok = el.querySelector('.sl-token'), sh = el.querySelector('.sl-shadow');
    const lifted = (lift, grow = 1.12) => [
      { transform: `translateY(${-lift}px) scale(${grow})` },
      { transform: `scale(${Math.max(0.45, 1 - lift / ch)})`, opacity: Math.max(0.3, 1 - lift / (ch * 1.2)) },
    ];
    const both = (frames, opts) => {   // frames: [[lift, grow], …] at even spacing
      tok?.animate(frames.map(([l, g]) => lifted(l, g)[0]), opts);
      sh?.animate(frames.map(([l, g]) => lifted(l, g)[1]), opts);
    };
    if (a.kind === 'hop' || a.kind === 'bump') {
      const dx = fx - tx, dy = fy - ty;
      const top = a.kind === 'bump' ? 1.38 : 1.2;
      const shape = [[0, 1], [0.72, top - 0.06], [1, top], [0.72, top - 0.06], [0, 1]];   // [share of the lift, size] at even steps
      let lift = a.kind === 'bump' ? Math.max(50, ch * 1.1) : Math.max(24, ch * 0.6);
      // Near the top row there isn't much room above the piece before the screen's main
      // area cuts it off. Check the whole arc (the piece rises from the start, while its
      // move across only gets going gently) and lower the jump until it all fits.
      if (tok) {
        const room = tok.getBoundingClientRect().top - (b.closest('main') || document.body).getBoundingClientRect().top - 4;
        const ease = f => (f < 0.5 ? 4 * f * f * f : 1 - Math.pow(2 - 2 * f, 3) / 2);   // a little slower to start than ease-in-out
        for (let f = 0.05; f < 1; f += 0.05) {
          const k = f * 4, j = Math.min(3, Math.floor(k)), u = k - j;
          const share = shape[j][0] + (shape[j + 1][0] - shape[j][0]) * u;
          const size = shape[j][1] + (shape[j + 1][1] - shape[j][1]) * u;
          const above = room + dy * (1 - ease(f)) - (size - 1) * tok.offsetHeight / 2;
          if (share > 0) lift = Math.min(lift, above / share);
        }
        lift = Math.max(8, lift);
      }
      const opts = { duration: a.duration, easing: 'ease-in-out' };
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], opts);
      both(shape.map(([sh, sz]) => [lift * sh, sz]), { duration: a.duration, easing: 'linear' });
    } else if (a.kind === 'snake') {
      const k = this.cellAspect || (cw / ch);
      const g = this.snakeCurve(a.from, a.to, k);
      const cubic = t => {
        const u = 1 - t;
        return [
          u * u * u * g.x1 + 3 * u * u * t * g.c1x + 3 * u * t * t * g.c2x + t * t * t * g.x2,
          u * u * u * g.y1 + 3 * u * u * t * g.c1y + 3 * u * t * t * g.c2y + t * t * t * g.y2,
        ];
      };
      const frames = [];
      for (let s = 0; s <= 14; s++) {
        const [sx, sy] = cubic(s / 14);
        frames.push({ transform: `translate(${sx * ch - fx}px, ${sy * ch - fy}px)` });
      }
      const opts = { duration: a.duration, easing: 'ease-in-out', fill: 'forwards' };
      el.animate(frames, opts);
      // Riding the snake, a little off the board.
      const r = ch * 0.12;
      both([[0, 1], [r, 1.15], [r, 1.15], [r, 1.12], [0, 1.05]], opts);
    } else if (a.kind === 'ladder') {
      const dx = tx - fx, dy = ty - fy;
      const opts = { duration: a.duration, easing: 'ease-in-out', fill: 'forwards' };
      el.animate([
        { transform: 'translate(0, 0)' },
        { transform: `translate(${dx * 0.33}px, ${dy * 0.33}px)` },
        { transform: `translate(${dx * 0.66}px, ${dy * 0.66}px)` },
        { transform: `translate(${dx}px, ${dy}px)` },
      ], opts);
      // Up a rung at a time: a little lift on each step.
      const r = ch * 0.16;
      both([[0, 1.1], [r, 1.18], [r * 0.4, 1.15], [r, 1.18], [r * 0.4, 1.15], [r, 1.18], [0, 1.1]], opts);
    }
  }

  /* While the dice rolls, roll the 3D dice on the TV, or flick through flat faces if there's no 3D. */
  afterRender() {
    // Draw the snakes and ladders to the board's real shape (squares are wider than tall).
    const b = document.querySelector('.sl-board');
    if (b && b.clientHeight) {
      const k = (b.clientWidth / SNAKES_COLS) / (b.clientHeight / SNAKES_ROWS);
      // A square's shorter side in pixels: the pieces are sized from it (Safari 15 has no container units).
      const sq = b.querySelector('.sl-sq');
      const px = Math.round(sq ? Math.min(sq.clientWidth, sq.clientHeight) : 0);
      if (Math.abs(k - (this.cellAspect || 0)) > 0.02 || Math.abs(px - (this.cellPx || 0)) > 1) {
        this.cellAspect = k; this.cellPx = px; this.h.update(); return;
      }
    }
    this.playPieceAnim();
    if (this.phase === 'rolling' && Dice3D.ready) { const t0 = Date.now(); Dice3D.roll(this.rollId(), this.dice, 1100, { stay: 1000, over: '.sl-board', until: () => Speech.speakingSince(t0) }); }   // fades as the voice says what was rolled
    else if (!['choose', 'nomove'].includes(this.phase)) Dice3D.hide();   // a piece is moving: clear the dice away
    clearInterval(this.dieTimer);
    const el = document.querySelector('.sl-die.rolling');
    if (!el) return;
    this.dieTimer = setInterval(() => {
      const d = document.querySelector('.sl-die.rolling');
      if (!d) return clearInterval(this.dieTimer);
      d.innerHTML = dieSvg(1 + Math.floor(Math.random() * 6));
    }, 90);
  }

  rollId() { return `${this.gameId}-${this.rollNo}`; }

  /* ------------------------- Phones ------------------------- */
  /* Every phone shows the 3D dice too. roll: the roll to show while it's rolling;
     show: the number to keep showing once it has landed; idle: the dice waiting to
     be rolled (on the phone whose turn it is). None of them: clear it away. */
  dice3dFor(p) {
    if (this.phase === 'rolling') return { roll: this.rollId(), value: this.dice };
    if (['choose', 'nomove'].includes(this.phase)) return { show: this.dice };
    return { idle: this.phase === 'roll' && p?.pid === this.turnPid };
  }

  whereText(pid) {
    const ps = this.P(pid);
    return ps.map((pos, i) => `Piece ${i + 1}: ${pos === SNAKES_END ? 'finished 🏁' : `square ${pos}`}`).join(' · ');
  }

  viewFor(p) { return { ...this.phoneView(p), dice3d: this.dice3dFor(p) }; }

  phoneView(p) {
    const me = p.pid === this.turnPid;
    const who = this.name(this.turnPid);
    const where = this.whereText(p.pid);
    if (this.phase === 'intro') return { kind: 'message', emoji: '🐍', head: 'Snakes & Questions', text: 'Get ready to roll…' };
    if (this.phase === 'over') return this.h.overView(this.winners, p, this.need === 1 ? 'First piece to the finish wins.' : 'Both pieces at the finish wins.');
    if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      const tvReads = Speech.readsQuestions();   // the TV reads the question out (see ask)
      if (me) {
        return { kind: 'message', emoji: c.icon, head: `${c.name} question!`, text: tvReads
          ? 'Listen to the TV read the question, then say your answer out loud. The others will say if you\'re right.'
          : 'Listen: someone will read it out. Say your answer out loud, and they\'ll say if you\'re right.' };
      }
      return {
        kind: 'message', emoji: c.icon, head: tvReads ? `${c.name} question for ${who}:` : `Read this out to ${who}:`, html: true,
        text: `<div class="sl-pq">${esc(this.q.q)}</div><div class="sl-pa">Answer: <b>${esc(this.q.answer)}</b></div>${tvReads
          ? `The TV is reading it out. When ${esc(who)} answers, press whether they got it right.`
          : `Then press whether ${esc(who)} got it right.`}`,
        buttons: [{ label: '✅ Correct', action: 'judge', value: 'right', style: 'good' }, { label: '❌ Wrong', action: 'judge', value: 'wrong', style: 'bad' }],
      };
    }
    if (me && this.phase === 'roll') return { kind: 'roll', title: this.again ? 'Roll again!' : 'Your turn!', prompt: where, action: 'roll' };
    if (me && this.phase === 'rolling') return { kind: 'roll', title: 'Rolling…', rolling: true, action: 'roll' };
    if (me && this.phase === 'choose' && this.auto != null) {
      const m = this.moves[this.auto];
      return { kind: 'message', die: this.dice, head: `You rolled a ${this.dice}!`,
        text: `Moving to square ${m.to}${m.note && m.note !== `Square ${m.to}` ? `\n${m.note}` : ''}` };
    }
    if (me && this.phase === 'choose') {
      return {
        kind: 'choice', die: this.dice, title: `You rolled a ${this.dice}!`, prompt: 'Which piece do you want to move?', layout: 'list', action: 'piece',
        options: this.moves.map(m => ({
          value: m.i, disabled: !m.ok, color: TOKENS[p.token % TOKENS.length].color, sym: String(m.i + 1),
          label: m.ok ? `Piece ${m.i + 1}: ${m.from} → ${m.to}` : `Piece ${m.i + 1}`, note: m.note,
        })),
      };
    }
    if (this.phase === 'bump') {
      if (me) {
        return {
          kind: 'choice', title: '💥 Who goes back to the start?', prompt: `You landed on square ${this.P(p.pid)[this.move.i]}. Choose one:`, layout: 'list', action: 'bump',
          options: this.pending.victims.map((v, k) => {
            const vp = this.h.player(v.pid), t = TOKENS[(vp?.token || 0) % TOKENS.length];
            return { value: k, label: `${this.name(v.pid)}`, sym: t.emoji, color: t.color, note: `their piece ${v.i + 1}` };
          }),
        };
      }
      const mine = this.pending.victims.some(v => v.pid === p.pid);
      return { kind: 'message', emoji: '💥', head: `${who} is choosing…`, text: mine ? 'One of your pieces might be going back to the start!' : 'Who goes back to the start?' };
    }
    const head = me ? '' : this.turnPid ? `${who}'s turn` : 'Waiting…';
    let text = this.msg || '';
    if (!me && this.phase === 'rolling') text = `${who} is rolling…`;
    if (!me && this.phase === 'choose') text = `${who} rolled a ${this.dice}${this.auto != null ? '.' : ' and is choosing a piece.'}`;
    return { kind: 'message', emoji: me ? '🎲' : '🐍', die: ['choose', 'nomove'].includes(this.phase) ? this.dice : null, head: head || (this.phase === 'nomove' ? 'No move' : 'Moving…'), text: `${text}${text ? '\n\n' : ''}You: ${where}` };
  }
}
