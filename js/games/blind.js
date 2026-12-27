/*
 * "Buzz in" rounds, used by the harder Triv Purs and Music Quiz.
 *
 * The question appears on the TV WITHOUT the answers, and every phone becomes one
 * big buzzer. The first to buzz has 10 seconds to tap the FIRST LETTER of the answer.
 * Wrong, or too slow: they lose a point, sit out the rest of the question, and it
 * passes to whoever buzzed next.
 * Nobody right? The four answers appear for everyone who didn't buzz wrong
 * (if that's nobody, the answer is simply revealed).
 * The TV checks the letter, so nobody has to judge, and you can't buzz first
 * and think afterwards.
 */
const Blind = {
  ALPHABET: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  SECONDS: 10,

  /* Letters that count as right for an answer: the first letter of the first word,
     and (for two- or three-word answers such as "Arthur Lowe") of the last word too.
     "The", "A" and "An" at the start are ignored, as is anything in brackets. */
  letters(answer) {
    const clean = String(answer)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // é -> e
      .replace(/\(.*?\)/g, ' ')
      .replace(/["“”‘’'.,!?]/g, '')
      .replace(/^\s*(the|a|an)\s+/i, '')
      .trim();
    const words = clean.split(/[\s-]+/).filter(Boolean);
    if (!words.length) return [];
    const first = words[0][0].toUpperCase();
    if (!/[A-Z]/.test(first)) return []; // numbers etc. can't be buzzed in on
    const out = [first];
    if (words.length >= 2 && words.length <= 3) {
      const last = words[words.length - 1][0].toUpperCase();
      if (/[A-Z]/.test(last) && !out.includes(last)) out.push(last);
    }
    return out;
  },

  canBuzz(answer) { return this.letters(answer).length > 0; },
  /* Questions only asked where the four answers are shown. "Which of these…" makes no
     sense without them, and dates and Prime Ministers are too hard to pull out of thin
     air (Christmas 2026). */
  needsChoices(question) {
    return /\b(of these|following|prime ministers?)\b|\b(which|what) (year|date|day|month|decade|century)\b/i.test(question);
  },
  /* Can this question be asked with the answers hidden? */
  canAsk(question, answer) { return this.canBuzz(answer) && !this.needsChoices(question); },
};

/* One question's buzzer. The game passes in callbacks:
     onRight(pid, letter)   someone gave a right letter
     onWrong(pid, letter)   wrong letter (letter is null if they ran out of time)
     onAllOut()             nobody left to try: show the four answers
     update()               redraw the TV and phones */
class BuzzRound {
  constructor(game, answer, { onRight, onWrong, onAllOut, update }) {
    this.g = game;
    this.answer = answer;
    this.accept = Blind.letters(answer);
    this.cb = { onRight, onWrong, onAllOut, update };
    this.queue = [];          // pids waiting their turn, in buzz order
    this.cur = null;          // pid answering now
    this.curStart = 0;
    this.turnId = 0;
    this.failed = new Map();  // pid -> letter (or null if they ran out of time)
    this.passed = new Set();
    this.winner = null;
    this.winLetter = null;
    this.done = false;
    this.locked = false;      // the question is still being read: no buzzing yet
  }

  destroy() { clearTimeout(this.timer); clearInterval(this.ticker); this.unlock(false); this.done = true; }

  /* Nobody may buzz until the whole question has been heard (beta test: people buzzed
     halfway through). With the TV reading it, the buzzers open when the voice finishes;
     otherwise after about as long as it takes to read it. Never for good: if the voice
     never says it has finished, they open anyway. "Read again" doesn't close them.
     Call it just BEFORE the question is read, so it can tell the question has started. */
  lockUntilRead(question) {
    this.unlock(false);
    this.locked = true;
    const readMs = Math.min(15000, 1500 + String(question).length * 60);
    if (!Speech.readsQuestions()) { this.lockTimer = setTimeout(() => this.unlock(), readMs); return; }
    // The question may wait (up to 20 seconds) for the last scores to be read first, so
    // count from when it starts being spoken, then wait for the voice to stop. If it never
    // seems to start, give up waiting after that 20 seconds and the time to read it.
    const t0 = Date.now();
    let startAt = 0;
    this.lockTimer = setInterval(() => {
      const now = Date.now();
      if (!startAt && Speech.saidAt >= t0) startAt = Speech.saidAt;
      if (!startAt && now - t0 >= 20000 + readMs) startAt = now;
      if (!startAt) return;
      const t = now - startAt;
      if (t >= readMs * 2 + 6000 || (t >= 300 && !Speech.busy())) this.unlock();
    }, 200);
  }
  /* Open the buzzers now. */
  unlock(redraw = true) {
    clearInterval(this.lockTimer);
    clearTimeout(this.lockTimer);
    this.lockTimer = null;
    if (!this.locked) return;
    this.locked = false;
    if (redraw && !this.done) this.cb.update();
  }

  players() { return this.g.h.activePlayers(); }
  name(pid) { return this.g.h.player(pid)?.name || 'Someone'; }
  out(pid) { return this.failed.has(pid) || this.passed.has(pid) || pid === this.winner; }
  /* May this player pick from the four answers? Not if they buzzed wrong. */
  canPick(pid) { return !this.failed.has(pid); }

  /* Phone screen for someone sitting out the four answers. */
  sitOutView(pid) {
    const L = this.failed.get(pid);
    return { kind: 'message', mood: 'bad', emoji: L ? '💥' : '⏰', head: 'You sit this one out',
      text: `You buzzed ${L ? `${L}, which was wrong` : 'but ran out of time'} (−1), so you can't pick from the four answers.` };
  }

  remaining() { return this.cur ? Math.max(0, Blind.SECONDS * 1000 - (Date.now() - this.curStart)) : 0; }

  buzz(pid) {
    if (this.done || this.locked || this.out(pid) || pid === this.cur || this.queue.includes(pid)) return;
    this.queue.push(pid);
    if (!this.cur) this.nextTurn();
    else this.cb.update();
  }

  pass(pid) {
    if (this.done || this.out(pid) || pid === this.cur || this.queue.includes(pid)) return;
    this.passed.add(pid);
    this.cb.update();
    this.checkAllOut();
  }

  letter(pid, L) {
    if (this.done || pid !== this.cur) return;
    L = String(L || '').toUpperCase();
    if (!Blind.ALPHABET.includes(L)) return;
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    if (this.accept.includes(L)) {
      this.done = true;
      this.winner = pid;
      this.winLetter = L;
      this.cur = null;
      this.cb.onRight(pid, L);
    } else this.fail(pid, L);
  }

  fail(pid, L) {
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    this.failed.set(pid, L);
    this.cur = null;
    this.cb.onWrong(pid, L);
    this.nextTurn();
  }

  nextTurn() {
    if (this.done) return;
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    const here = new Set(this.players().map(p => p.pid));
    this.queue = this.queue.filter(pid => here.has(pid));
    this.cur = this.queue.shift() || null;
    if (!this.cur) { this.cb.update(); this.checkAllOut(); return; }
    this.curStart = Date.now();
    this.turnId++;
    const turn = this.turnId;
    Speech.say(`${this.name(this.cur)}!`);
    this.timer = setTimeout(() => { if (this.turnId === turn && this.cur) this.fail(this.cur, null); }, Blind.SECONDS * 1000 + 300);
    this.ticker = setInterval(() => this.cb.update(), 1000); // the TV's countdown
    this.cb.update();
  }

  checkAllOut() {
    if (this.done || this.cur || this.queue.length) return;
    const ps = this.players();
    if (ps.length && ps.every(p => this.out(p.pid))) { this.done = true; this.cb.onAllOut(); }
  }

  /* Someone dropped off: if it was their turn, skip them without a penalty. */
  playersChanged() {
    if (this.done) return;
    if (this.cur && !this.g.h.player(this.cur)?.connected) { this.cur = null; this.nextTurn(); return; }
    // Take anyone who has gone off the list of who's next, so the TV doesn't wait on them.
    const here = new Set(this.players().map(p => p.pid));
    this.queue = this.queue.filter(pid => here.has(pid));
    this.checkAllOut();
  }

  /* The TV moved on early. */
  stop() { this.done = true; clearTimeout(this.timer); clearInterval(this.ticker); this.unlock(false); this.cur = null; }

  /* ---------- Phone screens ---------- */
  phoneView(p, { title, prompt, prize }) {
    const pid = p.pid;
    if (pid === this.cur) {
      return {
        kind: 'choice', title: `🔔 You buzzed first! ${prize}`, prompt: 'What does the answer start with?',
        layout: 'letters', action: 'letter',
        // The id must be unique across questions, or a phone keeps the last question's
        // (finished) timer and shows 0.
        // left: what's left on the TV's clock as this is sent, so a phone that only gets
        // it a few seconds late (it was reconnecting) doesn't start a fresh 10 seconds.
        countdown: { id: `${this.cur}-${this.curStart}`, ms: Blind.SECONDS * 1000, left: this.remaining() },
        note: 'Ignore “The” or “A”. For a person, their first or last name both count.',
        options: Blind.ALPHABET.map(L => ({ value: L, label: L })),
      };
    }
    if (this.failed.has(pid)) {
      const L = this.failed.get(pid);
      return { kind: 'message', mood: 'bad', emoji: L ? '💥' : '⏰', head: L ? `${L} is wrong!` : 'Too slow!', text: 'You lose a point and sit out the rest of this question.' };
    }
    const place = this.queue.indexOf(pid);
    if (place >= 0) {
      return { kind: 'message', emoji: '⏳', head: place === 0 ? "You're next!" : `You're number ${place + 1} in line`, text: `${this.name(this.cur)} is answering…` };
    }
    if (this.passed.has(pid)) return { kind: 'message', emoji: '🤷', head: 'Playing it safe', text: 'The four answers will appear if nobody gets it.' };
    if (this.locked) {
      return {
        kind: 'buzzer', title, prompt, action: 'buzz', locked: true,
        buzzSub: 'Wait for the whole question…', sub: 'Listen to the whole question. The buzzer comes on when it has been read.',
        buttons: [{ label: '🛡️ Play it safe', sub: 'Wait for the four answers: +1 if right. No risk of −1.', action: 'pass', style: 'blue' }],
      };
    }
    return {
      kind: 'buzzer', title, prompt, action: 'buzz',
      buzzSub: 'Right first letter: gain 3. Wrong or too slow: lose 1.',
      sub: this.cur ? `${this.name(this.cur)} is answering. Buzz to go next if they get it wrong!` : 'Know it? Buzz!',
      buttons: [{ label: '🛡️ Play it safe', sub: 'Wait for the four answers: +1 if right. No risk of −1.', action: 'pass', style: 'blue' }],
    };
  }

  /* ---------- TV ---------- */
  tvHtml() {
    const ps = this.players();
    const bits = [];
    if (this.locked) bits.push('<div class="blind-hint">👂 Listen to the whole question…<br><span class="muted">The buzzers come on when it has been read.</span></div>');
    else if (this.cur) {
      const secs = Math.ceil(this.remaining() / 1000);
      bits.push(`<div class="buzz-now">🔔 <b>${esc(this.name(this.cur))}</b> buzzed! <span class="countdown ${secs <= 3 ? 'low' : ''}">${secs}</span></div>`);
    } else bits.push('<div class="blind-hint">🔔 Know it? <b>Buzz</b> on your phone, then give the <b>first letter</b> of the answer within 10 seconds.<br><span class="muted">Wrong or too slow loses a point, and it goes to the next buzzer.</span></div>');
    if (this.queue.length) bits.push(`<div class="stage-sub" style="margin:.4em 0 0">Next: ${esc(listNames(this.queue.map(pid => this.name(pid))))}</div>`);
    const fails = [...this.failed].map(([pid, L]) => `<span class="blind-call bad">${tokenHtml(this.g.h.player(pid) || { token: 0, name: '' })} ${esc(this.name(pid))}: ${L ? `<b>${esc(L)}</b> 💥` : '⏰ too slow'} −1</span>`);
    if (fails.length) bits.push(`<div class="blind-calls">${fails.join('')}</div>`);
    const left = ps.filter(p => !this.out(p.pid) && p.pid !== this.cur && !this.queue.includes(p.pid)).map(p => p.name);
    const passed = ps.filter(p => this.passed.has(p.pid)).map(p => p.name);
    if (passed.length) bits.push(`<div class="stage-sub" style="margin:.6em 0 0">🤷 ${esc(listNames(passed))} passed${left.length ? '' : ''}</div>`);
    return bits.join('');
  }

  chipStatus(p) {
    if (p.pid === this.cur) return '🔔 answering';
    if (this.queue.includes(p.pid)) return `⏳ ${this.queue.indexOf(p.pid) + 2}`;
    if (this.failed.has(p.pid)) return '−1';
    if (this.passed.has(p.pid)) return '🤷';
    return '';
  }

  /* TV line at the reveal. */
  revealHtml(prizeText) {
    if (!this.winner) return '';
    const p = this.g.h.player(this.winner);
    return `<div class="blind-calls"><span class="blind-call ok">${p ? tokenHtml(p) : ''} ${esc(this.name(this.winner))}: <b>${esc(this.winLetter)}</b> ✅ ${esc(prizeText)}</span></div>`;
  }
}
