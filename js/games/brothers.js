/*
 * Brothers… or not Brothers?: a quick music round. Each question names a band
 * ("The Righteous Brothers") and asks: are they really brothers?
 * Everyone answers on their phone: Brothers / Not brothers / Some of them (pairs get
 * just the first two). +1 for each right answer. After the answer the TV gives the
 * real story and plays a bit of one of the band's hits, if it's in the music folder.
 * Built on the Music Quiz (js/games/musicquiz.js): same screens, score board and songs.
 */
class BrothersGame extends MusicQuizGame {
  constructor(host, length) {
    super(host, length);
    this.title = 'Brothers… or not Brothers?';
    this.emoji = '👬';
  }

  introLines() {
    return [`Brothers... or not brothers? ${this.length} bands.`,
      'Are they really related? Brothers... or not brothers... or only some of them?'];
  }

  /* "brothers" -> "Brothers"; "brother and sister" -> "Brother and sister". */
  static cap(w) { return w[0].toUpperCase() + w.slice(1); }

  draw() {
    const all = BROTHERS_QUIZ;
    const key = 'bdg-used-bnb';
    let used = store.get(key, []);
    // Not a band already asked this game, and not one from the last few games if it can be helped.
    const asked = new Set(this.asked || []);
    let avail = all.map((_, i) => i).filter(i => !used.includes(i) && !asked.has(i));
    if (!avail.length) { used = []; avail = all.map((_, i) => i).filter(i => !asked.has(i)); }
    const i = pickRandom(avail);
    used.push(i);
    store.set(key, used);
    if (!this.asked) this.asked = [];
    this.asked.push(i);
    const [band, word, answer, fact, extra = {}] = all[i];
    const W = BrothersGame.cap(word);
    const kinds = extra.duo ? ['yes', 'no'] : ['yes', 'no', 'some'];
    const label = { yes: W, no: `Not ${word}`, some: 'Some of them' };
    return {
      band, word, fact, artist: extra.artist || band,
      q: `${band}: ${W}... or not ${word}?`,
      opts: kinds.map(k => label[k]),
      correct: kinds.indexOf(answer),
      some: answer === 'some',
    };
  }

  // Said out loud ("Gran wins Brothers or not Brothers!"): no "…?" in the middle of a sentence.
  winName() { return 'Brothers or not Brothers'; }
  answersClass() { return this.q.opts.length === 3 ? 'bnb-three' : ''; }

  read(force = false) {
    const w = this.q.word;
    Speech.question(`Number ${this.round + 1}. ${this.q.band}. ${BrothersGame.cap(w)}... or not ${w}?`, null, null, force);
  }

  answerSpeech() {
    const a = this.answerText();
    return `${this.q.some ? 'Some of them!' : `${a}!`} ${this.q.fact}`;
  }

  countSongs() { return BROTHERS_QUIZ.filter(r => this.trackByArtist(r[4]?.artist || r[0])).length; }
  songTrack() { return this.trackByArtist(this.q.artist); }

  /* One of the band's hits on the drive (a big one if there is one), or null. */
  trackByArtist(name) {
    if (!QuizSongs.ready()) return null;
    const k = QuizSongs.artistKey(name);
    if (!k) return null;
    const theirs = MusicLibrary.hitTracks.filter(t => t.hit.artistParts.has(k));
    const famous = theirs.filter(t => !t.extra);
    return famous.length ? pickRandom(famous) : theirs.length ? pickRandom(theirs) : null;
  }

  introHtml() {
    return `<div class="confetti" style="margin-top:2em">👬👭👨‍👩‍👧‍👦</div>
      <div class="winner">Brothers… or not Brothers?</div>
      <div class="stage-sub">${this.length} bands. Are they really related? Answer on your device: right is +1.</div>
      <div class="stage-sub muted">${this.songsReady
        ? `🎵 After each answer, one of the band's hits plays if it's in your music folder (${this.songCount} of the ${BROTHERS_QUIZ.length} bands have one there).`
        : "🎵 To hear the bands' hits after the answers, choose your music folder in Name That Tune first."}</div>`;
  }

  bannerHtml() { return `<span class="cat-banner" style="background:#8d6e63">👬 Brothers… or not Brothers?</span>`; }
  questionHtml() {
    const w = this.q.word;
    return `<div class="question-text"><div class="bnb-band">${esc(this.q.band)}</div>
      <div class="bnb-ask">${esc(BrothersGame.cap(w))}… or not ${esc(w)}?</div></div>`;
  }
  factHtml() { return `<div class="stage-sub bnb-fact">${esc(this.q.fact)}</div>`; }
  phoneTitle() { return `👬 ${this.round + 1} of ${this.length}`; }

  viewFor(p) {
    const view = super.viewFor(p);
    if (this.phase === 'reveal' && view.kind === 'message') view.text = `${view.text}. ${this.q.fact}`.replace(/\.\. /, '. ');
    return view;
  }
}
