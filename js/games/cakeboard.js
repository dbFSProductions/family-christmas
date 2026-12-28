/*
 * Triv Purs — the board game, on the village board.
 *
 * A round road of 42 squares runs round a snowy village. Every 7th square is a cake
 * slice, one for each category, with that category's house beside it. From each cake
 * slice a winding lane of 5 squares leads in to the market square in the middle.
 * Everyone starts in the market square.
 *
 * On your turn you roll the dice on your phone. The TV zooms in on every square that
 * roll can reach (going either way, but never turning back on yourself), marked A, B,
 * C…, and you choose a letter on your phone.
 *  - A category square: a question in that category.
 *  - A cake slice: a question in its category; get it right and you win the slice
 *    (its cherry appears on your piece).
 *  - Roll again: just that.
 *  - The market square, before you have enough slices: a question in any category
 *    you choose.
 * Answers are said out loud: the other phones show the question and its answer, and
 * the first of them to press Correct or Wrong decides. A right answer earns another
 * roll; a wrong one ends your turn.
 * With enough slices (3 in the quick game, all 6 in the full game), get to the market
 * square: everyone else votes for the category of your final question. Get it right
 * and you win. Any number of pieces can share a square.
 *
 * The TV draws the board in 3D (js/board3d.js), or flat when it can't (BoardFlat below).
 */
const CAKE = { N: 42, SEG: 7, LANE: 5, R: 13, HUB: 2.7 };

/* The board: every square's place (x, z in the 3D scene's units; the market square
   is at 0, 0), which way it faces, what it is, and its neighbours. Squares are named
   r0…r41 round the road (r0 at the top, then clockwise), l<k>-<s> along lane k
   (s = 0 next to the road … 4 next to the middle), and hub. */
const CAKE_BOARD = (() => {
  const { N, SEG, LANE, R, HUB } = CAKE;
  const sq = {};
  const ringA = i => i / N * Math.PI * 2 - Math.PI / 2;
  for (let i = 0; i < N; i++) {
    const a = ringA(i), k = Math.floor(i / SEG), j = i % SEG;
    let s;
    if (j === 0) s = { kind: 'cake', cat: k };
    else if (j === 3) s = { kind: 'again' };
    else {
      // Each stretch of road has one square of each of the other five categories.
      const others = [0, 1, 2, 3, 4, 5].filter(c => c !== k);
      s = { kind: 'q', cat: others[([1, 2, 4, 5, 6].indexOf(j) + k) % 5] };
    }
    sq['r' + i] = { ...s, x: Math.cos(a) * R, z: Math.sin(a) * R, yaw: -a, near: ['r' + ((i + 1) % N), 'r' + ((i + N - 1) % N)] };
  }
  sq.hub = { kind: 'hub', x: 0, z: 0, yaw: 0, near: [] };
  const lanes = [];
  for (let k = 0; k < 6; k++) {
    const p0 = sq['r' + k * SEG], dx = -p0.x, dz = -p0.z, len = Math.hypot(dx, dz), px = -dz / len, pz = dx / len;
    // Leave the road heading straight in, then bend one way and back again.
    const P = [[p0.x, p0.z], [p0.x + dx * 0.38 + px * len * 0.16, p0.z + dz * 0.38 + pz * len * 0.16],
      [p0.x + dx * 0.7 - px * len * 0.3, p0.z + dz * 0.7 - pz * len * 0.3], [0, 0]];
    const at = t => [0, 1].map(c => (1 - t) ** 3 * P[0][c] + 3 * (1 - t) ** 2 * t * P[1][c] + 3 * (1 - t) * t * t * P[2][c] + t ** 3 * P[3][c]);
    const S = 400, pts = [], acc = [0];
    for (let n = 0; n <= S; n++) {
      pts.push(at(n / S));
      if (n) acc.push(acc[n - 1] + Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]));
    }
    const L = acc[S], start = 2.0, end = L - HUB - 0.9;
    for (let s = 0; s < LANE; s++) {
      const want = start + (end - start) * s / (LANE - 1);
      const n = acc.findIndex(v => v >= want);
      const a = pts[Math.max(0, n - 3)], b = pts[Math.min(S, n + 3)];
      sq[`l${k}-${s}`] = { kind: 'q', cat: (k + s + 1) % 6, lane: k, x: pts[n][0], z: pts[n][1], yaw: -Math.atan2(b[1] - a[1], b[0] - a[0]),
        near: [s ? `l${k}-${s - 1}` : 'r' + k * SEG, s < LANE - 1 ? `l${k}-${s + 1}` : 'hub'] };
    }
    sq['r' + k * SEG].near.push(`l${k}-0`);
    sq.hub.near.push(`l${k}-${LANE - 1}`);
    lanes.push({ P, pts: pts.filter((_, n) => n % 8 === 0).concat([pts[S]]) });
  }
  return { sq, lanes, ringA };
})();

/* Every square exactly n steps from `from`, never turning back on yourself, with the
   way there. Two ways to the same square count once. */
