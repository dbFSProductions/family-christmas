/*
 * Music Quiz songs: after a question's answer, play a bit of the song it was about,
 * if that song is in the music folder chosen for Name That Tune (js/games/music.js).
 *
 * The questions aren't changed. A song is matched from a title in quotes in the
 * question, or from the answer itself, and only counts when its artist is named in
 * the question or the answer too, so a question never plays the wrong song.
 * If that song isn't there, another hit by the artist the question is about plays.
 * Anything that goes wrong just means no song: the quiz carries on as normal.
 */
const QuizSongs = {
  byTitle: null,   // titleKey -> [hit]
  token: 0,        // changes on every play() and stop(), so a slow load can tell it's out of date
  playing: null,   // the track playing now (shown on the TV)
  url: null,
  SECONDS: 20,

  /* Titles in quotes: 'You'll Never Walk Alone', "Hey Jude". An opening quote can't follow
     a letter (Rick's) and a closing one can't come before a letter (You'll). */
  quoted(s) {
    const out = [], letter = c => /[A-Za-z0-9]/.test(c || '');
    for (let i = 0; i < s.length; i++) {
      if (!`'"‘“`.includes(s[i]) || letter(s[i - 1])) continue;
      for (let j = i + 2; j < s.length; j++) {
        if (`'"’”`.includes(s[j]) && !letter(s[j + 1])) { out.push(s.slice(i + 1, j)); i = j; break; }
      }
    }
    return out;
  },

  /* Every run of up to 6 whole words in the text, as artist keys ("Dusty Springfield" -> dustyspringfield). */
  keys(text) {
    const words = text.replace(/[’‘]/g, "'").replace(/'s\b/g, '').replace(/[“”"]/g, ' ').replace(/'/g, (m, i, str) => /[a-z]/i.test(str[i - 1] || '') && /[a-z]/i.test(str[i + 1] || '') ? m : ' ').split(/\s+/).filter(Boolean);
    const out = new Set();
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j <= Math.min(words.length, i + 6); j++) {
        const key = Hits._normArtist(words.slice(i, j).join(' '));
        if (key) out.add(key);
      }
    }
    return out;
  },

  /* Is one of the hit's artist names in the text, as whole words? (keys: text, or keys() of it) */
  named(hit, keys) {
    if (typeof keys === 'string') keys = this.keys(keys);
    for (const k of hit.artistParts) if (keys.has(k)) return true;
    return false;
  },

  /* The artist name a whole answer is, if it's one on the hit list ("T. Rex"), else null.
     Every alias counts ("Kylie" for Kylie Minogue, "Spice Girl" for the Spice Girls),
     not just the first spelling on the hit's line. */
  artistKey(answer) {
    if (!this.artists) {
      this.artists = new Set();
      for (const h of Hits.list) for (const k of h.artistParts) this.artists.add(k);
    }
    const k = Hits._normArtist(answer);
    return this.artists.has(k) ? k : null;
  },

  /* Artists a question names in passing ("Which 1982 Michael Jackson album…?"), stricter than
     named(): whole artist names only, starting with a capital, not inside a quoted title
     ("My Heart Will Go On" isn't the band Heart), not the opening question word ("Who had…"
     isn't the Who), and the longest name wins (Snow Patrol, not Snow). Returns artist keys. */
  questionArtists(question) {
    this.artistKey('');   // makes this.artists
    let q = question;
    for (const t of this.quoted(question)) q = q.replace(t, ' ');
    q = q.replace(/['‘’"“”]/g, m => m === '"' || m === '“' || m === '”' ? ' ' : "'")
      .replace(/^\s*(who|whose|which|what|when|where|how|in|with|on|at)\b/i, ' ')
      .replace(/'s\b|s'(?=\s|$)/g, m => (m === "'s" ? '' : 's'));
    const words = q.split(/\s+/).filter(Boolean);
    const found = [];
    for (let i = 0; i < words.length; i++) {
      if (!/^[A-Z0-9]/.test(words[i])) continue;
      for (let j = i + 1; j <= Math.min(words.length, i + 6); j++) {
        const k = Hits._normArtist(words.slice(i, j).join(' '));
        if (k.length > 1 && this.artists.has(k)) found.push(k);
      }
    }
    return found.filter(k => !found.some(o => o !== k && o.includes(k)));
  },

  /* Whose hits to play when the question's own song isn't there: the answer, if the answer
     is an artist ("Marc Bolan was the frontman of which band?" -> T. Rex); otherwise an artist
     the question names ("Which 1982 Michael Jackson album…?"). Returns a test for a hit, or null. */
  artistFor(question, answer) {
    const a = this.artistKey(answer);
    if (a) return h => h.artistParts.has(a);
    const qa = this.questionArtists(question);
    return h => qa.some(k => h.artistParts.has(k));
  },

  /* The hit a question is about, or null. */
  hitFor(question, answer) {
    if (!this.byTitle) {
      this.byTitle = new Map();
      for (const h of Hits.list) {
        if (!this.byTitle.has(h.titleKey)) this.byTitle.set(h.titleKey, []);
        this.byTitle.get(h.titleKey).push(h);
      }
    }
    const text = `${question} ${answer}`;
    for (const t of [...this.quoted(question), answer]) {
      const hits = this.byTitle.get(Hits._normTitle(t)) || [];
      const h = hits.find(x => this.named(x, text));
      if (h) return h;
    }
    return null;
  },

  /* Has a music folder been chosen and searched on this TV? */
  ready() { return typeof MusicLibrary !== 'undefined' && MusicLibrary.phase === 'done' && MusicLibrary.hitTracks.length > 0; },

  /* The song on the drive for a question, or null: the song it's about if that's there,
     or else another hit by the artist. */
  trackFor(question, answer) {
    if (!this.ready()) return null;
    const h = this.hitFor(question, answer);
    const exact = h && MusicLibrary.hitTracks.find(t => t.hit.id === h.id);
    if (exact) return exact;
    // A song that isn't on the hit list, by an every-song artist ('A Day in the Life').
    const titles = [...this.quoted(question), answer].map(t => Hits._normTitle(t));
    const keys = this.keys(`${question} ${answer}`);
    const other = MusicLibrary.hitTracks.find(t => t.extra && titles.includes(t.hit.titleKey) && this.named(t.hit, keys));
    if (other) return other;
    const by = this.artistFor(question, answer);
    const theirs = MusicLibrary.hitTracks.filter(t => by(t.hit));
    const famous = theirs.filter(t => !t.extra);   // a big hit of theirs, if there is one
    return famous.length ? pickRandom(famous) : theirs.length ? pickRandom(theirs) : null;
  },

  /* How many of these questions ([question, answer, ...]) have their song on the drive. */
  count(questions) { return this.ready() ? questions.filter(r => this.trackFor(r[0], r[1])).length : 0; },

  /* Play about 20 seconds from where the sound starts, then fade. */
  async play(track) {
    this.stop();
    const tok = this.token;
    const a = document.getElementById('audio');
    if (!a || !track) return;
    const pick = pickRandom(track.files);
    try {
      const file = !pick.handle ? pick : await Promise.race([
        MusicLibrary.open(pick),
        new Promise((_, rej) => setTimeout(() => rej(new Error('slow drive')), 8000)),
      ]);
      if (tok !== this.token) return;
      this.url = URL.createObjectURL(file);
      a.onplay = a.onpause = a.onerror = a.onloadedmetadata = null;
      a.src = this.url;
      a.volume = 1;
      const loaded = await Promise.race([
        new Promise(res => { a.onloadedmetadata = () => res(true); a.onerror = () => res(false); }),
        new Promise(res => setTimeout(() => res(false), 8000)),   // a slow drive: give up
      ]);
      if (tok !== this.token) return;   // out of date: the element may be someone else's by now
      a.onloadedmetadata = a.onerror = null;
      if (!loaded) return;
      const start = await MusicGame.prototype.soundStart(file);
      if (tok !== this.token) return;
      a.currentTime = start;
      await a.play();
      if (tok !== this.token) { a.pause(); return; }
      this.playing = track;
      Host.update?.();
      this.fadeTimer = setTimeout(() => {
        this.fadeTick = setInterval(() => {
          a.volume = Math.max(0, a.volume - 0.08);
          if (a.volume <= 0.01) this.stop();
        }, 100);
      }, this.SECONDS * 1000);
    } catch (e) {
      console.warn('Music Quiz song did not play', e);   // e.g. the browser blocked it: no song, no fuss
    }
  },

  stop() {
    this.token++;
    clearTimeout(this.fadeTimer);
    clearInterval(this.fadeTick);
    const a = document.getElementById('audio');
    if (this.url) {
      try { a?.pause(); } catch { /* ignore */ }
      if (a) a.volume = 1;
      const url = this.url;
      this.url = null;
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
    if (this.playing) { this.playing = null; Host.update?.(); }
  },
};
