/*
 * Music Quiz — a straight round of music questions, 60s to the 2000s.
 * Decades take turns (60s, 70s, 80s, 90s, 2000s, 60s…). Everyone answers every question,
 * +1 point for each right answer. No timers.
 * Buzz-in game (hard): answers are hidden and every phone is a buzzer. The first to
 * buzz has 10 seconds to give the first letter: right is +3, wrong or too slow is −1
 * you sit out the rest of the question, and it goes to the next buzzer. If nobody
 * gets it, the four answers appear for everyone who didn't buzz wrong (+1).
 */
class MusicQuizGame {
  constructor(host, length, hard = false) {
    this.h = host;
    this.length = length;
    this.hard = hard;
    this.title = hard ? 'Music Quiz — buzz in' : 'Music Quiz';
    this.buzz = null;
    this.answers = {};
    this.results = {};
    this.scores = {};
    this.deltas = {};
    this.over = false;
    this.round = 0;
    const start = Math.floor(Math.random() * MUSIC_QUIZ_DECADES.length);
    this.order = Array.from({ length }, (_, i) => MUSIC_QUIZ_DECADES[(start + i) % MUSIC_QUIZ_DECADES.length].id);
    // The rules, a phrase at a time; the first question waits until they've been read out.
    Speech.say(this.introLines(), { gap: 500 });
    this.introTimer = Speech.afterSpeech(() => { if (this.h.game === this) this.ask(); }, { min: Speech.mode === 'off' ? 0 : 3000, max: 35000 });
    this.phase = 'intro';
    // How many questions' songs are in the music folder (js/quizsongs.js), for the intro screen.
    // Songs are a bonus: if anything about them goes wrong, the quiz still starts.
    try {
      this.songsReady = QuizSongs.ready();
      this.songCount = this.songsReady ? this.countSongs() : 0;
    } catch (e) { console.warn('Music Quiz songs are off', e); this.songsReady = false; this.songCount = 0; }
  }

  /* What the TV says before the first question. */
  introLines() {
    return [`Music Quiz! ${this.length} questions from the sixties to the two thousands.`, ...(this.hard ? [
      'Buzz-in rules. The answers are hidden.',
      'Buzz first, and give the first letter, for three points.',
      'Wrong, or too slow, loses one point, and you sit out that question.',
      'If nobody gets it, everyone else picks from the four answers, for one point.',
    ] : [])];
  }
  countSongs() { return QuizSongs.count(Object.values(MUSIC_QUIZ).flat()); }
  songTrack() { return QuizSongs.trackFor(this.q.q, this.answerText()); }

  destroy() { clearInterval(this.introTimer); clearTimeout(this.timer); this.buzz?.destroy(); this.stopSong(); }

  /* After the answer, once the TV has read out the scores, play a bit of the song (if it's on the drive). */
  playSong() {
    this.stopSong();
    let track = null;
    try { track = this.songTrack(); } catch (e) { console.warn('Music Quiz song lookup failed', e); }
    if (!track) return;
    this.songTimer = Speech.afterSpeech(() => {
      if (this.h.game === this && this.phase === 'reveal') QuizSongs.play(track);
    }, { min: 400, max: 20000 });
  }
  stopSong() { clearInterval(this.songTimer); try { QuizSongs.stop(); } catch { /* no songs */ } }

  scoreFor(pid) { return this.scores[pid] || 0; }
  decade(id) { return MUSIC_QUIZ_DECADES.find(d => d.id === id); }

  draw(dec) {
    const all = MUSIC_QUIZ[dec];
    const key = 'bdg-used-mq-' + dec;
    const ok = i => !this.hard || Blind.canAsk(all[i][0], all[i][1]);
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
    this.stopSong();
    this.q = this.draw(this.order[this.round]);
    this.answers = {};
    this.results = {};
    this.deltas = {};   // pid -> points won or lost on this question
    this.buzz?.destroy();
    this.buzz = null;
    const add = (pid, n) => this.add(pid, n);
    if (this.hard) {
      this.phase = 'blind';
      this.buzz = new BuzzRound(this, this.answerText(), {
        onRight: pid => { add(pid, 3); this.results[pid] = { correct: true, blind: true }; this.reveal(); },
        onWrong: (pid, L) => { add(pid, -1); this.results[pid] = { correct: false, blind: true, letter: L }; Speech.say(L ? 'No!' : 'Too slow!'); },
        onAllOut: () => this.endBlind(),
        update: () => this.h.update(),
      });
    } else this.phase = 'question';
    this.buzz?.lockUntilRead(`Question ${this.round + 1}. ${this.q.q}`);  // before it's read
    this.read();
    this.h.update();
  }

