/*
 * Bluff — a Balderdash-style game.
 * Everyone invents a fake meaning for a strange real word (or picks a ready-made bluff),
 * then everyone votes for the meaning they think is real.
 *   +2 for spotting the real meaning
 *   +1 for every person fooled by your bluff
 */
class BluffGame {
  constructor(host, rounds) {
    this.h = host;
    this.rounds = rounds;
    this.round = 0;
    this.scores = {};
    this.over = false;
    this.deck = this.makeDeck();
    this.startRound();
  }

  makeDeck() {
    const used = store.get('bdg-used-bluff', []);
    const words = BLUFF_WORDS.map(w => w.w);
    // The words not played yet, then (if there aren't enough) some of those played longest ago.
    const deck = [...shuffle(words.filter(w => !used.includes(w))), ...shuffle(Asked.oldest(words, used))].slice(0, this.rounds);
    return shuffle(deck).map(w => BLUFF_WORDS.find(x => x.w === w));
  }

  destroy() { clearTimeout(this.timer); }

  scoreFor(pid) { return this.scores[pid] || 0; }
  add(pid, n) { this.scores[pid] = (this.scores[pid] || 0) + n; }

  startRound() {
    this.word = this.deck[this.round];
    Asked.add('bdg-used-bluff', this.word.w);
    this.phase = 'write';
    this.subs = {};      // pid -> { text }, or { house: i, text } for their i-th ready-made bluff
    this.deal = {};      // pid -> the ready-made bluffs offered to that player (different for each)
    this.pool = null;    // ready-made bluffs not offered to anyone yet
    this.votes = {};     // pid -> option index
    this.options = [];
    this.roundPoints = {};
    // A phrase at a time, with a pause between, so the word sinks in. In Rules &
    // scores mode the word is read on the phones, so the TV only announces it.
    const lead = `Word ${this.round + 1}.`;
    Speech.say(Speech.readsQuestions()
      ? [lead, `${this.word.w}.`, 'What does it mean?', 'Make up a convincing definition.']
      : [lead, 'What does it mean?', 'Make up a convincing definition.'], { gap: 900 });
    this.h.update();
  }

  /* Ready-made bluffs: different for each player (beta test: everyone had the same three).
     Each gets one of this word's own, while they last, and the rest borrowed from other
     words (not ones still to come in this game). Dealt once a round, so a phone that
     reloads sees the same ones. */
  suggestionsFor(pid) {
    if (this.deal[pid]) return this.deal[pid];
    const { own, other } = this.spare();
    const list = [];
    if (own.length) list.push(own.shift());
    while (list.length < 3 && other.length) list.push(other.shift());
    while (list.length < 3 && own.length) list.push(own.shift());
    this.deal[pid] = list;
    return list;
  }
  spare() {
    if (this.pool) return this.pool;
    const norm = t => String(t).toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const real = norm(this.word.real), realWords = new Set(real.split(' ').filter(x => x.length > 3));
    // Nothing that could pass for the real meaning.
    const ok = f => norm(f) !== real && norm(f).split(' ').filter(x => realWords.has(x)).length < 2;
    const later = new Set((this.deck || []).map(w => w.w));
    const own = shuffle((this.word.fakes || []).filter(ok));
    const other = shuffle(BLUFF_WORDS.filter(w => !later.has(w.w)).flatMap(w => w.fakes).filter(f => ok(f) && !own.includes(f)));
    this.pool = { own, other };
    return this.pool;
  }

  onPlayersChanged() {
    if (this.phase === 'write') this.maybeAdvance();
    if (this.phase === 'vote') this.maybeReveal();
  }

