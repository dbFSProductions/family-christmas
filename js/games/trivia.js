/*
 * Triv Purs — a Trivial Pursuit-style game without the board.
 * Players take turns choosing a category; EVERYONE answers every question.
 *
 * Points are kept per category. Get 6 points in a category to win its slice of cake
 * (it stays won). First to the target number of slices wins.
 *
 * Normal game: a right answer scores 2 in that question's category.
 * Buzz-in game (hard): the question appears with no answers and every phone is a
 * buzzer. The first to buzz has 10 seconds to give the answer's first letter:
 * right +3; wrong or too slow −1 (this can go below 0), they sit out the rest of the
 * question, and it passes to the next buzzer. If nobody gets it, the four answers
 * appear for everyone who didn't buzz wrong: right +1. If everyone buzzed wrong,
 * the answer is just revealed.
 */
class TriviaGame {
  constructor(host, target, hard = false) {
    this.h = host;
    this.target = target;
    this.hard = hard;
    this.title = hard ? 'Triv Purs Questions Only — buzz in' : 'Triv Purs Questions Only';
    this.wedges = {};   // pid -> [catId] slices of cake won, in the order won
    this.catPts = {};   // pid -> { catId: points }
    this.points = {};   // pid -> total points (only used to break a tie)
    this.chooserIdx = -1; // the chooser's place in the joining order, in case they're removed
    this.phase = 'pick';
    this.q = null;
    this.buzz = null;   // BuzzRound while the question is "blind"
    this.answers = {};
    this.results = {};
    this.winners = [];
    this.over = false;
    this.setChooser(this.findChooser(null));
    this.easyQuestions = true;   // a 🌱 player's pick is an easier question for everyone (see draw)
    const N = TriviaGame.NEED;
    Speech.say(hard
      ? `Triv Purs, buzz-in rules! Answers are hidden. Buzz and give the first letter for 3 points. Wrong or too slow loses a point, and you sit out that question. Play it safe, and if nobody gets it you can pick from the four answers for 1 point. ${N} points in a category wins its slice of cake. First to ${target} slices wins. ${this.chooserName()}, choose a category.`
      : `Triv Purs! Each right answer scores 2 points in that category, and ${N} points wins its slice of cake. First to ${target === 6 ? 'all six' : target} slices wins. ${this.chooserName()}, choose a category.`, { finish: true });   // a quick pick waits for the rules, rather than cutting them off
  }

  destroy() { clearTimeout(this.revealTimer); this.buzz?.destroy(); }

  cat(id) { return TRIVIA_CATEGORIES.find(c => c.id === id); }
  W(pid) { return this.wedges[pid] || (this.wedges[pid] = []); }
  P(pid, catId) { return this.catPts[pid]?.[catId] || 0; }
  /* Score n in a category. Returns true if that wins its slice of cake. */
  addPoints(pid, n, catId = this.q.cat) {
    const cp = this.catPts[pid] || (this.catPts[pid] = {});
    cp[catId] = (cp[catId] || 0) + n;
    this.points[pid] = (this.points[pid] || 0) + n;
    if (cp[catId] >= TriviaGame.NEED && !this.W(pid).includes(catId)) { this.W(pid).push(catId); return true; }
    return false;
  }
  /* Who may answer from the four (in buzz-in, not those who buzzed wrong). */
  canPick(pid) { return !this.buzz || this.buzz.canPick(pid); }
  pickers() { return this.h.activePlayers().filter(p => this.canPick(p.pid)); }
  chooserName() { return this.h.player(this.chooser)?.name || 'Someone'; }
  answerText() { return this.q.opts[this.q.correct]; }