function cakeReach(from, n) {
  const out = new Map(), sq = CAKE_BOARD.sq;
  (function walk(node, prev, path) {
    if (path.length === n) { if (!out.has(node)) out.set(node, path); return; }
    for (const nx of sq[node].near) if (nx !== prev && nx !== from && !path.includes(nx)) walk(nx, node, [...path, nx]);
  })(from, null, []);
  return [...out].map(([node, path]) => ({ node, path }));
}

const CAKE_LETTERS = 'ABCDEFGH';

class CakeGame {
  constructor(host, need = 6) {
    this.need = need;    // cake slices needed before the final question: 3 (quick) or 6 (full)
    this.h = host;
    this.title = need === 6 ? 'Trivial Pursuit Board Game' : 'Trivial Pursuit Board Game — quick';
    this.easyQuestions = true;   // players with 🌱 easier questions get the easier bank (see draw)
    this.pos = {};       // pid -> square id
    this.won = {};       // pid -> category indexes won
    this.phase = 'intro';
    this.dice = null;
    this.opts = [];
    this.msg = '';
    this.winners = [];
    this.over = false;
    this.turnPid = null;
    this.rollNo = 0;
    this.gameId = makeId(6);
    Dice3D.load();
    Dice3D.onState = () => { if (this.h.game === this) this.h.update(); };
    Board3D.load();
    Board3D.onState = () => { if (this.h.game === this) this.h.update(); };
    Speech.say(`Trivial Pursuit, the board game! Roll the dice on your phone and choose where to go. Answer right to roll again. Win a slice of cake on each cake square. ${need === 6
      ? 'With all six slices, head for the market square in the middle for the final question.'
      : 'With three slices, head for the market square in the middle for the final question.'}`, { finish: true });
    // The first turn waits for the introduction to finish: a cloud voice can take a few
    // seconds to start, so a fixed wait let players roll while it was still talking.
    this.timer = Speech.afterSpeech(() => { if (this.h.game === this) this.startTurn(this.h.activePlayers()[0]?.pid); },
      { min: Speech.mode === 'off' ? 600 : 6000, max: 45000 });
  }

  destroy() {
    clearTimeout(this.timer); clearInterval(this.timer); clearInterval(this.dieTimer);
    Dice3D.stop(); Dice3D.onState = null;
    Board3D.detach(); Board3D.onState = null;
  }

  name(pid) { return this.h.player(pid)?.name || 'Someone'; }
  at(pid) { return this.pos[pid] || (this.pos[pid] = 'hub'); }
  W(pid) { return this.won[pid] || (this.won[pid] = []); }
  cat(i) { return TRIVIA_CATEGORIES[i]; }
  sq(id) { return CAKE_BOARD.sq[id]; }
  ready(pid) { return this.W(pid).length >= this.need; }
  later(ms, fn) { clearTimeout(this.timer); clearInterval(this.timer); this.timer = setTimeout(() => { if (this.h.game === this) fn(); }, ms); }
  scoreFor() { return null; }

  /* What a square is, in words, and where it is. */
  what(id, pid = this.turnPid) {
    const s = this.sq(id);
    if (s.kind === 'hub') return pid && this.ready(pid) ? '⭐ The market square: the final question!' : '⭐ The market square: any category';
    if (s.kind === 'again') return '🎲 Roll again';
    const c = this.cat(s.cat);
    if (s.kind === 'cake') return `🍰 ${c.name} cake slice${pid && this.W(pid).includes(s.cat) ? ' (got it)' : ''}`;
    return `${c.icon} ${c.name} question`;
  }
  where(id) {
    const s = this.sq(id);
    return id === 'hub' ? 'In the middle' : s.lane != null ? `On the ${this.cat(s.lane).name} lane` : 'On the Ring Road';
  }
  /* A square's colour (for the phone's buttons). */
  colour(id) {
    const s = this.sq(id);
    return s.kind === 'hub' ? '#ffd166' : s.kind === 'again' ? '#f4f1e8' : s.kind === 'cake' ? '#fffaf0' : this.cat(s.cat).color;
  }

  /* ------------------------- Turns ------------------------- */
  startTurn(pid, again = false) {
    if (!pid || !this.h.player(pid)?.connected) { pid = this.nextPid(pid); again = false; }
    this.q = null; this.votes = null; this.opts = []; this.dice = null;
    if (!pid) { this.phase = 'roll'; this.turnPid = null; this.h.update(); return; }
    this.turnPid = pid;
    this.turnIdx = this.h.players.findIndex(p => p.pid === pid);
    this.again = again;
    this.phase = 'roll';
    Speech.say(again ? `${this.name(pid)}, roll again!` : `${this.name(pid)}, roll the dice.`);
    this.h.update();
  }

  nextPid(pid) {
    const ps = this.h.players;
    let i = ps.findIndex(p => p.pid === pid);
    if (i < 0 && pid && pid === this.turnPid && this.turnIdx >= 0) i = this.turnIdx - 1;
    for (let k = 1; k <= ps.length; k++) {
      const p = ps[(i + k + ps.length) % ps.length];
      if (p.connected) return p.pid;
    }
    return null;
  }

  nextTurn() { this.msg = ''; this.startTurn(this.nextPid(this.turnPid)); }

