/*
 * Christmas Quiz — a Trivial Pursuit-style game without the board.
 * Players take turns choosing a category; EVERYONE answers every question.
 * Get it right to win that category's wedge. No timers.
 */
class TriviaGame {
  constructor(host, target) {
    this.h = host;
    this.target = target;
    this.title = 'Christmas Quiz';
    this.wedges = {};   // pid -> [catId]
    this.points = {};   // pid -> number correct
    this.turn = 0;
    this.phase = 'pick';
    this.q = null;
    this.answers = {};
    this.results = {};
    this.winners = [];
    this.over = false;
    this.chooser = this.findChooser();
    Speech.say(`Christmas Quiz! First to win ${target === 6 ? 'all six' : target} wedges wins. ${this.chooserName()}, choose a category.`);
  }

  destroy() { clearTimeout(this.revealTimer); }

  cat(id) { return TRIVIA_CATEGORIES.find(c => c.id === id); }
  W(pid) { return this.wedges[pid] || (this.wedges[pid] = []); }
  scoreFor(pid) { return this.points[pid] || 0; }
  chooserName() { return this.h.player(this.chooser)?.name || 'Someone'; }

  findChooser() {
    const ps = this.h.activePlayers();
    if (!ps.length) return null;
    return ps[this.turn % ps.length].pid;
  }

  /* Draw a question we haven't used recently (remembered between games). */
  draw(catId) {
    const all = TRIVIA_QUESTIONS[catId];
    let used = store.get('bdg-used-' + catId, []);
    let avail = all.map((_, i) => i).filter(i => !used.includes(i));
    if (!avail.length) { used = []; avail = all.map((_, i) => i); }
    const i = pickRandom(avail);
    used.push(i);
    store.set('bdg-used-' + catId, used);
    const [q, correct, ...wrong] = all[i];
    const opts = shuffle([correct, ...wrong]);
    return { cat: catId, q, opts, correct: opts.indexOf(correct) };
  }

  pick(catId) {
    if (this.phase !== 'pick') return;
    if (catId === 'random' || !this.cat(catId)) catId = pickRandom(TRIVIA_CATEGORIES).id;
    this.q = this.draw(catId);
    this.answers = {};
    this.phase = 'question';
    this.readQuestion();
    this.h.update();
  }

  readQuestion() {
    Speech.question(`${this.cat(this.q.cat).name}. ${this.q.q}`, this.q.opts);
  }