  /* The next connected player after pid, in joining order (the first one if pid is null).
     Counting round from the last chooser, rather than counting turns, means someone
     dropping out doesn't make the same person choose twice in a row. */
  findChooser(pid) {
    const ps = this.h.players;
    let i = pid ? ps.findIndex(p => p.pid === pid) : -1;
    // The chooser has been removed: carry on from their place in the order.
    if (i < 0 && pid && pid === this.chooser && this.chooserIdx >= 0) i = this.chooserIdx - 1;
    for (let k = 1; k <= ps.length; k++) {
      const p = ps[(i + k + ps.length) % ps.length];
      if (p.connected) return p.pid;
    }
    return null;
  }
  setChooser(pid) {
    this.chooser = pid;
    this.chooserIdx = this.h.players.findIndex(p => p.pid === pid);
  }

  /* Draw a question we haven't used recently (remembered between games).
     Buzz-in games only use questions whose answer starts with a letter, and not ones
     that make no sense without the four answers ("Which of these…").
     Everyone answers the same question, so the chooser's level decides: when a
     player with 🌱 easier questions picks the category, it comes from their own level:
     the easier bank to start with, then medium once they've got two right in a row (and
     back down after two wrong), never the main one. Otherwise the room's level does (Catchup): two questions in a row that most people
     got wrong and it goes down a level (medium, then easier), two that most got right
     and it goes back up one. */
  draw(catId) {
    const young = !!this.h.player(this.chooser)?.easy;
    let want = young ? Catchup.level(this, this.chooser, true) : Catchup.level(this, 'room');
    const canAsk = row => !this.hard || Blind.canAsk(row[0], row[1]);
    // Buzz in can't ask every medium question (years, "Which of these…"): with only a
    // handful left in a category, it uses the easier ones instead of repeating them.
    if (want === 'medium' && triviaBank(catId, 'medium').all.filter(canAsk).length < TriviaGame.MIN_MEDIUM) want = 'easy';
    const { all, key, easy: fromEasy, level } = triviaBank(catId, want);
    const ok = i => canAsk(all[i]);
    let used = store.get(key, []);
    let avail = all.map((_, i) => i).filter(i => ok(i) && !used.includes(i));
    if (!avail.length) { used = used.filter(i => !ok(i)); avail = all.map((_, i) => i).filter(ok); }
    const i = pickRandom(avail);
    used.push(i);
    store.set(key, used);
    const [q, correct, ...wrong] = all[i];
    const opts = shuffle([correct, ...wrong]);
    return { cat: catId, q, opts, correct: opts.indexOf(correct), easy: fromEasy, level, easier: level !== 'main', young: young ? this.chooser : null };
  }

  pick(catId) {
    if (this.phase !== 'pick') return;
    if (catId === 'random' || !this.cat(catId)) catId = pickRandom(TRIVIA_CATEGORIES).id;
    this.q = this.draw(catId);
    this.answers = {};
    this.results = {};
    this.buzz?.destroy();
    this.buzz = null;
    if (this.hard) {
      this.phase = 'blind';
      this.buzz = new BuzzRound(this, this.answerText(), {
        onRight: pid => { this.results[pid] = { correct: true, blind: true }; this.reveal(); },
        onWrong: (pid, L) => { this.addPoints(pid, TriviaGame.BUZZ_WRONG); this.results[pid] = { correct: false, blind: true, letter: L, delta: TriviaGame.BUZZ_WRONG }; Speech.say(L ? 'No!' : 'Too slow!'); },
        onAllOut: () => this.showOptions(),
        update: () => this.h.update(),
      });
    } else this.phase = 'question';
    this.buzz?.lockUntilRead(`${this.cat(this.q.cat).name}. ${this.q.q}`);  // before it's read
    this.readQuestion();
    this.h.update();
  }

  readQuestion(force = false) {
    const text = `${this.cat(this.q.cat).name}. ${this.q.q}`;
    if (this.phase === 'blind') {
      if (force) Speech.say(text + ' ... Buzz if you know it!', { force: true });
      else if (Speech.readsQuestions()) Speech.question(text + ' ... Buzz if you know it!', null);
      else Speech.say('Buzz if you know it!');   // you read the question yourselves
    }
    else Speech.question(text, this.q.opts, null, force);
  }