  roll() {
    if (this.phase !== 'roll' || !this.turnPid) return;
    this.dice = this.nextDice?.shift() || 1 + Math.floor(Math.random() * 6);   // tests line up rolls in nextDice
    this.phase = 'rolling';
    this.msg = '';
    this.rollNo++;
    Sfx.play('dice', 1100);
    this.h.update();
    this.later(1100, () => this.afterRoll());
  }

  afterRoll() {
    const pid = this.turnPid, who = this.name(pid);
    this.opts = cakeReach(this.at(pid), this.dice).map((o, i) => ({ ...o, letter: CAKE_LETTERS[i] }));
    this.phase = 'choose';
    this.auto = this.opts.length === 1;
    if (this.auto) {
      Speech.say(`${who} rolled a ${this.dice}.`);
      this.h.update();
      this.later(1800, () => this.choose(0));
      return;
    }
    const L = this.opts.map(o => o.letter);
    Speech.say(`${who} rolled a ${this.dice}. Choose ${L.slice(0, -1).join(', ')} or ${L[L.length - 1]}.`);
    this.h.update();
  }

  choose(i) {
    if (this.phase !== 'choose') return;
    const o = this.opts[+i];
    if (!o) return;
    this.phase = 'moving';
    this.auto = false;
    this.move = o;
    this.moveFrom = this.at(this.turnPid);
    const steps = o.path.slice();
    let n = 0;
    const tick = () => {
      if (!steps.length) return this.land();
      this.pos[this.turnPid] = steps.shift();
      Sfx.play('step', n++);
      this.h.update();
      this.later(330, tick);
    };
    tick();
  }

  land() {
    const pid = this.turnPid, id = this.at(pid), s = this.sq(id), who = this.name(pid);
    if (s.kind === 'again') {
      this.msg = `🎲 ${who} rolls again!`;
      this.phase = 'pause';
      this.h.update();
      this.later(1400, () => this.startTurn(pid, true));
      return;
    }
    if (s.kind === 'q') return this.ask(s.cat, 'q');
    if (s.kind === 'cake') return this.ask(s.cat, 'cake');
    // The market square.
    if (this.ready(pid)) return this.startVote();
    this.phase = 'pickcat';
    Speech.say(`${who} is in the market square. ${who}, choose any category on your phone.`);
    this.h.update();
  }

  pickCat(c) {
    if (this.phase !== 'pickcat' || !this.cat(+c)) return;
    this.ask(+c, 'free');
  }

  /* The final question: everyone else votes for its category on their phone. */
  voters() { return this.h.activePlayers().filter(p => p.pid !== this.turnPid); }
  startVote() {
    this.votes = {};
    this.phase = 'vote';
    const who = this.name(this.turnPid);
    if (!this.voters().length) {   // nobody else to vote: the TV picks
      this.msg = '';
      return this.ask(Math.floor(Math.random() * 6), 'final');
    }
    Speech.say(`${who} has ${this.need === 6 ? 'all six' : 'three'} slices and is in the market square! Everyone else, vote on your phone for ${who}'s final category.`);
    this.h.update();
  }
  vote(pid, c) {
    if (this.phase !== 'vote' || !this.cat(+c) || pid === this.turnPid) return;
    this.votes[pid] = +c;
    this.checkVotes();
  }
  checkVotes() {
    if (this.phase !== 'vote') return;
    const vs = this.voters();
    if (vs.length && !vs.every(p => this.votes[p.pid] != null)) { this.h.update(); return; }
    const tally = [0, 0, 0, 0, 0, 0];
    for (const p of vs) if (this.votes[p.pid] != null) tally[this.votes[p.pid]]++;
    const top = Math.max(...tally);
    const pick = pickRandom(tally.map((n, i) => (n === top ? i : -1)).filter(i => i >= 0));
    this.decideFinal(pick);
  }
  decideFinal(c) {
    if (this.phase !== 'vote' || !this.cat(c)) return;
    const who = this.name(this.turnPid);
    this.msg = `The others chose ${this.cat(c).icon} ${this.cat(c).name} for ${who}'s final question.`;
    this.ask(c, 'final', `The others chose ${this.cat(c).name}!`);
  }

  /* ------------------------- Questions ------------------------- */
  /* The questions follow the player answering: see Catchup, and FourAnswers for the ones
     that show four answers on the phones. */
  draw(i, want = 'medium') { return { ...FourAnswers.draw(this.cat(i).id, want), cat: i }; }

  ask(c, kind, intro = '') {
    // Not the final question (the others chose its category to make it a challenge):
    // only 🌱 young players get an easier one for the win (at the level they've reached).
    const young = !!this.h.player(this.turnPid)?.easy;
    const level = young ? Catchup.level(this, this.turnPid, true) : kind === 'final' ? 'medium' : Catchup.level(this, this.turnPid);
    this.q = { ...this.draw(c, level), kind };
    this.phase = 'question';
    this.judging = null;
    const k = this.cat(c), who = this.name(this.turnPid);
    const lead = kind === 'final' ? `${intro} Final question for ${who}, for the win!`
      : kind === 'cake' ? `${who}, for the ${k.name} slice of cake!` : `${k.name} question for ${who}!`;
    Speech.say(Speech.readsQuestions() ? `${lead.trim()} ${FourAnswers.spoken(this.q)}` : lead.trim());   // or one of you reads it out
    this.h.update();
  }