  onAction(p, action, value) {
    if (this.phase === 'write' && action === 'define' && !p.host) {
      if (value && typeof value === 'object' && Number.isInteger(value.house) && value.house >= 0 && value.house < this.suggestionsFor(p.pid).length) {
        this.subs[p.pid] = { house: value.house, text: this.suggestionsFor(p.pid)[value.house] };
      } else if (value && typeof value === 'object' && typeof value.text === 'string') {
        let t = value.text.replace(/\s+/g, ' ').trim().slice(0, 140);
        if (!t) return;
        t = t[0].toUpperCase() + t.slice(1);
        this.subs[p.pid] = { text: t.replace(/[.!]+$/, '') };
      } else if (value === 'undo') {
        delete this.subs[p.pid];
      } else return;
      this.h.update();
      this.maybeAdvance();
    } else if (!p.host && action !== 'vote' && action !== 'next') return; // the rest are TV buttons
    else if (this.phase === 'write' && action === 'toVote') this.toVote();
    else if (this.phase === 'vote' && action === 'vote' && !p.host) {
      const i = +value;
      const opt = this.options[i];
      if (!opt || opt.authors.includes(p.pid)) return;
      this.votes[p.pid] = i;
      this.h.update();
      this.maybeReveal();
    } else if (this.phase === 'vote' && action === 'reveal') this.reveal();
    else if (this.phase === 'vote' && action === 'reread') this.readOptions();
    else if (this.phase === 'write' && action === 'reread') Speech.say(this.word.w, { force: true });
    else if (this.phase === 'reveal' && action === 'next') this.next();
  }

  maybeAdvance() {
    const ps = this.h.activePlayers();
    // Cancel any countdown first: someone may have changed their mind or just joined.
    clearTimeout(this.timer);
    if (ps.length && ps.every(p => this.subs[p.pid])) {
      this.timer = setTimeout(() => this.toVote(), 1200);
    }
  }

  toVote() {
    if (this.phase !== 'write') return;
    clearTimeout(this.timer);
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const opts = [{ text: this.word.real, real: true, authors: [], house: false }];
    const add = (text, pid, house) => {
      const found = opts.find(o => norm(o.text) === norm(text));
      if (found) { if (pid) found.authors.push(pid); return; }
      opts.push({ text, real: false, authors: pid ? [pid] : [], house });
    };
    for (const [pid, s] of Object.entries(this.subs)) {
      add(s.text, pid, s.house != null);
    }
    // If someone wrote the real meaning (!), they don't get to vote for themselves — leave it in.
    // Top up with ready-made bluffs so there are always plenty of choices.
    const want = Math.max(4, Math.min(this.h.players.length + 1, 6));
    // Only ones nobody was offered: a ready-made bluff someone saw on their phone would be
    // easy to rule out. This word's own first.
    const { own, other } = this.spare();
    for (const f of [...own, ...other]) {
      if (opts.length >= want) break;
      if (!opts.find(o => norm(o.text) === norm(f))) opts.push({ text: f, real: false, authors: [], house: true });
    }
    this.options = shuffle(opts);
    this.phase = 'vote';
    this.votes = {};
    this.readOptions();
    this.h.update();
  }

  readOptions() {
    if (!Speech.readsQuestions()) return;   // Rules & scores: read them on the phones
    Speech.say(`${this.word.w}. Is it... ` + this.options.map((o, i) => `Number ${i + 1}. ${o.text}.`).join(' ... ') + ' ... Vote now.');
  }

  canVote(pid) { return this.options.some(o => !o.authors.includes(pid)); }

  maybeReveal() {
    const ps = this.h.activePlayers().filter(p => this.canVote(p.pid));
    // Cancel any countdown first: someone may have changed their mind or just joined.
    clearTimeout(this.timer);
    if (ps.length && ps.every(p => p.pid in this.votes)) {
      this.timer = setTimeout(() => this.reveal(), 1200);
    }
  }

  reveal() {
    if (this.phase !== 'vote') return;
    clearTimeout(this.timer);
    this.phase = 'reveal';
    this.revealedAt = Date.now();
    this.roundPoints = {};
    const give = (pid, n, why) => {
      this.add(pid, n);
      const r = this.roundPoints[pid] || (this.roundPoints[pid] = { pts: 0, why: [] });
      r.pts += n;
      r.why.push(why);
    };
    for (const [pid, i] of Object.entries(this.votes)) {
      const opt = this.options[i];
      if (opt.real) give(pid, 2, 'spotted the real meaning (+2)');
      else for (const a of opt.authors) if (a !== pid) give(a, 1, `fooled ${this.h.player(pid)?.name || 'someone'} (+1)`);
    }
    const real = this.options.find(o => o.real);
    if (Speech.readsQuestions()) Speech.say(`${this.word.w} really means... ${real.text}.`);
    this.h.update();
  }