  /* Nobody got it from the buzzers: everyone picks from the four answers. */
  showOptions() {
    if (this.phase !== 'blind') return;
    if (!this.pickers().length) return this.reveal(); // everyone buzzed wrong
    this.buzz.stop();
    this.phase = 'question';
    // The answers are on the TV and the phones: ask everyone to pick (rather than read them all out).
    Speech.say('Over to you all: pick an answer on your phone!');
    this.h.update();
  }

  onAction(p, action, value) {
    if (action === 'pickCat' && this.phase === 'pick' && (p.host || p.pid === this.chooser)) this.pick(value);
    else if (this.phase === 'blind' && !p.host && action === 'buzz') this.buzz.buzz(p.pid);
    else if (this.phase === 'blind' && !p.host && action === 'pass') this.buzz.pass(p.pid);
    else if (this.phase === 'blind' && !p.host && action === 'letter') this.buzz.letter(p.pid, value);
    else if (action === 'answer' && this.phase === 'question' && !p.host && this.canPick(p.pid)) {
      const v = +value;
      if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    }
    else if (!p.host && action !== 'next') return; // the rest are TV buttons
    else if (action === 'showOptions' && this.phase === 'blind') this.showOptions();
    else if (action === 'reveal' && (this.phase === 'question' || this.phase === 'blind')) this.reveal();
    else if (action === 'reread' && this.q) this.readQuestion(true);
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() {
    if (this.phase === 'pick' && !this.h.player(this.chooser)?.connected) this.setChooser(this.findChooser(this.chooser));
    if (this.phase === 'blind') this.buzz.playersChanged();
    if (this.phase === 'question') this.maybeReveal();
  }

  maybeReveal() {
    const ps = this.pickers();
    // Cancel any countdown first: someone may have changed their mind or just joined.
    clearTimeout(this.revealTimer);
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'question' && this.phase !== 'blind') return;
    clearTimeout(this.revealTimer);
    this.buzz?.stop();
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    const answer = this.answerText();
    const winner = this.buzz?.winner;
    if (winner) {
      const n = TriviaGame.BUZZ_RIGHT;
      const newWedge = this.addPoints(winner, n);
      const prev = this.results[winner];
      this.results[winner] = { correct: true, blind: true, newWedge, delta: n + (prev?.delta || 0) };
    }
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      const n = correct ? (this.hard ? TriviaGame.OPTION_RIGHT : TriviaGame.RIGHT) : 0;
      const newWedge = n ? this.addPoints(pid, n) : false;
      const prev = this.results[pid];
      this.results[pid] = { ...(prev || {}), correct, newWedge, picked: true, delta: n + (prev?.delta || 0) };
    }
    // How the room did, for Catchup: someone buzzed in right, or most of those who
    // answered (wrong buzzes included) got it right.
    const answered = Object.values(this.results);
    if (answered.length) Catchup.record(this, 'room', !!winner || answered.filter(r => r.correct).length * 2 > answered.length);
    // A 🌱 young player's own level moves with their own answer to the questions they chose.
    const mine = this.q.young && this.results[this.q.young];
    if (mine) Catchup.record(this, this.q.young, !!mine.correct, true);
    const all = this.h.players.map(p => p.pid);
    const done = all.filter(pid => this.W(pid).length >= this.target);
    // If several finish together, the one with most points wins (ties share it).
    this.winners = done.length ? topScorers(this.points, done) : [];
    if (done.length && !this.winners.length) this.winners = done;
    const name = pid => this.h.player(pid)?.name;
    const right = Object.entries(this.results).filter(([, r]) => r.correct && r.picked).map(([pid]) => name(pid));
    const cheesy = Object.entries(this.results).filter(([, r]) => r.newWedge).map(([pid]) => name(pid));
    let s = `The answer is ${answer}.`;
    if (winner) s += ` ${name(winner)} knew it!`;
    if (!winner && right.length > 1 && right.length === this.h.activePlayers().length) s += ' Everybody got that! Well done.';
    else if (right.length) s += ` Well done ${listNames(right)}.`;
    if (!winner && !right.length) s += ' Nobody got that one!';
    if (cheesy.length) s += ` ${listNames(cheesy)} ${cheesy.length > 1 ? 'win' : 'wins'} the ${this.cat(this.q.cat).name} slice of cake!`;
    Speech.say(s, { finish: true });
    this.h.update();
  }

  next() {
    if (this.winners.length) {
      this.phase = 'over';
      this.over = true;
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(`${listNames(names)} ${names.length > 1 ? 'win' : 'wins'} the Triv Purs! Congratulations!`);
      this.h.update();
      return;
    }
    this.setChooser(this.findChooser(this.chooser));
    this.phase = 'pick';
    Speech.say(`${this.chooserName()}, choose a category.`);
    this.h.update();
  }

  /* ------------------------- Slices of cake ------------------------- */
  /* A pie with each category's icon in its own slice: bright if won, faded if still needed. */
  cheeseSvg(pid, size = '2.9em') {
    const got = this.W(pid);
    const n = TRIVIA_CATEGORIES.length;
    const pt = (deg, r) => [50 + r * Math.sin(deg * Math.PI / 180), 50 - r * Math.cos(deg * Math.PI / 180)];
    const slices = TRIVIA_CATEGORIES.map((c, i) => {
      const a0 = (i * 360) / n, a1 = ((i + 1) * 360) / n, mid = (a0 + a1) / 2;
      const [x0, y0] = pt(a0, 48), [x1, y1] = pt(a1, 48), [ix, iy] = pt(mid, 30);
      const has = got.includes(c.id);
      // Not won yet: the slice fills from the middle as the points build up.
      const part = has ? 0 : Math.max(0, Math.min(1, this.P(pid, c.id) / TriviaGame.NEED)) * 44;
      const [px0, py0] = pt(a0, part), [px1, py1] = pt(a1, part);
      const partial = part ? `<path d="M50 50 L${px0.toFixed(1)} ${py0.toFixed(1)} A${part.toFixed(1)} ${part.toFixed(1)} 0 0 1 ${px1.toFixed(1)} ${py1.toFixed(1)} Z" fill="${c.color}" opacity=".75"/>` : '';
      return `<path d="M50 50 L${x0.toFixed(1)} ${y0.toFixed(1)} A48 48 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z"
          fill="${has ? c.color : 'rgba(255,255,255,.07)'}" stroke="rgba(255,255,255,.55)" stroke-width="1.5"/>${partial}
        <text x="${ix.toFixed(1)}" y="${iy.toFixed(1)}" font-size="19" text-anchor="middle" dominant-baseline="central"
          opacity="${has ? 1 : 0.35}">${c.icon}</text>`;
    }).join('');
    return `<svg class="cheese" viewBox="0 0 100 100" style="width:${size};height:${size}" role="img"
      aria-label="${got.length} of ${this.target} slices of cake"><circle class="cheese-rim" cx="50" cy="50" r="48"/>${slices}
      <circle class="cheese-hub" cx="50" cy="50" r="5"/></svg>`;
  }

  /* ------------------------- TV ------------------------- */
  chipExtra(p) {
    return `${this.cheeseSvg(p.pid, '3.4em')}<span class="cheese-count">🍰 ${this.W(p.pid).length}/${this.target}</span>`;
  }
  /* The score board replaces the player chips while it's on screen. */
  hideFooter() { return this.phase === 'pick' || this.phase === 'reveal'; }
  chipWaiting(p) { return this.phase === 'question' && p.connected && this.canPick(p.pid) && !(p.pid in this.answers); }
  chipStatus(p) {
    if (this.phase === 'blind') return this.buzz.chipStatus(p);
    if (this.phase === 'question' && p.pid in this.answers) return '✓';
    if (this.phase === 'question' && !this.canPick(p.pid)) return '−1 · sitting out';
    if (this.phase === 'pick' && p.pid === this.chooser) return '🎲 choosing';
    const r = this.results[p.pid];
    if (this.phase === 'reveal' && r?.newWedge) return '🍰 slice of cake!';
    if (this.phase === 'reveal' && r?.delta) return r.delta > 0 ? `+${r.delta}` : `−${-r.delta}`;
    return '';
  }

  answerTilesHtml(revealing) {
    return this.q.opts.map((o, i) => {
      const st = ANSWER_STYLES[i];
      const who = revealing ? this.h.players.filter(p => this.answers[p.pid] === i).map(tokenHtml).join('') : '';
      const cls = revealing ? (i === this.q.correct ? 'correct' : 'dim') : '';
      return `<div class="answer ${cls}" style="background:${st.color};color:${st.text}">
        <span class="sym">${st.sym}</span><span>${esc(o)}</span><span class="who">${who}</span></div>`;
    }).join('');
  }

  rulesHtml() {
    const N = TriviaGame.NEED;
    const how = this.hard
      ? `<b>Buzz</b> + right letter <b class="plus">+3</b> · wrong or too slow <b class="minus">−1</b> and sit out · nobody got it? The rest pick from four <b class="plus">+1</b>`
      : `Right answer <b class="plus">+2</b>`;
    return `<div class="qrules">${how} · <b>${N} points</b> in a category wins its 🍰 · first to <b>${this.target} 🍰</b> wins</div>`;
  }

  /* The score board: a row per player, a column per category.
     On the choosing screen the column headings are the category buttons. */
  boardHtml({ pickable = false, hl = null } = {}) {
    const N = TriviaGame.NEED;
    const head = TRIVIA_CATEGORIES.map(c => pickable
      ? `<button class="qb-cat" style="background:${c.color}" data-act="pickCat" data-val="${c.id}"><span class="ic">${c.icon}</span>${esc(c.name)}</button>`
      : `<div class="qb-cat ${hl === c.id ? 'hl' : ''} ${hl && hl !== c.id ? 'dim' : ''}" style="background:${c.color}"><span class="ic">${c.icon}</span>${esc(c.name)}</div>`).join('');
    const rows = this.h.players.map(p => {
      const cells = TRIVIA_CATEGORIES.map(c => {
        const won = this.W(p.pid).includes(c.id), pts = this.P(p.pid, c.id);
        const r = hl === c.id ? this.results[p.pid] : null;
        const delta = r?.delta ? `<span class="qb-delta ${r.delta < 0 ? 'neg' : ''}">${r.delta > 0 ? '+' : '−'}${Math.abs(r.delta)}</span>` : '';
        const cls = `${hl === c.id ? 'hl' : ''} ${r?.newWedge ? 'new' : ''}`;
        if (won) return `<div class="qb-cell won ${cls}" style="--c:${c.color}">🍰${delta}</div>`;
        const w = Math.max(0, Math.min(100, (100 * pts) / N));
        return `<div class="qb-cell ${cls}"><div class="qb-fill" style="width:${w}%;background:${c.color}"></div><span class="qb-n">${pts < 0 ? '−' + -pts : pts}<small>/${N}</small></span>${delta}</div>`;
      }).join('');
      const n = this.W(p.pid).length;
      return `<div class="qb-name ${p.connected ? '' : 'off'} ${this.winners.includes(p.pid) ? 'win' : ''}">${tokenHtml(p)}<span class="nm">${esc(p.name)}</span><span class="qb-count">🍰 ${n}/${this.target}</span></div>${cells}`;
    }).join('');
    return `<div class="qboard"><div></div>${head}${rows}</div>`;
  }

  /* Make the board as big as the TV allows: the largest size that still fits
     on screen without scrolling. */
  afterRender() { this.h.fitBoard(document.querySelector('.qboard'), '.qb-cat, .qb-name .nm, .qb-cell'); }

  renderHost() {
    if (this.phase === 'pick') {
      return `
        <div class="stage-title">🎲 ${esc(this.chooserName())}, choose a category</div>
        ${this.rulesHtml()}
        ${this.boardHtml({ pickable: true })}
        <div class="actions"><button class="btn" data-act="pickCat" data-val="random">🎁 Surprise us</button></div>`;
    }
    const c = this.cat(this.q.cat);
    const banner = `<span class="cat-banner" style="background:${c.color}">${c.icon} ${esc(c.name)}${this.q.easier ? ' · 🌱 easier' : ''}</span>`;
    if (this.phase === 'blind') {
      return `
        ${banner}
        <div class="question-text">${esc(this.q.q)}</div>
        ${this.buzz.tvHtml()}
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Read again</button>
          <button class="btn" data-act="showOptions">Show the answers</button>
        </div>`;
    }
    if (this.phase === 'question') {
      const waiting = this.pickers().filter(p => !(p.pid in this.answers)).map(p => p.name);
      const out = this.h.activePlayers().filter(p => !this.canPick(p.pid)).map(p => p.name);
      return `
        ${banner}
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="answers">${this.answerTilesHtml(false)}</div>
        <div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}${out.length ? `<br>💥 ${esc(listNames(out))} buzzed wrong, so ${out.length > 1 ? 'they sit' : 'sits'} this one out.` : ''}</div>
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Read again</button>
          <button class="btn" data-act="reveal">Show the answer</button>
        </div>`;
    }
    if (this.phase === 'reveal') {
      const ans = `${ANSWER_STYLES[this.q.correct].sym} ${this.answerText()}`;
      const who = this.h.players.filter(p => this.answers[p.pid] === this.q.correct).map(tokenHtml).join('');
      const blind = this.buzz ? this.buzz.revealHtml('+3') : '';
      const winnerNote = this.winners.length
        ? `<div class="winner" style="font-size:1.8em;margin:.2em 0">🏆 ${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'have' : 'has'} won!</div>` : '';
      return `
        <div class="reveal-top">${banner}<div class="reveal-q">${esc(this.q.q)}</div></div>
        <div class="reveal-ans" style="background:${ANSWER_STYLES[this.q.correct].color};color:${ANSWER_STYLES[this.q.correct].text}">${esc(ans)}<span class="who">${who}</span></div>
        ${blind}
        ${winnerNote}
        ${this.boardHtml({ hl: this.q.cat })}
        <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.winners.length ? 'See the results ▶' : 'Next ▶'}</button></div>`;
    }
    // over
    const order = [...this.h.players].sort((a, b) => this.W(b.pid).length - this.W(a.pid).length || (this.points[b.pid] || 0) - (this.points[a.pid] || 0));
    return `
      <div class="confetti">🎉🎄🎉</div>
      <div class="winner">${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!</div>
      <div class="result-list">${order.map(p => `
        <div class="result-row ${this.winners.includes(p.pid) ? 'win' : ''}">
          ${tokenHtml(p)}<span class="name">${esc(p.name)} ${this.winners.includes(p.pid) ? '🏆' : ''}</span>
          ${this.cheeseSvg(p.pid, '2.2em')}<span class="pts">🍰 ${this.W(p.pid).length}</span>
          <span class="muted" style="min-width:5.5em;text-align:right">${this.points[p.pid] || 0} points</span>
        </div>`).join('')}</div>
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  /* My points in every category, for the phone's score strip. */
  progress(pid, hl = null) {
    return {
      need: TriviaGame.NEED, have: this.W(pid).length, target: this.target,
      cats: TRIVIA_CATEGORIES.map(c => ({
        icon: c.icon, color: c.color, pts: this.P(pid, c.id), won: this.W(pid).includes(c.id),
        hl: hl === c.id, delta: hl === c.id ? (this.results[pid]?.delta || 0) : 0,
      })),
    };
  }

  catLine(pid, c) {
    return this.W(pid).includes(c.id) ? `You have the ${c.icon} slice of cake` : `You have ${this.P(pid, c.id)} of ${TriviaGame.NEED} ${c.icon} points`;
  }

  viewFor(p) {
    const N = TriviaGame.NEED;
    if (this.phase === 'pick') {
      if (p.pid !== this.chooser) {
        return { kind: 'message', emoji: '🎲', head: `${this.chooserName()} is choosing…`, text: `${N} points in a category wins its slice of cake.`, progress: this.progress(p.pid) };
      }
      return {
        kind: 'choice',
        title: 'Your turn!',
        prompt: 'Choose a category',
        layout: 'list',
        action: 'pickCat',
        options: [
          ...TRIVIA_CATEGORIES.map(c => ({
            value: c.id, label: c.name, sym: c.icon, color: c.color, textColor: '#111',
            note: this.W(p.pid).includes(c.id) ? '🍰 Slice won' : `${this.P(p.pid, c.id)} of ${N} points`,
          })),
          { value: 'random', label: 'Surprise me', sym: '🎁', color: '#455a64' },
        ],
      };
    }
    const c = this.q && this.cat(this.q.cat);
    if (this.phase === 'blind') {
      return this.buzz.phoneView(p, {
        title: `${c.icon} ${c.name}`,
        prompt: this.q.q,
        prize: `+3 if right`,
      });
    }
    if (this.phase === 'question') {
      if (!this.canPick(p.pid)) return { ...this.buzz.sitOutView(p.pid), progress: this.progress(p.pid) };
      return {
        kind: 'choice',
        title: `${c.icon} ${c.name}`,
        prompt: this.q.q,
        layout: 'grid',
        action: 'answer',
        selected: this.answers[p.pid] ?? null,
        note: p.pid in this.answers ? 'Answer locked in — you can still change it' : `Right: +${this.hard ? TriviaGame.OPTION_RIGHT : TriviaGame.RIGHT}. ${this.catLine(p.pid, c)}.`,
        options: this.q.opts.map((o, i) => ({ value: i, label: o, style: i })),
      };
    }
    if (this.phase === 'reveal') {
      const r = this.results[p.pid];
      const ans = `${ANSWER_STYLES[this.q.correct].sym} ${this.answerText()}`;
      const winner = this.buzz?.winner;
      const d = r?.delta || 0;
      const pts = d ? `${d > 0 ? '+' : '−'}${Math.abs(d)} ${c.icon} point${Math.abs(d) === 1 ? '' : 's'}. ` : '';
      const status = r?.newWedge ? `🍰 You won the ${c.name} slice of cake!` : `${this.catLine(p.pid, c)}.`;
      let view;
      if (winner === p.pid) view = { kind: 'message', mood: 'good', emoji: r.newWedge ? '🍰' : '🧠', head: 'You knew it!', text: `${pts}${status}` };
      else if (r?.picked && r.correct) view = { kind: 'message', mood: 'good', emoji: r.newWedge ? '🍰' : '✅', head: 'Correct!', text: `${pts}${status}` };
      else if (r) view = { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `${pts}The answer was ${ans}` };
      else if (winner) view = { kind: 'message', emoji: '🔔', head: `${this.h.player(winner)?.name || 'Someone'} got it`, text: `The answer was ${ans}` };
      else view = { kind: 'message', emoji: '⏭️', head: 'You missed that one', text: `The answer was ${ans}` };
      view.progress = this.progress(p.pid, this.q.cat);
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    const v = this.h.overView(this.winners, p, `You won ${this.W(p.pid).length} slice${this.W(p.pid).length === 1 ? '' : 's'} of cake (${this.points[p.pid] || 0} points).`);
    v.progress = this.progress(p.pid);
    return v;
  }
}

/* The scoring, in one place. */
TriviaGame.NEED = 6;          // points in a category to win its slice of cake
TriviaGame.RIGHT = 2;         // normal quiz: a right answer
TriviaGame.BUZZ_RIGHT = 3;    // buzz-in: right first letter
TriviaGame.BUZZ_WRONG = -1;   // buzz-in: wrong letter or too slow
TriviaGame.OPTION_RIGHT = 1;  // buzz-in: right from the four answers
TriviaGame.MIN_MEDIUM = 8;    // buzz-in: fewer medium questions it can ask in a category, and catch-up uses the easier ones