  judges() { return this.h.activePlayers().filter(p => p.pid !== this.turnPid); }

  /* A press of ✅ or ❌ is held for a moment, so it can be undone (see Judging). */
  judge(right, by) { Judging.press(this, right, by); }
  judgeNow(right, by) {
    if (this.phase !== 'question') return;
    const pid = this.turnPid, who = this.name(pid), q = this.q;
    Catchup.record(this, pid, right, !!this.h.player(pid)?.easy);
    q.result = right; q.by = by;
    Sfx.play(right ? 'right' : 'wrong');
    const said = by ? ` (said ${this.name(by)})` : '';
    if (!right) {
      this.msg = `❌ Not quite${said}: it was “${q.answer}”.`;
      Speech.say(`Wrong! It was ${q.answer}.`, { finish: true });
      this.phase = 'pause';
      this.h.update();
      this.later(3200, () => this.nextTurn());
      return;
    }
    if (q.kind === 'final') return this.finish(pid);
    let line = `Correct! ${who} rolls again.`;
    this.msg = `✅ Right${said}: “${q.answer}”. ${who} rolls again.`;
    if (q.kind === 'cake' && !this.W(pid).includes(q.cat)) {
      this.W(pid).push(q.cat);
      const have = this.W(pid).length, c = this.cat(q.cat), done = have >= this.need;
      this.msg = `🍰 ${who} wins the ${c.name} slice! (${have} of ${this.need})${done ? ' Now for the market square!' : ''} Roll again.`;
      line = `Correct! ${who} wins the ${c.name} slice of cake.${done ? ' Now head for the market square for the final question!' : ''} Roll again.`;
    }
    Speech.say(line, { finish: true });
    this.phase = 'pause';
    this.h.update();
    this.later(3000, () => this.startTurn(pid, true));
  }

  finish(pid) {
    if (!this.h.player(pid)) return this.nextTurn();
    this.phase = 'over';
    this.over = true;
    this.winners = [pid];
    this.h.finishGame(this.winners);
    Speech.say(`Correct! ${this.name(pid)} wins Trivial Pursuit!`);
    this.h.update();
  }

  /* ------------------------- Actions ------------------------- */
  onAction(p, action, value) {
    const mine = p.host || p.pid === this.turnPid;
    if (action === 'roll' && mine) this.roll();
    else if (action === 'go' && mine) this.choose(value);
    else if (action === 'pickcat' && mine) this.pickCat(value);
    else if (action === 'vote' && !p.host) this.vote(p.pid, value);
    else if (action === 'vote' && p.host) this.decideFinal(+value);
    else if (action === 'judge' && this.phase === 'question' && (p.host || p.pid !== this.turnPid)) this.judge(value === 'right', p.host ? null : p.pid);
    else if (action === 'undoJudge' && (p.host || p.pid !== this.turnPid)) Judging.undo(this);
    else if (action === 'skip' && p.host && ['roll', 'choose', 'pickcat'].includes(this.phase)) this.nextTurn();
    else if (action === 'reread' && p.host && this.phase === 'question') Speech.say(FourAnswers.spoken(this.q), { force: true });
  }

  onPlayersChanged() {
    const i = this.h.players.findIndex(p => p.pid === this.turnPid);
    if (i >= 0) this.turnIdx = i;
    if (this.turnPid && i < 0 && !['intro', 'over', 'pause'].includes(this.phase)) {
      clearTimeout(this.timer);
      this.nextTurn();
    } else if (this.phase === 'roll' && !this.turnPid) this.startTurn(this.h.activePlayers()[0]?.pid);
    else if (this.phase === 'vote') this.checkVotes();
    else this.h.update();
  }

  /* ------------------------- TV ------------------------- */
  hideFooter() { return true; }

  /* What the board should show: the pieces, the squares the roll can reach, and where the camera looks. */
  boardState() {
    const pieces = this.h.players.map(p => {
      const token = ((p.token || 0) % TOKENS.length + TOKENS.length) % TOKENS.length;
      return {
        pid: p.pid, node: this.at(p.pid), won: this.W(p.pid).slice(), turn: p.pid === this.turnPid && this.phase !== 'over',
        token, color: TOKENS[token].color, emoji: TOKENS[token].emoji, off: !p.connected,
      };
    });
    const turnColor = pieces.find(p => p.turn)?.color || '#ffd166';
    const markers = this.phase === 'choose' ? this.opts.map(o => ({ node: o.node, letter: o.letter, path: o.path })) : [];
    let focus = { kind: 'overview' };
    if (this.phase === 'choose') {
      focus = { kind: 'frame', key: `c${this.rollNo}`, nodes: [this.at(this.turnPid), ...this.opts.map(o => o.node)] };
    } else if (this.phase === 'moving' && this.move) {
      focus = { kind: 'frame', key: `m${this.rollNo}`, nodes: [this.moveFrom, ...this.move.path] };
    } else if (['question', 'pickcat', 'vote'].includes(this.phase) && this.turnPid) {
      focus = { kind: 'close', key: `q${this.rollNo}`, nodes: [this.at(this.turnPid)] };
    }
    return { pieces, markers, turnColor, focus };
  }

