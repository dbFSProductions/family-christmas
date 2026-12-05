/*
 * Music Quiz — a straight round of music questions, 60s to 90s.
 * Decades take turns (60s, 70s, 80s, 90s, 60s…). Everyone answers every question,
 * +1 point for each right answer. No timers.
 * Buzz-in game (hard): answers are hidden at first. Buzz in with the first letter
 * for +3, lose a point if it's wrong, or play safe with the four answers for +1.
 */
class MusicQuizGame {
  constructor(host, length, hard = false) {
    this.h = host;
    this.length = length;
    this.hard = hard;
    this.title = hard ? 'Music Quiz — buzz in' : 'Music Quiz';
    this.calls = {};
    this.answers = {};
    this.results = {};
    this.scores = {};
    this.over = false;
    this.round = 0;
    const start = Math.floor(Math.random() * MUSIC_QUIZ_DECADES.length);
    this.order = Array.from({ length }, (_, i) => MUSIC_QUIZ_DECADES[(start + i) % MUSIC_QUIZ_DECADES.length].id);
    Speech.say(`Music Quiz! ${length} questions from the sixties to the nineties.`
      + (hard ? ' Buzz-in rules: answers are hidden. Buzz in with the first letter for three points, but lose one if you get it wrong.' : ''));
    this.introTimer = setTimeout(() => { if (this.h.game === this) this.ask(); }, Speech.mode === 'off' ? 0 : 3000);
    this.phase = 'intro';
  }

  destroy() { clearTimeout(this.introTimer); clearTimeout(this.timer); }

  scoreFor(pid) { return this.scores[pid] || 0; }
  decade(id) { return MUSIC_QUIZ_DECADES.find(d => d.id === id); }

  draw(dec) {
    const all = MUSIC_QUIZ[dec];
    const key = 'bdg-used-mq-' + dec;
    const ok = i => !this.hard || Blind.canBuzz(all[i][1]);
    let used = store.get(key, []);
    let avail = all.map((_, i) => i).filter(i => ok(i) && !used.includes(i));
    if (!avail.length) { used = used.filter(i => !ok(i)); avail = all.map((_, i) => i).filter(ok); }
    const i = pickRandom(avail);
    used.push(i);
    store.set(key, used);
    const [q, correct, ...wrong] = all[i];
    const opts = shuffle([correct, ...wrong]);
    return { dec, q, opts, correct: opts.indexOf(correct) };
  }

  ask() {
    this.q = this.draw(this.order[this.round]);
    this.answers = {};
    this.results = {};
    this.calls = Blind.fresh();
    this.phase = this.hard ? 'blind' : 'question';
    this.read();
    this.h.update();
  }

  read() {
    const text = `Question ${this.round + 1}. ${this.q.q}`;
    if (this.phase === 'blind') Speech.question(text + ' ... Buzz in if you know it.', null);
    else Speech.question(text, this.q.opts);
  }

  answerText() { return this.q.opts[this.q.correct]; }
  optionPlayers() { return this.h.activePlayers().filter(p => Blind.passed(this.calls, p.pid)); }

  onAction(p, action, value) {
    if ((action === 'buzz' || action === 'letter') && this.phase === 'blind' && !p.host) {
      if (Blind.act(this.calls, p.pid, action, value)) { this.h.update(); this.maybeEndBlind(); }
    } else if (action === 'answer' && this.phase === 'question' && !p.host && Blind.passed(this.calls, p.pid)) {
      const v = +value;
      if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    } else if (action === 'reread' && (this.phase === 'question' || this.phase === 'blind')) this.read();
    else if (action === 'showOptions' && this.phase === 'blind') this.endBlind();
    else if (action === 'reveal' && (this.phase === 'question' || this.phase === 'blind')) this.reveal();
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() {
    if (this.phase === 'blind') this.maybeEndBlind();
    if (this.phase === 'question') this.maybeReveal();
  }

  maybeEndBlind() {
    if (!Blind.allIn(this.calls, this.h.activePlayers())) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.endBlind(), 1000);
  }