  next() {
    this.round++;
    if (this.round >= this.rounds) {
      this.phase = 'over';
      this.over = true;
      this.winners = topScorers(this.scores, this.h.players.map(p => p.pid));
      this.h.finishGame(this.winners);
      const names = this.winners.map(pid => this.h.player(pid)?.name);
      Speech.say(names.length ? `${listNames(names)} ${names.length > 1 ? 'are' : 'is'} the biggest bluffer! Congratulations!` : 'Game over!');
      this.h.update();
      return;
    }
    this.startRound();
  }

  /* ------------------------- TV ------------------------- */
  chipWaiting(p) {
    if (!p.connected) return false;
    if (this.phase === 'write') return !this.subs[p.pid];
    if (this.phase === 'vote') return this.canVote(p.pid) && !(p.pid in this.votes);
    return false;
  }
  chipStatus(p) {
    if (this.phase === 'write' && this.subs[p.pid]) return '✓';
    if (this.phase === 'vote' && p.pid in this.votes) return '✓';
    if (this.phase === 'reveal' && this.roundPoints[p.pid]) return `+${this.roundPoints[p.pid].pts}`;
    return '';
  }

  renderHost() {
    const head = `<div class="stage-sub" style="margin:0">Word ${this.round + 1} of ${this.rounds}</div>`;
    if (this.phase === 'write') {
      const waiting = this.h.activePlayers().filter(p => !this.subs[p.pid]).map(p => p.name);
      return `${head}
        <div class="bluff-word">${esc(this.word.w)}</div>
        <div class="stage-title" style="font-size:1.8em">What does it mean?</div>
        <div class="stage-sub">Write a convincing fake meaning on your device — or pick a ready-made bluff.<br>
          Score <b>+2</b> for spotting the real one, and <b>+1</b> for everyone you fool.</div>
        <div class="stage-sub">${waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone is ready!'}</div>
        <div class="actions">
          <button class="btn" data-act="reread">🔊 Say the word</button>
          <button class="btn" data-act="toVote">Move on to voting</button>
        </div>`;
    }
    if (this.phase === 'vote' || this.phase === 'reveal') {
      const revealing = this.phase === 'reveal';
      const opts = this.options.map((o, i) => {
        const st = ANSWER_STYLES[i % ANSWER_STYLES.length];
        let meta = '';
        if (revealing) {
          const voters = this.h.players.filter(p => this.votes[p.pid] === i).map(tokenHtml).join('');
          const by = o.real
            ? '<span class="tag-real">✔ REAL</span>'
            : o.authors.length
              ? `by ${esc(listNames(o.authors.map(a => this.h.player(a)?.name || '?')))}${o.house ? ' (ready-made)' : ''}`
              : '<span>(ready-made bluff)</span>';
          meta = `<div class="meta">${by}<div>${voters ? 'Votes: ' + voters : ''}</div></div>`;
        }
        return `<div class="bluff-opt ${revealing && o.real ? 'real' : ''} ${revealing && !o.real ? 'faded' : ''}" style="background:${st.color};color:${st.text}">
          <span class="num">${i + 1}</span><span class="txt">${esc(o.text)}</span>${meta}</div>`;
      }).join('');
      let footer;
      if (!revealing) {
        const waiting = this.h.activePlayers().filter(p => this.canVote(p.pid) && !(p.pid in this.votes)).map(p => p.name);
        footer = `<div class="stage-sub" style="margin:.6em 0 0">${waiting.length ? `Vote on your device for the REAL meaning. Waiting for ${esc(listNames(waiting))}…` : 'All votes are in!'}</div>
          <div class="actions">
            <button class="btn" data-act="reread">🔊 Read them out</button>
            <button class="btn" data-act="reveal">Reveal</button>
          </div>`;
      } else {
        const lines = this.h.players.filter(p => this.roundPoints[p.pid])
          .map(p => `${tokenHtml(p)} <b>${esc(p.name)}</b> ${esc(this.roundPoints[p.pid].why.join(', '))}`);
        footer = `<div class="stage-sub" style="margin:.6em 0 0;color:var(--text);font-size:1.1em">${lines.length ? lines.join('<br>') : 'No points this round!'}</div>
          <div class="actions"><button class="btn primary" data-act="next" data-primary>${this.round + 1 >= this.rounds ? 'Final scores ▶' : 'Next word ▶'}</button></div>`;
      }
      return `${head}<div class="bluff-word" style="font-size:2.4em;margin:0 0 .2em">${esc(this.word.w)}</div>
        <div class="bluff-options">${opts}</div>${footer}`;
    }
    return `
      <div class="confetti">🤥🎉🤥</div>
      <div class="winner">${this.winners.length ? `${esc(listNames(this.winners.map(pid => this.h.player(pid)?.name)))} ${this.winners.length > 1 ? 'win' : 'wins'}!` : 'Game over!'}</div>
      ${this.h.standingsHtml(this.scores, this.winners)}
      ${this.h.overActionsHtml()}`;
  }