  onAction(p, action, value) {
    if (action === 'pickCat' && this.phase === 'pick' && (p.host || p.pid === this.chooser)) this.pick(value);
    else if (action === 'answer' && this.phase === 'question' && !p.host) {
      const v = +value;
      if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    }
    else if (action === 'reveal' && this.phase === 'question') this.reveal();
    else if (action === 'reread' && this.q) this.readQuestion();
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() {
    if (this.phase === 'pick' && !this.h.player(this.chooser)?.connected) this.chooser = this.findChooser();
    if (this.phase === 'question') this.maybeReveal();
  }

  maybeReveal() {
    const ps = this.h.activePlayers();
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'question') return;
    clearTimeout(this.revealTimer);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    this.results = {};
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      let newWedge = false;
      if (correct) {
        this.points[pid] = (this.points[pid] || 0) + 1;
        if (!this.W(pid).includes(this.q.cat)) { this.W(pid).push(this.q.cat); newWedge = true; }
      }
      this.results[pid] = { correct, newWedge };
    }
    const all = this.h.players.map(p => p.pid);
    const done = all.filter(pid => this.W(pid).length >= this.target);
    // If several finish together, the one with most correct answers wins (ties share it).
    this.winners = done.length ? topScorers(this.points, done) : [];
    if (done.length && !this.winners.length) this.winners = done;
    const right = Object.entries(this.results).filter(([, r]) => r.correct).map(([pid]) => this.h.player(pid)?.name);
    Speech.say(`The answer is ${this.q.opts[this.q.correct]}.` + (right.length ? ` Well done ${listNames(right)}.` : ' Nobody got that one!'));
    this.h.update();
  }

  next() {
    if (this.winners.length) {
      this.phase = 'over';
      this.over = true;
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(`${listNames(names)} ${names.length > 1 ? 'win' : 'wins'} the Christmas Quiz! Congratulations!`);
      this.h.update();
      return;
    }
    this.turn++;
    this.chooser = this.findChooser();
    this.phase = 'pick';
    Speech.say(`${this.chooserName()}, choose a category.`);
    this.h.update();
  }

  /* ------------------------- TV ------------------------- */
  wedgeStyle(pid) {
    const got = this.W(pid);
    const n = TRIVIA_CATEGORIES.length;
    const stops = TRIVIA_CATEGORIES.map((c, i) => {
      const col = got.includes(c.id) ? c.color : 'rgba(255,255,255,.08)';
      return `${col} ${(i * 360) / n}deg ${((i + 1) * 360) / n}deg`;
    });
    return `background: conic-gradient(${stops.join(',')})`;
  }
  chipExtra(p) { return `<span class="wedges" style="${this.wedgeStyle(p.pid)}" title="${this.W(p.pid).length} wedges"></span>`; }
  chipWaiting(p) { return this.phase === 'question' && p.connected && !(p.pid in this.answers); }
  chipStatus(p) {
    if (this.phase === 'question' && p.pid in this.answers) return '✓';
    if (this.phase === 'pick' && p.pid === this.chooser) return '🎲 choosing';
    if (this.phase === 'reveal' && this.results[p.pid]?.newWedge) return '+ wedge!';
    return '';
  }

  renderHost() {
    const goal = this.target === 6 ? 'Win a wedge in all 6 categories' : `First to ${this.target} wedges`;
    if (this.phase === 'pick') {
      return `
        <div class="stage-title">🎲 ${esc(this.chooserName())}, choose a category</div>
        <div class="stage-sub">${goal}. Everyone answers every question.</div>
        <div class="cat-grid">
          ${TRIVIA_CATEGORIES.map(c => `
            <button class="cat-tile" style="background:${c.color}" data-act="pickCat" data-val="${c.id}">
              <span class="ic">${c.icon}</span>${esc(c.name)}
            </button>`).join('')}
        </div>
        <div class="actions"><button class="btn" data-act="pickCat" data-val="random">🎁 Surprise us</button></div>`;
    }
    if (this.phase === 'question' || this.phase === 'reveal') {
      const c = this.cat(this.q.cat);
      const revealing = this.phase === 'reveal';
      const waiting = this.h.activePlayers().filter(p => !(p.pid in this.answers)).map(p => p.name);
      const tiles = this.q.opts.map((o, i) => {
        const st = ANSWER_STYLES[i];
        const who = revealing
          ? this.h.players.filter(p => this.answers[p.pid] === i).map(tokenHtml).join('')
          : '';
        const cls = revealing ? (i === this.q.correct ? 'correct' : 'dim') : '';
        return `<div class="answer ${cls}" style="background:${st.color};color:${st.text}">
          <span class="sym">${st.sym}</span><span>${esc(o)}</span><span class="who">${who}</span></div>`;
      }).join('');
      let footer;
      if (!revealing) {
        footer = `
          <div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}</div>
          <div class="actions">
            <button class="btn" data-act="reread">🔊 Read again</button>
            <button class="btn" data-act="reveal">Show the answer</button>
          </div>`;
      } else {
        const right = this.h.players.filter(p => this.results[p.pid]?.correct);
        const msg = right.length ? `✅ ${esc(listNames(right.map(p => p.name)))} got it!` : '😮 Nobody got that one!';
        const winnerNote = this.winners.length
          ? `<div class="winner" style="font-size:2em">🏆 ${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'have' : 'has'} won!</div>` : '';
        footer = `
          <div class="stage-sub" style="margin-top:1em;color:var(--text)">${msg}</div>
          ${winnerNote}
          <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.winners.length ? 'See the results ▶' : 'Next ▶'}</button></div>`;
      }
      return `
        <span class="cat-banner" style="background:${c.color}">${c.icon} ${esc(c.name)}</span>
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="answers">${tiles}</div>
        ${footer}`;
    }
    // over
    return `
      <div class="confetti">🎉🎄🎉</div>
      <div class="winner">${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!</div>
      <div class="stage-sub">Correct answers</div>
      ${this.h.standingsHtml(this.points, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  viewFor(p) {
    if (this.phase === 'pick') {
      if (p.pid !== this.chooser) {
        return { kind: 'message', emoji: '🎲', head: `${this.chooserName()} is choosing…`, text: 'Get ready to answer!' };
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
            note: this.W(p.pid).includes(c.id) ? '✔ You have this wedge' : 'Wedge needed',
          })),
          { value: 'random', label: 'Surprise me', sym: '🎁', color: '#455a64' },
        ],
      };
    }
    if (this.phase === 'question') {
      const c = this.cat(this.q.cat);
      return {
        kind: 'choice',
        title: `${c.icon} ${c.name}`,
        prompt: this.q.q,
        layout: 'grid',
        action: 'answer',
        selected: this.answers[p.pid] ?? null,
        note: p.pid in this.answers ? 'Answer locked in — you can still change it' : '',
        options: this.q.opts.map((o, i) => ({ value: i, label: o, style: i })),
      };
    }
    if (this.phase === 'reveal') {
      const r = this.results[p.pid];
      const ans = `${ANSWER_STYLES[this.q.correct].sym} ${this.q.opts[this.q.correct]}`;
      const c = this.cat(this.q.cat);
      const view = !r
        ? { kind: 'message', emoji: '⏭️', head: 'You missed that one', text: `The answer was ${ans}` }
        : r.correct
          ? { kind: 'message', mood: 'good', emoji: '✅', head: 'Correct!', text: r.newWedge ? `You won the ${c.icon} ${c.name} wedge! (${this.W(p.pid).length} of ${this.target})` : `You already had the ${c.name} wedge.` }
          : { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `The answer was ${ans}` };
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    return this.h.overView(this.winners, p, `You got ${this.points[p.pid] || 0} right.`);
  }
}
