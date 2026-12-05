/*
 * Christmas Quiz — a Trivial Pursuit-style game without the board.
 * Players take turns choosing a category; EVERYONE answers every question.
 *
 * Normal game: get it right to win that category's wedge ("cheese").
 * Buzz-in game (hard): the question first appears with no answers. Buzz in and
 * tap the answer's first letter to win the cheese; get it wrong and you lose one.
 * Everyone else then picks from four answers, for a point but no cheese.
 * No timers.
 */
class TriviaGame {
  constructor(host, target, hard = false) {
    this.h = host;
    this.target = target;
    this.hard = hard;
    this.title = hard ? 'Christmas Quiz — buzz in' : 'Christmas Quiz';
    this.wedges = {};   // pid -> [catId]
    this.points = {};   // pid -> points (tie-breaks)
    this.turn = 0;
    this.phase = 'pick';
    this.q = null;
    this.answers = {};
    this.calls = {};
    this.benchNext = new Set(); // wrong buzz with no cheese to lose: can't buzz on the next question
    this.results = {};
    this.winners = [];
    this.over = false;
    this.chooser = this.findChooser();
    Speech.say(hard
      ? `Christmas Quiz, buzz-in rules! Answers are hidden. Buzz in and give the first letter to win a cheese, but get it wrong and you lose one. First to ${target} cheeses wins. ${this.chooserName()}, choose a category.`
      : `Christmas Quiz! First to win ${target === 6 ? 'all six' : target} cheeses wins. ${this.chooserName()}, choose a category.`);
  }

  destroy() { clearTimeout(this.revealTimer); }

  cat(id) { return TRIVIA_CATEGORIES.find(c => c.id === id); }
  W(pid) { return this.wedges[pid] || (this.wedges[pid] = []); }
  scoreFor(pid) { return this.points[pid] || 0; }
  chooserName() { return this.h.player(this.chooser)?.name || 'Someone'; }
  answerText() { return this.q.opts[this.q.correct]; }

  findChooser() {
    const ps = this.h.activePlayers();
    if (!ps.length) return null;
    return ps[this.turn % ps.length].pid;
  }

  /* Draw a question we haven't used recently (remembered between games).
     Buzz-in games only use questions whose answer starts with a letter. */
  draw(catId) {
    const all = TRIVIA_QUESTIONS[catId];
    const ok = i => !this.hard || Blind.canBuzz(all[i][1]);
    let used = store.get('bdg-used-' + catId, []);
    let avail = all.map((_, i) => i).filter(i => ok(i) && !used.includes(i));
    if (!avail.length) { used = used.filter(i => !ok(i)); avail = all.map((_, i) => i).filter(ok); }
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
    this.calls = Blind.fresh();
    for (const pid of this.benchNext) this.calls[pid] = { pass: true, benched: true };
    this.benchNext = new Set();
    this.phase = this.hard ? 'blind' : 'question';
    this.readQuestion();
    this.h.update();
  }

  readQuestion() {
    const text = `${this.cat(this.q.cat).name}. ${this.q.q}`;
    if (this.phase === 'blind') Speech.question(text + ' ... Buzz in if you know it.', null);
    else Speech.question(text, this.q.opts);
  }

  /* Players who answer from the four options (everyone, unless it's a buzz-in game). */
  optionPlayers() { return this.h.activePlayers().filter(p => Blind.passed(this.calls, p.pid)); }

  onAction(p, action, value) {
    if (action === 'pickCat' && this.phase === 'pick' && (p.host || p.pid === this.chooser)) this.pick(value);
    else if ((action === 'buzz' || action === 'letter') && this.phase === 'blind' && !p.host) {
      if (Blind.act(this.calls, p.pid, action, value)) { this.h.update(); this.maybeEndBlind(); }
    }
    else if (action === 'answer' && this.phase === 'question' && !p.host && Blind.passed(this.calls, p.pid)) {
      const v = +value;
      if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    }
    else if (action === 'showOptions' && this.phase === 'blind') this.endBlind();
    else if (action === 'reveal' && (this.phase === 'question' || this.phase === 'blind')) this.reveal();
    else if (action === 'reread' && this.q) this.readQuestion();
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() {
    if (this.phase === 'pick' && !this.h.player(this.chooser)?.connected) this.chooser = this.findChooser();
    if (this.phase === 'blind') this.maybeEndBlind();
    if (this.phase === 'question') this.maybeReveal();
  }

  maybeEndBlind() {
    if (!Blind.allIn(this.calls, this.h.activePlayers())) return;
    clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => this.endBlind(), 1000);
  }