  read(force = false) {
    const text = `Question ${this.round + 1}. ${this.q.q}`;
    if (this.phase === 'blind') {
      if (force) Speech.say(text + ' ... Buzz if you know it!', { force: true });
      else if (Speech.readsQuestions()) Speech.question(text + ' ... Buzz if you know it!', null);
      else Speech.say('Buzz if you know it!');   // you read the question yourselves
    }
    else Speech.question(text, this.q.opts, null, force);
  }

  answerText() { return this.q.opts[this.q.correct]; }
  add(pid, n) {
    this.scores[pid] = (this.scores[pid] || 0) + n;
    this.deltas[pid] = (this.deltas[pid] || 0) + n;
  }
  canPick(pid) { return !this.buzz || this.buzz.canPick(pid); }
  optionPlayers() { return this.h.activePlayers().filter(p => this.canPick(p.pid)); }

  onAction(p, action, value) {
    if (this.phase === 'blind' && !p.host && (action === 'buzz' || action === 'pass' || action === 'letter')) {
      if (action === 'buzz') this.buzz.buzz(p.pid);
      else if (action === 'pass') this.buzz.pass(p.pid);
      else this.buzz.letter(p.pid, value);
    } else if (action === 'answer' && this.phase === 'question' && !p.host && this.canPick(p.pid)) {
      const v = +value;
      if (v >= 0 && v < this.q.opts.length) { this.answers[p.pid] = v; this.h.update(); this.maybeReveal(); }
    } else if (!p.host && action !== 'next') return; // the rest are TV buttons
    else if (action === 'reread' && (this.phase === 'question' || this.phase === 'blind')) this.read(true);
    else if (action === 'showOptions' && this.phase === 'blind') this.endBlind();
    else if (action === 'reveal' && (this.phase === 'question' || this.phase === 'blind')) this.reveal();
    else if (action === 'next' && this.phase === 'reveal') this.next();
  }

  onPlayersChanged() {
    if (this.phase === 'blind') this.buzz.playersChanged();
    if (this.phase === 'question') this.maybeReveal();
  }

  endBlind() {
    if (this.phase !== 'blind') return;
    if (!this.optionPlayers().length) return this.reveal(); // everyone buzzed wrong
    clearTimeout(this.timer);
    this.buzz.stop();
    this.phase = 'question';
    // The answers are on the TV and the phones: ask everyone to pick (rather than read them all out).
    Speech.say('Over to you all: pick an answer on your phone!');
    this.h.update();
  }

  maybeReveal() {
    const ps = this.optionPlayers();
    // Cancel any countdown first: someone may have changed their mind or just joined.
    clearTimeout(this.timer);
    if (ps.length && ps.every(p => p.pid in this.answers)) {
      this.timer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'question' && this.phase !== 'blind') return;
    clearTimeout(this.timer);
    this.buzz?.stop();
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    for (const [pid, a] of Object.entries(this.answers)) {
      const correct = a === this.q.correct;
      if (correct) this.add(pid, 1);
      this.results[pid] = { correct, picked: true };
    }
    Speech.say(this.scoreSpeech(), { finish: true });
    this.playSong();
    this.h.update();
  }

  winName() { return 'the Music Quiz'; }
  answersClass() { return ''; }
  answerSpeech() { return `The answer is ${this.answerText()}.`; }

  /* What the TV says at the answer: who scored what, and who's in the lead. */
  scoreSpeech() {
    const name = pid => this.h.player(pid)?.name || 'Someone';
    const winner = this.buzz?.winner;
    const right = this.h.players.filter(p => this.results[p.pid]?.correct && this.results[p.pid]?.picked).map(p => p.name);
    const lost = this.h.players.filter(p => this.deltas?.[p.pid] < 0).map(p => p.name);
    let s = this.answerSpeech();
    if (winner) s += ` ${name(winner)} buzzed in for 3 points!`;
    if (!winner && right.length > 1 && right.length === this.h.activePlayers().length) s += ' Everybody got that: a point each!';
    else if (right.length) s += ` ${listNames(right)} ${right.length > 1 ? 'get a point each' : 'gets a point'}.`;
    if (!winner && !right.length) s += ' Nobody got that one!';
    if (lost.length) s += ` ${listNames(lost)} ${lost.length > 1 ? 'lose a point' : 'loses a point'}.`;
    if (this.round + 1 < this.length) {
      const ps = this.h.players.map(p => p.pid);
      const top = topScorers(this.scores, ps);
      const n = this.scores[top[0]] || 0;
      if (n <= 0) { /* nobody's ahead yet: say nothing */ }
      else if (top.length === 1) s += ` ${name(top[0])} leads with ${n} point${n === 1 ? '' : 's'}.`;
      else if (top.length > 1 && top.length < ps.length) s += ` ${listNames(top.map(name))} are tied on ${n}.`;
    }
    return s;
  }