  endBlind() {
    if (this.phase !== 'blind') return;
    clearTimeout(this.timer);
    Blind.closeOut(this.calls);
    this.phase = 'question';
    if (!this.optionPlayers().length) { this.reveal(); return; }
    if (Speech.mode === 'all') Speech.question('Here are the answers.', this.q.opts);
    else Speech.say('Here are the answers.');
    this.h.update();
  }

  maybeReveal() {
    const ps = this.optionPlayers();
    if (ps.every(p => p.pid in this.answers) && (ps.length || this.hard)) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'question' && this.phase !== 'blind') return;
    clearTimeout(this.timer);
    Blind.closeOut(this.calls);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    const add = (pid, n) => { this.scores[pid] = (this.scores[pid] || 0) + n; };
    for (const [pid, c] of Object.entries(this.calls)) {
      if (!c.letter) continue;
      const correct = Blind.rightLetter(this.calls, pid, this.answerText());
      add(pid, correct ? 3 : -1);
      this.results[pid] = { correct, blind: true };
    }
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      if (correct) add(pid, 1);
      this.results[pid] = { correct };
    }
    const right = this.h.players.filter(p => this.results[p.pid]?.correct).map(p => p.name);
    Speech.say(`The answer is ${this.answerText()}.` + (right.length ? ` Well done ${listNames(right)}.` : ' Nobody got that one!'));
    this.h.update();
  }

  next() {
    this.round++;
    if (this.round >= this.length) {
      this.phase = 'over';
      this.over = true;
      this.winners = topScorers(this.scores, this.h.players.map(p => p.pid));
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(names.length ? `${listNames(names)} ${names.length > 1 ? 'win' : 'wins'} the Music Quiz!` : 'Game over!');
      this.h.update();
      return;
    }
    this.ask();
  }

  /* ------------------------- TV ------------------------- */
  chipWaiting(p) {
    if (!p.connected) return false;
    if (this.phase === 'blind') return !(this.calls[p.pid]?.pass || this.calls[p.pid]?.letter);
    return this.phase === 'question' && Blind.passed(this.calls, p.pid) && !(p.pid in this.answers);
  }
  chipStatus(p) {
    if (this.phase === 'blind') return Blind.chipStatus(this.calls, p);
    if (this.phase === 'question' && this.calls[p.pid]?.letter) return '🔔✓';
    if (this.phase === 'question' && p.pid in this.answers) return '✓';
    const r = this.results[p.pid];
    if (this.phase === 'reveal' && r) return r.blind ? (r.correct ? '+3' : '−1') : r.correct ? '+1' : '';
    return '';
  }

  renderHost() {
    if (this.phase === 'intro') {
      return `<div class="confetti" style="margin-top:2em">🎤🎸🎹</div>
        <div class="winner">Music Quiz</div>
        <div class="stage-sub">${this.length} questions from the 60s, 70s, 80s and 90s. Answer on your device.</div>`;
    }
    if (this.phase === 'blind') {
      const d = this.decade(this.q.dec);
      return `
        <div class="row" style="justify-content:center">
          <span class="cat-banner" style="background:${d.color}">${d.icon} ${esc(d.name)}</span>
          <span class="muted">Question ${this.round + 1} of ${this.length}</span>
        </div>
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="blind-hint">🔔 Know it? Buzz in on your phone and give the <b>first letter</b> of the answer.<br>
          <span class="muted">Right: +3. Wrong: −1. Or play safe and see the four answers for +1.</span></div>
        <div class="stage-sub" style="margin-top:1em">${Blind.waitingText(this.calls, this.h.activePlayers())}</div>
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Read again</button>
          <button class="btn" data-act="showOptions">Show the answers</button>
        </div>`;
    }
    if (this.phase === 'question' || this.phase === 'reveal') {
      const d = this.decade(this.q.dec);
      const revealing = this.phase === 'reveal';
      const tiles = this.q.opts.map((o, i) => {
        const st = ANSWER_STYLES[i];
        const who = revealing ? this.h.players.filter(p => this.answers[p.pid] === i).map(tokenHtml).join('') : '';
        const cls = revealing ? (i === this.q.correct ? 'correct' : 'dim') : '';
        return `<div class="answer ${cls}" style="background:${st.color};color:${st.text}">
          <span class="sym">${st.sym}</span><span>${esc(o)}</span><span class="who">${who}</span></div>`;
      }).join('');
      let footer;
      if (!revealing) {
        const waiting = this.optionPlayers().filter(p => !(p.pid in this.answers)).map(p => p.name);
        footer = `<div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}</div>
          <div class="actions">
            <button class="btn" data-act="reread">🔊 Read again</button>
            <button class="btn" data-act="reveal">Show the answer</button>
          </div>`;
      } else {
        const right = this.h.players.filter(p => this.results[p.pid]?.correct && !this.results[p.pid]?.blind);
        footer = `${Blind.revealHtml(this.calls, this.h.players, this.answerText(), (p, ok) => ok ? '+3' : '−1')}
          <div class="stage-sub" style="margin-top:1em;color:var(--text)">${right.length ? `✅ ${esc(listNames(right.map(p => p.name)))} got it!` : '😮 Nobody got that one!'}</div>
          <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.round + 1 >= this.length ? 'Final scores ▶' : 'Next ▶'}</button></div>`;
      }
      return `
        <div class="row" style="justify-content:center">
          <span class="cat-banner" style="background:${d.color}">${d.icon} ${esc(d.name)}</span>
          <span class="muted">Question ${this.round + 1} of ${this.length}</span>
        </div>
        <div class="question-text">${esc(this.q.q)}</div>
        <div class="answers">${tiles}</div>
        ${footer}`;
    }
    return `
      <div class="confetti">🎤🎉🎸</div>
      <div class="winner">${this.winners.length ? `${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!` : 'Game over!'}</div>
      ${this.h.standingsHtml(this.scores, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  viewFor(p) {
    if (this.phase === 'intro') return { kind: 'message', emoji: '🎤', head: 'Music Quiz', text: 'Get ready…' };
    if (this.phase === 'blind') {
      const d = this.decade(this.q.dec);
      return Blind.phoneView(this.calls, p, { title: `${d.icon} ${d.name} · ${this.round + 1} of ${this.length}`, prompt: this.q.q, prize: '+3', forfeit: '−1' });
    }
    if (this.phase === 'question' && !Blind.passed(this.calls, p.pid)) {
      return { kind: 'message', emoji: '🔒', head: `Locked in: ${this.calls[p.pid].letter}`, text: 'Everyone else is choosing from the answers…' };
    }
    if (this.phase === 'question') {
      const d = this.decade(this.q.dec);
      return {
        kind: 'choice',
        title: `${d.icon} ${d.name} · ${this.round + 1} of ${this.length}`,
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
      const view = !r
        ? { kind: 'message', emoji: '⏭️', head: 'You missed that one', text: `The answer was ${ans}` }
        : r.blind
          ? (r.correct
            ? { kind: 'message', mood: 'good', emoji: '🧠', head: 'You knew it!', text: `+3 points. It was ${this.answerText()}.` }
            : { kind: 'message', mood: 'bad', emoji: '💥', head: 'Wrong letter!', text: `−1 point. It was ${this.answerText()}.` })
        : r.correct
          ? { kind: 'message', mood: 'good', emoji: '✅', head: 'Correct!', text: `+1 point` }
          : { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `The answer was ${ans}` };
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    return this.h.overView(this.winners, p, `You scored ${this.scores[p.pid] || 0} points.`);
  }
}