  /* ------------------------- Phones ------------------------- */
  viewFor(p) {
    if (this.phase === 'write') {
      const sub = this.subs[p.pid];
      if (sub) {
        const text = sub.text;
        return {
          kind: 'message', emoji: '🤫', head: 'Bluff saved!', text: `“${esc(text)}”<br><br>Waiting for everyone else…`, html: true,
          buttons: [{ label: '✏️ Change my bluff', action: 'define', value: 'undo', style: 'blue' }],
        };
      }
      return {
        kind: 'text',
        title: `Word ${this.round + 1} of ${this.rounds}`,
        word: this.word.w,
        prompt: 'Make up a meaning that sounds real:',
        placeholder: 'e.g. A small Cornish fishing boat',
        action: 'define',
        helpersTitle: 'Or just tap a ready-made bluff:',
        helpers: this.suggestionsFor(p.pid).map((f, i) => ({ value: { house: i }, label: f, style: i })),
      };
    }
    if (this.phase === 'vote') {
      if (!this.canVote(p.pid)) return { kind: 'message', emoji: '🤔', head: 'Others are voting…', text: '' };
      return {
        kind: 'choice',
        title: this.word.w,
        prompt: 'Which is the REAL meaning?',
        layout: 'list',
        action: 'vote',
        selected: this.votes[p.pid] ?? null,
        note: p.pid in this.votes ? 'Vote locked in — you can still change it' : '',
        options: this.options.map((o, i) => ({
          value: i, label: o.text, sym: String(i + 1), style: i % ANSWER_STYLES.length,
          disabled: o.authors.includes(p.pid), note: o.authors.includes(p.pid) ? '(your bluff)' : '',
        })),
      };
    }
    if (this.phase === 'reveal') {
      const real = this.options.find(o => o.real);
      const rp = this.roundPoints[p.pid];
      const gotIt = this.options[this.votes[p.pid]]?.real;
      return {
        kind: 'message',
        mood: rp ? 'good' : 'bad',
        emoji: gotIt ? '🕵️' : rp ? '😈' : '🙈',
        head: rp ? `+${rp.pts} point${rp.pts > 1 ? 's' : ''}!` : 'No points this time',
        text: `${rp ? esc(rp.why.join(', ')) + '<br><br>' : ''}<b>${esc(this.word.w)}</b> really means: “${esc(real.text)}”`,
        html: true,
        buttons: [{ label: 'Next ▶', action: 'next' }],
      };
    }
    return this.h.overView(this.winners, p, `You scored ${this.scores[p.pid] || 0} points.`);
  }
}