  next() {
    this.stopSong();
    this.round++;
    if (this.round >= this.length) {
      this.phase = 'over';
      this.over = true;
      this.winners = topScorers(this.scores, this.h.players.map(p => p.pid));
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(names.length ? `${listNames(names)} ${names.length > 1 ? 'win' : 'wins'} ${this.winName()}!` : 'Game over!');
      this.h.update();
      return;
    }
    this.ask();
  }

  /* ------------------------- TV ------------------------- */
  chipWaiting(p) {
    if (!p.connected) return false;
    return this.phase === 'question' && this.canPick(p.pid) && !(p.pid in this.answers);
  }
  chipStatus(p) {
    if (this.phase === 'blind') return this.buzz.chipStatus(p);
    if (this.phase === 'question' && p.pid in this.answers) return '✓';
    if (this.phase === 'question' && !this.canPick(p.pid)) return '−1 · sitting out';
    const r = this.results[p.pid];
    if (this.phase === 'reveal' && r) return r.picked ? (r.correct ? '+1' : '') : r.blind ? (r.correct ? '+3' : '−1') : '';
    return '';
  }

  /* The TV before the first question. */
  introHtml() {
    return `<div class="confetti" style="margin-top:2em">🎤🎸🎹</div>
        <div class="winner">Music Quiz</div>
        <div class="stage-sub">${this.length} questions from the 60s, 70s, 80s, 90s and 2000s. Answer on your device.</div>
        <div class="stage-sub muted">${this.songsReady
          ? `🎵 After each answer, a bit of the song plays if it's in your music folder (${this.songCount} of the ${Object.values(MUSIC_QUIZ).flat().length} questions have their song there).`
          : '🎵 To hear the songs after the answers, choose your music folder in Name That Tune first.'}</div>`;
  }

  bannerHtml() {
    const d = this.decade(this.q.dec);
    return `<span class="cat-banner" style="background:${d.color}">${d.icon} ${esc(d.name)}</span>`;
  }
  questionHtml() { return `<div class="question-text">${esc(this.q.q)}</div>`; }
  factHtml() { return ''; }
  phoneTitle() {
    const d = this.decade(this.q.dec);
    return `${d.icon} ${d.name} · ${this.round + 1} of ${this.length}`;
  }

  renderHost() {
    if (this.phase === 'intro') return this.introHtml();
    if (this.phase === 'blind') {
      return `
        <div class="row" style="justify-content:center">
          ${this.bannerHtml()}
          <span class="muted">Question ${this.round + 1} of ${this.length}</span>
        </div>
        ${this.questionHtml()}
        ${this.buzz.tvHtml()}
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Read again</button>
          <button class="btn" data-act="showOptions">Show the answers</button>
        </div>`;
    }
    if (this.phase === 'question' || this.phase === 'reveal') {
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
        const st = ANSWER_STYLES[this.q.correct];
        const who = this.h.players.filter(p => this.answers[p.pid] === this.q.correct).map(tokenHtml).join('');
        return `
          <div class="reveal-top">${this.bannerHtml()}
            <div class="reveal-q">${esc(this.q.q)} <span class="muted">(${this.round + 1} of ${this.length})</span></div></div>
          <div class="reveal-ans small" style="background:${st.color};color:${st.text}">${esc(`${st.sym} ${this.answerText()}`)}<span class="who">${who}</span></div>
          ${this.factHtml()}
          ${this.buzz ? this.buzz.revealHtml('+3') : ''}
          ${typeof QuizSongs !== 'undefined' && QuizSongs.playing ? `<div class="stage-sub">🎵 Now playing: ${esc(QuizSongs.playing.title)} — ${esc(QuizSongs.playing.artist)}</div>` : ''}
          ${this.boardHtml()}
          <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.round + 1 >= this.length ? 'Final scores ▶' : 'Next ▶'}</button></div>`;
      }
      return `
        <div class="row" style="justify-content:center">
          ${this.bannerHtml()}
          <span class="muted">Question ${this.round + 1} of ${this.length}</span>
        </div>
        ${this.questionHtml()}
        <div class="answers ${this.answersClass()}">${tiles}</div>
        ${footer}`;
    }
    return `
      <div class="confetti">🎤🎉🎸</div>
      <div class="winner">${this.winners.length ? `${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!` : 'Game over!'}</div>
      ${this.h.standingsHtml(this.scores, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* Everyone's score, biggest first, with what they got on this question. */
  /* The most anyone could score in the whole game: every question right
     (+3 each by buzzing in the buzz-in game). */
  maxScore() { return this.length * (this.hard ? 3 : 1); }

  boardHtml() {
    const rows = [...this.h.players].sort((a, b) => (this.scores[b.pid] || 0) - (this.scores[a.pid] || 0));
    const max = this.maxScore();
    const top = this.scores[rows[0]?.pid] || 0;
    let rank = 0, last = null;
    return `<div class="mboard">
      <div></div><div></div><div class="mb-scale">A full bar is ${max} points, the most anyone can score</div>
      ${rows.map((p, i) => {
      const s = this.scores[p.pid] || 0, d = this.deltas?.[p.pid] || 0;
      if (s !== last) { rank = i + 1; last = s; }
      const share = Math.max(0, Math.min(1, s / max));
      return `<div class="mb-rank">${rank}</div>
        <div class="mb-name ${p.connected ? '' : 'off'} ${s === top && s > 0 ? 'lead' : ''}">${tokenHtml(p)}<span class="nm">${esc(p.name)}</span></div>
        <div class="mb-bar">
          <div class="mb-fill" style="width:calc((100% - 5.2em) * ${share.toFixed(4)})"></div>
          <div class="mb-score">${s < 0 ? '−' + -s : s}${d ? `<span class="mb-delta ${d < 0 ? 'neg' : ''}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span>` : ''}</div>
        </div>`;
    }).join('')}</div>`;
  }

  /* For the phone: "You have 7 points" and, underneath, "2nd place". */
  standing(pid) {
    const s = this.scores[pid] || 0;
    const better = this.h.players.filter(p => (this.scores[p.pid] || 0) > s).length;
    const tied = this.h.players.filter(p => p.pid !== pid && (this.scores[p.pid] || 0) === s).length > 0;
    const place = ['1st', '2nd', '3rd'][better] || `${better + 1}th`;
    return {
      points: `You have ${s} point${s === 1 ? '' : 's'}`,
      place: this.h.players.length > 1 ? `${tied ? 'Joint ' : ''}${place} place` : '',
    };
  }

  hideFooter() { return this.phase === 'reveal'; }
  afterRender() { this.h.fitBoard(document.querySelector('.mboard'), '.mb-name .nm'); }

  /* ------------------------- Phones ------------------------- */
  viewFor(p) {
    if (this.phase === 'intro') return { kind: 'message', emoji: this.emoji || '🎤', head: this.title, text: 'Get ready…' };
    if (this.phase === 'blind') {
      return this.buzz.phoneView(p, { title: this.phoneTitle(), prompt: this.q.q, prize: '+3 if right' });
    }
    if (this.phase === 'question') {
      if (!this.canPick(p.pid)) return this.buzz.sitOutView(p.pid);
      return {
        kind: 'choice',
        title: this.phoneTitle(),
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
            : { kind: 'message', mood: 'bad', emoji: r.letter ? '💥' : '⏰', head: r.letter ? 'Wrong letter!' : 'Too slow!', text: `−1 point. It was ${this.answerText()}.` })
        : r.correct
          ? { kind: 'message', mood: 'good', emoji: '✅', head: 'Correct!', text: `+1 point` }
          : { kind: 'message', mood: 'bad', emoji: '❌', head: 'Not this time', text: `The answer was ${ans}` };
      view.standing = this.standing(p.pid);
      view.buttons = [{ label: 'Next ▶', action: 'next' }];
      return view;
    }
    return this.h.overView(this.winners, p, `You scored ${this.scores[p.pid] || 0} points.`);
  }
}