  headerHtml() {
    if (this.phase === 'intro' || this.phase === 'over') return '';
    const turn = this.turnPid && this.h.player(this.turnPid);
    if (!turn) return '<div class="sl-status">Waiting for players…</div>';
    const die = this.dice && !['roll', 'rolling'].includes(this.phase) ? `<span class="sl-mini">${dieSvg(this.dice)}</span>` : '';
    let text = '', btns = '';
    const catBtns = act => TRIVIA_CATEGORIES.map((c, i) => `<button class="btn small tight" data-act="${act}" data-val="${i}" title="${esc(c.name)}">${c.icon}</button>`).join('');
    if (this.phase === 'roll') {
      text = this.again ? 'roll again!' : 'shake or tap 🎲 on your phone';
      btns = '<button class="btn small" data-act="roll" title="Roll for them">🎲</button><button class="btn small" data-act="skip">Skip</button>';
    } else if (this.phase === 'rolling') text = 'rolling…';
    else if (this.phase === 'choose' && this.auto) text = `going to ${esc(this.what(this.opts[0].node))}…`;
    else if (this.phase === 'choose') {
      text = 'pick a letter';
      btns = this.opts.map((o, i) => `<button class="btn small tight" data-act="go" data-val="${i}">${o.letter}</button>`).join('') + '<button class="btn small" data-act="skip">Skip</button>';
    } else if (this.phase === 'pickcat') {
      text = 'choosing a category';
      btns = catBtns('pickcat');
    } else if (this.phase === 'vote') {
      const vs = this.voters(), n = vs.filter(p => this.votes[p.pid] != null).length;
      text = `${n} of ${vs.length} voted`;   // short: the buttons share the header, and the callout explains
      btns = catBtns('vote');
    } else if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      text = `${c.icon} ${this.q.kind === 'final' ? 'final question' : esc(c.name)}${Catchup.tag(this.q)}: answer out loud!`;
      btns = '<button class="btn small" data-act="reread" title="Read it again">🔊</button><button class="btn small" data-act="judge" data-val="right">✅</button><button class="btn small" data-act="judge" data-val="wrong">❌</button>';
      if (this.judging) { text = `${esc(Judging.said(this))}…`; btns = Judging.tvButton; }
    } else text = esc(this.msg);
    return `<div class="sl-status">${tokenHtml(turn)}<b>${esc(turn.name)}</b>${die}<span class="tx">${text}</span>${btns}</div>`;
  }

  /* The cherries a player has won, as small dots in the category colours. */
  cherriesHtml(pid) {
    const w = this.W(pid);
    return `<span class="cb-cherries">${TRIVIA_CATEGORIES.map((c, i) => `<i class="${w.includes(i) ? 'on' : ''}" style="--c:${c.color}" title="${esc(c.name)}"></i>`).join('')}</span>`;
  }

  /* Everyone's slices, in a panel down the side of the board, plus a compact subject colour key. */
  standingsHtml() {
    const shortName = { geo: 'Geography', tv: 'TV & Film', hist: 'History', music: 'Music', sci: 'Science', sport: 'Sport' };
    const legend = `<div class="cb-legend">${TRIVIA_CATEGORIES.map(c =>
      `<span title="${esc(c.name)}"><b style="--c:${c.color}"></b>${c.icon} ${esc(shortName[c.id] || c.name)}</span>`).join('')}</div>`;
    return `<div class="cb-side ${this.h.players.length > 4 ? 'many' : ''}">${this.h.players.map(p => `
      <div class="cb-row ${p.pid === this.turnPid ? 'turn' : ''} ${p.connected ? '' : 'off'}">
        ${tokenHtml(p)}<span class="nm">${esc(p.name)}</span>${this.cherriesHtml(p.pid)}</div>`).join('')}
      <div class="cb-need">${this.need === 6 ? 'Win all 6 slices' : 'Win 3 slices'}, then the final question in the middle</div>
      ${legend}</div>`;
  }

  /* A big line over the board for what's happening now (the question itself stays on the phones). */
  calloutHtml() {
    const who = esc(this.name(this.turnPid));
    if (this.phase === 'intro') return `<div class="cb-big">🍰 Trivial Pursuit<small>the board game · get ready to roll…</small></div>`;
    if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      const head = this.q.kind === 'final' ? `⭐ Final question for ${who}!` : this.q.kind === 'cake' ? `🍰 ${who}, for the ${esc(c.name)} slice!` : `${c.icon} ${esc(c.name)} question for ${who}`;
      return `<div class="cb-callout" style="--c:${c.color}">${head}<small>Answer out loud: the others have the answer on their phones</small></div>`;
    }
    if (this.phase === 'pickcat') return `<div class="cb-callout">⭐ ${who} is choosing a category…</div>`;
    if (this.phase === 'vote') return `<div class="cb-callout">⭐ ${who} is going for the win!<small>Everyone else: vote on your phone for the final question's category</small></div>`;
    if (this.phase === 'pause' && this.msg) return `<div class="cb-callout ${/^❌/.test(this.msg) ? 'bad' : 'good'}">${esc(this.msg)}</div>`;
    return '';
  }

  renderHost() {
    if (this.phase === 'over') {
      const p = this.h.player(this.winners[0]);
      return `<div class="confetti">🍰🎉⭐</div>
        <div class="winner">${esc(this.name(this.winners[0]))} wins!</div>
        <div class="stage-sub">${p ? this.cherriesHtml(p.pid) : ''}<br>Answered the final question in the market square.</div>
        ${this.h.overActionsHtml()}`;
    }
    const flat = !Board3D.ready;
    return `<div class="cb">
      ${this.standingsHtml()}
      <div class="cb-stage" id="cbStage">${flat ? BoardFlat.svg(this.boardState()) : ''}</div>
      ${this.phase === 'rolling' && !Dice3D.ready ? `<div class="sl-pop"><div class="sl-die rolling">${dieSvg(this.dice)}</div></div>` : ''}
      <div class="cb-over">${this.calloutHtml()}</div>
    </div>`;
  }

  afterRender() {
    const stage = document.getElementById('cbStage');
    if (stage && Board3D.ready) {
      Board3D.attach(stage);
      Board3D.sync(this.boardState());
    }
    // It lands over the middle of the board and stays up until the voice starts saying
    // what was rolled (at most a second), then fades by itself. Moving on hides it at once.
    if (this.phase === 'rolling' && Dice3D.ready) { const t0 = Date.now(); Dice3D.roll(this.rollId(), this.dice, 1100, { stay: 1000, over: '#cbStage', until: () => Speech.speakingSince(t0) }); }
    else if (this.phase !== 'choose') Dice3D.hide();
    clearInterval(this.dieTimer);
    if (!document.querySelector('.sl-die.rolling')) return;
    this.dieTimer = setInterval(() => {
      const d = document.querySelector('.sl-die.rolling');
      if (!d) return clearInterval(this.dieTimer);
      d.innerHTML = dieSvg(1 + Math.floor(Math.random() * 6));
    }, 90);
  }

  rollId() { return `${this.gameId}-${this.rollNo}`; }

  /* ------------------------- Phones ------------------------- */
  dice3dFor(p) {
    if (this.phase === 'rolling') return { roll: this.rollId(), value: this.dice };
    if (this.phase === 'choose') return { show: this.dice };
    return { idle: this.phase === 'roll' && p?.pid === this.turnPid };
  }

  slicesFor(pid) {
    return { have: this.W(pid).slice(), need: this.need, cats: TRIVIA_CATEGORIES.map(c => ({ icon: c.icon, color: c.color, name: c.name })) };
  }

  viewFor(p) { return { ...this.phoneView(p), dice3d: this.dice3dFor(p), slices: this.phase === 'over' ? null : this.slicesFor(p.pid) }; }

  catOptions() {
    return TRIVIA_CATEGORIES.map((c, i) => ({ value: i, label: c.name, sym: c.icon, color: c.color, textColor: '#1a1a1a' }));
  }

  phoneView(p) {
    const me = p.pid === this.turnPid, who = this.name(this.turnPid);
    if (this.phase === 'intro') return { kind: 'message', emoji: '🍰', head: 'Trivial Pursuit: the board game', text: 'Get ready to roll…' };
    if (this.phase === 'over') return this.h.overView(this.winners, p, 'Answered the final question in the market square.');
    if (this.phase === 'question') {
      const c = this.cat(this.q.cat), tvReads = Speech.readsQuestions();
      const what = this.q.kind === 'final' ? 'final question' : this.q.kind === 'cake' ? `question for the ${c.name} slice` : `${c.name} question`;
      if (this.judging) return Judging.phoneView(this, p, this.q.kind === 'final' ? '⭐' : c.icon);
      if (me) {
        // The question is on every phone, even while someone reads it out (beta test).
        return { kind: 'message', emoji: this.q.kind === 'final' ? '⭐' : c.icon, head: `Your ${what}${Catchup.mark(this.q)}!`, html: true,
          text: `<div class="sl-pq">${esc(this.q.q)}</div>${FourAnswers.html(this.q)}${tvReads
            ? "Listen to the TV read the question, then say your answer out loud. The others will say if you're right."
            : "Listen: someone will read it out. Say your answer out loud, and they'll say if you're right."}` };
      }
      return {
        kind: 'message', emoji: c.icon, head: tvReads ? `${who}'s ${what}:` : `Read ${this.q.opts ? 'it all' : 'this'} out to ${who}:`, html: true,
        text: `<div class="sl-pq">${esc(this.q.q)}</div>${FourAnswers.answerHtml(this.q)}${this.q.opts ? '' : tvReads   // no room for this as well as four answers
          ? `The TV is reading it out. When ${esc(who)} answers, press whether they got it right.`
          : `Then press whether ${esc(who)} got it right.`}`,
        buttons: [{ label: '✅ Correct', action: 'judge', value: 'right', style: 'good' }, { label: '❌ Wrong', action: 'judge', value: 'wrong', style: 'bad' }],
      };
    }
    if (this.phase === 'pickcat') {
      if (me) return { kind: 'choice', title: '⭐ The market square!', prompt: 'Choose any category for your question:', layout: 'list', action: 'pickcat', options: this.catOptions() };
      return { kind: 'message', emoji: '⭐', head: `${who} is choosing a category…`, text: '' };
    }
    if (this.phase === 'vote') {
      if (me) return { kind: 'message', emoji: '⭐', head: 'Your final question!', text: 'Everyone else is voting for its category. Get ready…' };
      const mine = this.votes[p.pid];
      return { kind: 'choice', title: `⭐ ${who}'s final question`, prompt: `Vote for the category ${who} has to answer to win:`, layout: 'list', action: 'vote',
        selected: mine ?? null, note: mine != null ? 'Thanks! Waiting for the others to vote…' : '', options: this.catOptions() };
    }
    if (me && this.phase === 'roll') return { kind: 'roll', title: this.again ? 'Roll again!' : 'Your turn!', prompt: `You: ${this.where(this.at(p.pid)).toLowerCase()}`, action: 'roll' };
    if (me && this.phase === 'rolling') return { kind: 'roll', title: 'Rolling…', rolling: true, action: 'roll' };
    if (me && this.phase === 'choose' && this.auto) {
      return { kind: 'message', die: this.dice, head: `You rolled a ${this.dice}!`, text: `Going to: ${this.what(this.opts[0].node, p.pid)}` };
    }
    if (me && this.phase === 'choose') {
      return {
        kind: 'choice', compact: this.opts.length > 3, die: this.dice, title: `You rolled a ${this.dice}!`, prompt: 'Where to? Same letters as the TV.', layout: 'list', action: 'go',
        options: this.opts.map((o, i) => ({ value: i, sym: o.letter, color: this.colour(o.node), textColor: '#1a1a1a', label: this.what(o.node, p.pid), note: this.where(o.node) })),
      };
    }
    let text = this.msg || '';
    if (!me && this.phase === 'rolling') text = `${who} is rolling…`;
    if (!me && this.phase === 'choose') text = `${who} rolled a ${this.dice}${this.auto ? '.' : ' and is choosing where to go.'}`;
    const head = me ? (this.phase === 'moving' ? 'Moving…' : '') : this.turnPid ? `${who}'s turn` : 'Waiting…';
    return { kind: 'message', emoji: me ? '🎲' : '🍰', die: this.phase === 'choose' ? this.dice : null, head: head || '🍰', text };
  }
}