  /* The buzzers are done: show the four answers to everyone who passed. */
  endBlind() {
    if (this.phase !== 'blind') return;
    clearTimeout(this.revealTimer);
    Blind.closeOut(this.calls);
    if (!this.optionPlayers().length) { this.phase = 'question'; this.reveal(); return; }
    this.phase = 'question';
    if (Speech.mode === 'all') Speech.question('Here are the answers.', this.q.opts);
    else Speech.say('Here are the answers.');
    this.h.update();
  }

  maybeReveal() {
    const ps = this.optionPlayers();
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    } else if (!ps.length && this.hard) {
      clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => this.reveal(), 1200);
    }
  }

  /* Forfeit for a wrong buzz: lose this category's cheese if you have it, else your latest one.
     With no cheese to lose: a point, and no buzzing on the next question. */
  forfeit(pid) {
    const w = this.W(pid);
    if (!w.length) {
      this.points[pid] = (this.points[pid] || 0) - 1;
      this.benchNext.add(pid);
      return { lost: null };
    }
    const i = w.includes(this.q.cat) ? w.indexOf(this.q.cat) : w.length - 1;
    const [lost] = w.splice(i, 1);
    return { lost };
  }

  reveal() {
    if (this.phase !== 'question' && this.phase !== 'blind') return;
    clearTimeout(this.revealTimer);
    Blind.closeOut(this.calls);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    this.results = {};
    const answer = this.answerText();
    // Buzzers first.
    for (const [pid, c] of Object.entries(this.calls)) {
      if (!c.letter) continue;
      if (Blind.rightLetter(this.calls, pid, answer)) {
        let newWedge = false;
        if (!this.W(pid).includes(this.q.cat)) { this.W(pid).push(this.q.cat); newWedge = true; }
        this.points[pid] = (this.points[pid] || 0) + (newWedge ? 2 : 3); // already had it: an extra point instead
        this.results[pid] = { correct: true, blind: true, newWedge };
      } else {
        this.results[pid] = { correct: false, blind: true, ...this.forfeit(pid) };
      }
    }
    // Then everyone who answered from the options.
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      let newWedge = false;
      if (correct) {
        this.points[pid] = (this.points[pid] || 0) + 1;
        if (!this.hard && !this.W(pid).includes(this.q.cat)) { this.W(pid).push(this.q.cat); newWedge = true; }
      }
      this.results[pid] = { correct, newWedge };
    }
    const all = this.h.players.map(p => p.pid);
    const done = all.filter(pid => this.W(pid).length >= this.target);
    // If several finish together, the one with most points wins (ties share it).
    this.winners = done.length ? topScorers(this.points, done) : [];
    if (done.length && !this.winners.length) this.winners = done;
    const name = pid => this.h.player(pid)?.name;
    const blindRight = Object.entries(this.results).filter(([, r]) => r.blind && r.correct).map(([pid]) => name(pid));
    const blindWrong = Object.entries(this.results).filter(([, r]) => r.blind && !r.correct).map(([pid]) => name(pid));
    const right = Object.entries(this.results).filter(([, r]) => r.correct && !r.blind).map(([pid]) => name(pid));
    let s = `The answer is ${answer}.`;
    if (blindRight.length) s += ` ${listNames(blindRight)} knew it! Cheese!`;
    if (blindWrong.length) s += ` Oh dear, ${listNames(blindWrong)}.`;
    if (right.length) s += ` Well done ${listNames(right)}.`;
    if (!blindRight.length && !right.length) s += ' Nobody got that one!';
    Speech.say(s);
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

  /* ------------------------- Cheeses ------------------------- */
  /* A pie with each category's icon in its own slice: bright if won, faded if still needed. */
  cheeseSvg(pid, size = '2.9em') {
    const got = this.W(pid);
    const n = TRIVIA_CATEGORIES.length;
    const pt = (deg, r) => [50 + r * Math.sin(deg * Math.PI / 180), 50 - r * Math.cos(deg * Math.PI / 180)];
    const slices = TRIVIA_CATEGORIES.map((c, i) => {
      const a0 = (i * 360) / n, a1 = ((i + 1) * 360) / n, mid = (a0 + a1) / 2;
      const [x0, y0] = pt(a0, 48), [x1, y1] = pt(a1, 48), [ix, iy] = pt(mid, 30);
      const has = got.includes(c.id);
      return `<path d="M50 50 L${x0.toFixed(1)} ${y0.toFixed(1)} A48 48 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z"
          fill="${has ? c.color : 'rgba(255,255,255,.07)'}" stroke="rgba(255,255,255,.55)" stroke-width="1.5"/>
        <text x="${ix.toFixed(1)}" y="${iy.toFixed(1)}" font-size="19" text-anchor="middle" dominant-baseline="central"
          opacity="${has ? 1 : 0.35}">${c.icon}</text>`;
    }).join('');
    return `<svg class="cheese" viewBox="0 0 100 100" style="width:${size};height:${size}" role="img"
      aria-label="${got.length} of ${this.target} cheeses">${slices}</svg>`;
  }

  /* ------------------------- TV ------------------------- */
  chipExtra(p) {
    return `${this.cheeseSvg(p.pid)}<span class="cheese-count">${this.W(p.pid).length}/${this.target}</span>`;
  }
  chipWaiting(p) {
    if (!p.connected) return false;
    if (this.phase === 'blind') return !(this.calls[p.pid]?.pass || this.calls[p.pid]?.letter);
    return this.phase === 'question' && Blind.passed(this.calls, p.pid) && !(p.pid in this.answers);
  }
  chipStatus(p) {
    if (this.phase === 'blind') return Blind.chipStatus(this.calls, p);
    if (this.phase === 'question') {
      if (this.calls[p.pid]?.letter) return '🔔✓';
      if (p.pid in this.answers) return '✓';
    }
    if (this.phase === 'pick' && p.pid === this.chooser) return '🎲 choosing';
    const r = this.results[p.pid];
    if (this.phase === 'reveal' && r) {
      if (r.blind && !r.correct) return r.lost ? `− ${this.cat(r.lost).icon}` : '−1';
      if (r.newWedge) return '+ cheese!';
    }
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

  renderHost() {
    const goal = this.hard
      ? `First to ${this.target} cheeses. Cheeses are only won by buzzing in.`
      : this.target === 6 ? 'Win a cheese in all 6 categories' : `First to ${this.target} cheeses`;
    if (this.phase === 'pick') {
      return `
        <div class="stage-title">🎲 ${esc(this.chooserName())}, choose a category</div>
        <div class="stage-sub">${goal} Everyone answers every question.</div>
        <div class="cat-grid">
          ${TRIVIA_CATEGORIES.map(c => {
            const have = this.h.players.filter(p => this.W(p.pid).includes(c.id));
            return `
            <button class="cat-tile" style="background:${c.color}" data-act="pickCat" data-val="${c.id}">
              <span class="ic">${c.icon}</span>${esc(c.name)}
              <span class="have">${have.length ? `Won by ${have.map(tokenHtml).join('')}` : 'Nobody has this yet'}</span>
            </button>`;
          }).join('')}
        </div>
        <div class="actions"><button class="btn" data-act="pickCat" data-val="random">🎁 Surprise us</button></div>`;
    }
    const c = this.cat(this.q.cat);
    const banner = `<span class="cat-banner" style="background:${c.color}">${c.icon} ${esc(c.name)}</span>`;
    if (this.phase === 'blind') {
      return `
        ${banner}
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="blind-hint">🔔 Know it? Buzz in on your phone and give the <b>first letter</b> of the answer.<br>
          <span class="muted">Right wins the cheese. Wrong loses one. Or play safe and see the four answers.</span></div>
        <div class="stage-sub" style="margin-top:1em">${Blind.waitingText(this.calls, this.h.activePlayers())}</div>
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Read again</button>
          <button class="btn" data-act="showOptions">Show the answers</button>
        </div>`;
    }
    if (this.phase === 'question' || this.phase === 'reveal') {
      const revealing = this.phase === 'reveal';
      let footer;
      if (!revealing) {
        const waiting = this.optionPlayers().filter(p => !(p.pid in this.answers)).map(p => p.name);
        const buzzed = this.h.players.filter(p => this.calls[p.pid]?.letter).map(p => p.name);
        footer = `
          ${buzzed.length ? `<div class="stage-sub" style="margin:.6em 0 0">🔔 ${esc(listNames(buzzed))} locked in a letter</div>` : ''}
          <div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}</div>
          <div class="actions">
            <button class="btn" data-act="reread">🔊 Read again</button>
            <button class="btn" data-act="reveal">Show the answer</button>
          </div>`;
      } else {
        const right = this.h.players.filter(p => this.results[p.pid]?.correct && !this.results[p.pid]?.blind);
        const anyBlindRight = this.h.players.some(p => this.results[p.pid]?.blind && this.results[p.pid]?.correct);
        const msg = right.length
          ? `✅ ${esc(listNames(right.map(p => p.name)))} got it${this.hard ? ' (+1 point)' : ''}!`
          : anyBlindRight ? '' : '😮 Nobody got that one!';
        const blind = Blind.revealHtml(this.calls, this.h.players, this.answerText(), (p, ok) => {
          const r = this.results[p.pid];
          if (ok) return r?.newWedge ? `wins the ${c.icon} cheese` : '+3 points (already had it)';
          return r?.lost ? `loses the ${this.cat(r.lost).icon} cheese` : 'loses a point and sits out the next buzz';
        });
        const winnerNote = this.winners.length
          ? `<div class="winner" style="font-size:2em">🏆 ${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'have' : 'has'} won!</div>` : '';
        footer = `
          ${blind}
          ${msg ? `<div class="stage-sub" style="margin-top:.6em;color:var(--text)">${msg}</div>` : ''}
          ${winnerNote}
          <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.winners.length ? 'See the results ▶' : 'Next ▶'}</button></div>`;
      }
      return `
        ${banner}
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="answers">${this.answerTilesHtml(revealing)}</div>
        ${footer}`;
    }
    // over
    return `
      <div class="confetti">🎉🎄🎉</div>
      <div class="winner">${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!</div>
      <div class="stage-sub">Points</div>
      ${this.h.standingsHtml(this.points, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  myCheeses(pid) {
    const got = this.W(pid);
    const need = TRIVIA_CATEGORIES.filter(c => !got.includes(c.id));
    return `Your cheeses: ${got.length ? got.map(id => this.cat(id).icon).join(' ') : 'none yet'} (${got.length} of ${this.target})`
      + (need.length ? ` · Still to win: ${need.map(c => c.icon).join(' ')}` : '');
  }

  viewFor(p) {
    if (this.phase === 'pick') {
      if (p.pid !== this.chooser) {
        return { kind: 'message', emoji: '🎲', head: `${this.chooserName()} is choosing…`, text: this.myCheeses(p.pid) };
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
            note: this.W(p.pid).includes(c.id) ? '✔ You have this cheese' : 'Cheese needed',
          })),
          { value: 'random', label: 'Surprise me', sym: '🎁', color: '#455a64' },
        ],
      };
    }
    const c = this.q && this.cat(this.q.cat);
    if (this.phase === 'blind') {
      const has = this.W(p.pid).length;
      return Blind.phoneView(this.calls, p, {
        title: `${c.icon} ${c.name}`,
        prompt: this.q.q,
        prize: this.W(p.pid).includes(c.id) ? '+3 points' : `the ${c.name} cheese`,
        forfeit: has ? 'lose a cheese' : "lose a point and sit out the next buzz",
      });
    }
    if (this.phase === 'question') {
      if (!Blind.passed(this.calls, p.pid)) {
        return { kind: 'message', emoji: '🔒', head: `Locked in: ${this.calls[p.pid].letter}`, text: 'Everyone else is choosing from the answers…' };
      }
      return {
        kind: 'choice',
        title: `${c.icon} ${c.name}`,
        prompt: this.q.q,
        layout: 'grid',
        action: 'answer',
        selected: this.answers[p.pid] ?? null,
        note: p.pid in this.answers ? 'Answer locked in — you can still change it' : (this.hard ? 'A right answer here scores a point (no cheese)' : ''),
        options: this.q.opts.map((o, i) => ({ value: i, label: o, style: i })),
      };
    }
    if (this.phase === 'reveal') {
      const r = this.results[p.pid];
      const ans = `${ANSWER_STYLES[this.q.correct].sym} ${this.answerText()}`;
      let view;
      if (!r) view = { kind: 'message', emoji: '⏭️', head: 'You missed that one', text: `The answer was ${ans}` };
      else if (r.blind && r.correct) view = { kind: 'message', mood: 'good', emoji: '🧠', head: 'You knew it!', text: r.newWedge ? `You won the ${c.icon} ${c.name} cheese! (${this.W(p.pid).length} of ${this.target})` : `You already had that cheese, so +3 points. It was ${this.answerText()}.` };
      else if (r.blind) view = { kind: 'message', mood: 'bad', emoji: '💥', head: 'Wrong letter!', text: `It was ${this.answerText()}. ` + (r.lost ? `You lose your ${this.cat(r.lost).icon} ${this.cat(r.lost).name} cheese.` : "You lose a point, and you can't buzz in on the next question.") };
      else if (r.correct) view = { kind: 'message', mood: 'good', emoji: '✅', head: 'Correct!', text: this.hard ? '+1 point. Buzz in next time to win a cheese!' : r.newWedge ? `You won the ${c.icon} ${c.name} cheese! (${this.W(p.pid).length} of ${this.target})` : `You already had the ${c.name} cheese.` };
      else view = { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `The answer was ${ans}` };
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    return this.h.overView(this.winners, p, `You scored ${this.points[p.pid] || 0} points.`);
  }
}
