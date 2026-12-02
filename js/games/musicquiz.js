/*
 * Music Quiz — a straight round of music questions, 60s to 90s.
 * Decades take turns (60s, 70s, 80s, 90s, 60s…). Everyone answers every question,
 * +1 point for each right answer. No timers.
 */
class MusicQuizGame {
  constructor(host, length) {
    this.h = host;
    this.length = length;
    this.title = 'Music Quiz';
    this.scores = {};
    this.over = false;
    this.round = 0;
    const start = Math.floor(Math.random() * MUSIC_QUIZ_DECADES.length);
    this.order = Array.from({ length }, (_, i) => MUSIC_QUIZ_DECADES[(start + i) % MUSIC_QUIZ_DECADES.length].id);
    Speech.say(`Music Quiz! ${length} questions from the sixties to the nineties.`);
    this.introTimer = setTimeout(() => { if (this.h.game === this) this.ask(); }, Speech.mode === 'off' ? 0 : 3000);
    this.phase = 'intro';
  }

  destroy() { clearTimeout(this.introTimer); clearTimeout(this.timer); }

  scoreFor(pid) { return this.scores[pid] || 0; }
  decade(id) { return MUSIC_QUIZ_DECADES.find(d => d.id === id); }

  draw(dec) {
    const all = MUSIC_QUIZ[dec];
    const key = 'bdg-used-mq-' + dec;
    let used = store.get(key, []);
    let avail = all.map((_, i) => i).filter(i => !used.includes(i));
    if (!avail.length) { used = []; avail = all.map((_, i) => i); }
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
    this.phase = 'question';
    this.read();
    this.h.update();
  }

  read() { Speech.question(`Question ${this.round + 1}. ${this.q.q}`, this.q.opts); }

  onAction(p, action, value) {
    if (action === 'answer' && this.phase === 'question' && !p.host) {
      const v = +value;
      if (v >= 0 && v < 4) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    } else if (action === 'reread' && this.phase === 'question') this.read();
    else if (action === 'reveal' && this.phase === 'question') this.reveal();
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() { if (this.phase === 'question') this.maybeReveal(); }

  maybeReveal() {
    const ps = this.h.activePlayers();
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'question') return;
    clearTimeout(this.timer);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      if (correct) this.scores[pid] = (this.scores[pid] || 0) + 1;
      this.results[pid] = { correct };
    }
    const right = this.h.players.filter(p => this.results[p.pid]?.correct).map(p => p.name);
    Speech.say(`The answer is ${this.q.opts[this.q.correct]}.` + (right.length ? ` Well done ${listNames(right)}.` : ' Nobody got that one!'));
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
  chipWaiting(p) { return this.phase === 'question' && p.connected && !(p.pid in this.answers); }
  chipStatus(p) {
    if (this.phase === 'question' && p.pid in this.answers) return '✓';
    if (this.phase === 'reveal' && this.results[p.pid]?.correct) return '+1';
    return '';
  }

  renderHost() {
    if (this.phase === 'intro') {
      return `<div class="confetti" style="margin-top:2em">🎤🎸🎹</div>
        <div class="winner">Music Quiz</div>
        <div class="stage-sub">${this.length} questions from the 60s, 70s, 80s and 90s. Answer on your device.</div>`;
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
        const waiting = this.h.activePlayers().filter(p => !(p.pid in this.answers)).map(p => p.name);
        footer = `<div class="stage-sub" style="margin-top:1em">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone has answered!'}</div>
          <div class="actions">
            <button class="btn" data-act="reread">🔊 Read again</button>
            <button class="btn" data-act="reveal">Show the answer</button>
          </div>`;
      } else {
        const right = this.h.players.filter(p => this.results[p.pid]?.correct);
        footer = `<div class="stage-sub" style="margin-top:1em;color:var(--text)">${right.length ? `✅ ${esc(listNames(right.map(p => p.name)))} got it!` : '😮 Nobody got that one!'}</div>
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
        : r.correct
          ? { kind: 'message', mood: 'good', emoji: '✅', head: 'Correct!', text: `+1 point` }
          : { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `The answer was ${ans}` };
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    return this.h.overView(this.winners, p, `You got ${this.scores[p.pid] || 0} right.`);
  }
}