/*
 * The flat board, for a TV that can't do 3D (and while the 3D is loading): the same
 * village seen from above, drawn as SVG.
 */
const BoardFlat = {
  tile(s, size) {
    const c = s.cat != null ? TRIVIA_CATEGORIES[s.cat] : null;
    const rot = s.yaw ? -s.yaw * 180 / Math.PI : 0;
    const h = size / 2;
    if (s.kind === 'cake') {
      return `<g transform="translate(${s.x} ${s.z}) rotate(${rot})"><rect x="${-h}" y="${-h}" width="${size}" height="${size}" rx=".2" fill="${c.color}" stroke="#ffcf48" stroke-width=".22"/>
        <rect x="${-h + 0.16}" y="${-h + 0.16}" width="${size - 0.32}" height="${size - 0.32}" rx=".14" fill="#fffaf0" stroke="${c.color}" stroke-width=".08"/></g>
        <g transform="translate(${s.x + 0.08} ${s.z + 0.14}) scale(${size / 250})">${this.cakeSvg(c.color)}</g>
        <circle cx="${s.x - 0.45}" cy="${s.z - 0.45}" r=".42" fill="#fffdf7" stroke="${c.color}" stroke-width=".12"/>
        <text x="${s.x - 0.45}" y="${s.z - 0.43}" font-size=".55" text-anchor="middle" dominant-baseline="central">${c.icon}</text>`;
    }
    const fill = s.kind === 'again' ? '#f4f1e8' : c.color, icon = s.kind === 'again' ? '🎲' : c.icon;
    const badge = s.kind === 'again' ? '' : `<circle cx="${s.x}" cy="${s.z}" r="${size * 0.36}" fill="#fffdf7" stroke="rgba(0,0,0,.18)" stroke-width=".05"/>`;
    return `<g transform="translate(${s.x} ${s.z}) rotate(${rot})"><rect x="${-h}" y="${-h}" width="${size}" height="${size}" rx=".2" fill="${fill}" stroke="rgba(0,0,0,.2)" stroke-width=".05"/></g>
      ${badge}<text x="${s.x}" y="${s.z + 0.03}" font-size=".78" text-anchor="middle" dominant-baseline="central">${icon}</text>`;
  },
  cakeSvg(color) {
    return `<path d="M-92,58 L84,58 L84,-26 L-92,26 Z" fill="#f2c77c"/><path d="M-92,40 L84,22 L84,34 L-92,49 Z" fill="${color}"/>
      <path d="M-92,26 L84,-26 L84,-6 L-92,38 Z" fill="${color}"/><path d="M-92,58 L84,58 L84,-26 L-92,26 Z" fill="none" stroke="#6d3d0e" stroke-width="7"/>
      <path d="M52,-52 Q58,-84 80,-92" fill="none" stroke="#2e7d32" stroke-width="7"/>
      <circle cx="50" cy="-40" r="28" fill="${color}" stroke="rgba(0,0,0,.4)" stroke-width="5"/><circle cx="41" cy="-49" r="9" fill="rgba(255,255,255,.85)"/>`;
  },
  svg(st) {
    const { sq, lanes } = CAKE_BOARD, R = CAKE.R;
    let out = `<circle r="${R + 5.6}" fill="#eef4fb" stroke="#b9cde0" stroke-width=".3"/>
      <circle r="${R}" fill="none" stroke="#c7d3df" stroke-width="2.5"/><circle r="${R}" fill="none" stroke="#e1e8f0" stroke-width="2.2"/>`;
    for (const l of lanes) {
      const d = `M${l.P[0].join(',')} C${l.P[1].join(',')} ${l.P[2].join(',')} ${l.P[3].join(',')}`;
      out += `<path d="${d}" fill="none" stroke="#c7d3df" stroke-width="2.5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#e1e8f0" stroke-width="2.2" stroke-linecap="round"/>`;
    }
    // A house for each category, just outside its cake slice.
    TRIVIA_CATEGORIES.forEach((c, k) => {
      const a = CAKE_BOARD.ringA(k * CAKE.SEG), x = Math.cos(a) * (R + 3.2), z = Math.sin(a) * (R + 3.2), rot = a * 180 / Math.PI + 90;
      out += `<g transform="translate(${x} ${z}) rotate(${rot})"><rect x="-1.5" y="-1.1" width="3" height="2.2" rx=".15" fill="${c.color}" stroke="rgba(0,0,0,.25)" stroke-width=".06"/>
        <line x1="-1.5" y1="0" x2="1.5" y2="0" stroke="#fff" stroke-width=".25"/></g>
        <text x="${x}" y="${z}" font-size="1.1" text-anchor="middle" dominant-baseline="central">${c.icon}</text>`;
    });
    for (const s of Object.values(sq)) if (s.kind !== 'hub') out += this.tile(s, s.kind === 'cake' ? 1.95 : 1.5);
    out += `<circle r="${CAKE.HUB}" fill="#ffd166" stroke="#b87d14" stroke-width=".22"/><text y=".1" font-size="2.4" text-anchor="middle" dominant-baseline="central">👑</text>`;
    // Where the roll can go.
    for (const m of st.markers) {
      const s = sq[m.node];
      for (const id of m.path.slice(0, -1)) out += `<circle cx="${sq[id].x}" cy="${sq[id].z}" r=".22" fill="#fff" stroke="${st.turnColor}" stroke-width=".08"/>`;
      out += `<circle cx="${s.x}" cy="${s.z}" r="${m.node === 'hub' ? CAKE.HUB + 0.2 : 1.25}" fill="none" stroke="${st.turnColor}" stroke-width=".28"/>
        <circle cx="${s.x}" cy="${s.z - 1.9}" r=".8" fill="#fff" stroke="${st.turnColor}" stroke-width=".18"/>
        <text class="cb-letter" x="${s.x}" y="${s.z - 1.85}" font-size="1.05" font-weight="900" text-anchor="middle" dominant-baseline="central" fill="#1a1a1a">${m.letter}</text>`;
    }
    // The pieces: a disc in the player's colour, with their cherries round it.
    const byNode = {};
    for (const p of st.pieces) (byNode[p.node] = byNode[p.node] || []).push(p);
    for (const [node, ps] of Object.entries(byNode)) {
      const s = sq[node], spread = node === 'hub' ? 1.9 : ps.length > 1 ? 0.55 : 0, r = node !== 'hub' && ps.length > 2 ? 0.48 : 0.62;
      ps.forEach((p, i) => {
        const a = i / ps.length * Math.PI * 2 - Math.PI / 2, x = s.x + Math.cos(a) * spread, z = s.z + Math.sin(a) * spread;
        out += `<g class="cb-fp ${p.turn ? 'turn' : ''}"><circle cx="${x}" cy="${z}" r="${r}" fill="${p.color}" stroke="${p.turn ? '#fff' : 'rgba(0,0,0,.4)'}" stroke-width="${p.turn ? 0.16 : 0.07}"/>`;
        TRIVIA_CATEGORIES.forEach((c, k) => {
          const b = k / 6 * Math.PI * 2 - Math.PI / 2;
          if (p.won.includes(k)) out += `<circle cx="${x + Math.cos(b) * r}" cy="${z + Math.sin(b) * r}" r="${r / 3}" fill="${c.color}" stroke="#fff" stroke-width=".05"/>`;
        });
        out += `<text x="${x}" y="${z + 0.04}" font-size="${r * 1.16}" text-anchor="middle" dominant-baseline="central">${p.emoji}</text></g>`;
      });
    }
    const v = R + 5.8;
    return `<svg class="cb-flat" viewBox="${-v} ${-v} ${2 * v} ${2 * v}" preserveAspectRatio="xMidYMid meet" aria-label="The village board">${out}</svg>`;
  },
};
