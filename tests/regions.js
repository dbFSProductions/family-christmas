// Checks "Questions for" (UK / Worldwide / Catalunya, data/trivia-regions.js): UK games use
// every question, the other regions leave out the very British questions, Catalunya adds
// Catalan ones, every category still has plenty, and the TV's setting is remembered.
// Run: python3 -m http.server 8080 (in this folder), then node tests/regions.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const SHOTS = process.argv[2] || '';
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const tv = await ctx.newPage();
  tv.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await tv.goto(`${BASE}?host&local&code=REGN`);
  await tv.waitForFunction(() => typeof Host !== 'undefined' && Host.netStatus === 'ready' && typeof triviaBank === 'function');

  const r = await tv.evaluate(() => {
    const cats = TRIVIA_CATEGORIES.map(c => c.id);
    const res = {};
    const set = region => { store.set('bdg-region', region); };

    // Every question everywhere: five different, non-empty answers, and no [square brackets]
    // (the ElevenLabs v4 voice would act them out).
    const rows = [];
    for (const c of cats) rows.push(...TRIVIA_EASY[c], ...TRIVIA_MEDIUM[c], ...TRIVIA_HARD[c], ...(TRIVIA_CATALAN.hard[c] || []), ...(TRIVIA_CATALAN.medium[c] || []), ...(TRIVIA_CATALAN.easy[c] || []));
    res.badRows = rows.filter(x => x.length !== 5 || new Set(x).size !== 5 || x.some(s => typeof s !== 'string' || !s.trim() || /[[\]]/.test(s))).map(x => x[0]);

    // Each UK-only wording matches exactly one question in its bank.
    res.badUk = [];
    for (const [level, bank] of [['hard', TRIVIA_HARD], ['easy', TRIVIA_EASY], ['medium', TRIVIA_MEDIUM]]) {
      for (const [c, list] of Object.entries(TRIVIA_UK_ONLY[level])) {
        for (const q of list) if ((bank[c] || []).filter(x => x[0] === q).length !== 1) res.badUk.push(`${level} ${c}: ${q}`);
      }
    }

    // UK: the very same lists and memory keys as before this change.
    set('uk');
    res.ukSame = cats.every(c => {
      const m = triviaBank(c), e = triviaBank(c, 'easy');
      return m.all === TRIVIA_MEDIUM[c] && m.key === 'bdg-used-medium-' + c && m.level === 'medium' &&
        e.all === TRIVIA_EASY[c] && e.key === 'bdg-used-easy-' + c && e.level === 'easy';
    });
    // The hard questions: their own list and memory, and nobody else's draw gets one.
    res.hard = cats.every(c => {
      const h = triviaBank(c, 'hard'), hard = new Set(TRIVIA_HARD[c]);
      return h.all === TRIVIA_HARD[c] && h.key === 'bdg-used-hard-' + c && h.level === 'hard' &&
        [...Array(30)].every(() => hard.has(triviaDraw(c, 'hard').row) && !hard.has(triviaDraw(c, 'medium').row) && !hard.has(triviaDraw(c, 'easy').row));
    }) && triviaBank('geo', 'main').level === 'medium';

    // Worldwide and Catalunya: no British questions; Catalan ones only in Catalunya;
    // their own memory keys; and enough questions in every category (and enough that buzz-in can ask).
    const ukText = level => new Set(Object.values(TRIVIA_UK_ONLY[level]).flat());
    const catText = level => new Set(Object.values(TRIVIA_CATALAN[level]).flat().map(x => x[0]));
    res.counts = {};
    res.problems = [];
    for (const region of ['world', 'cat']) {
      set(region);
      for (const c of cats) for (const level of ['hard', 'medium', 'easy']) {
        const b = triviaBank(c, level);
        const texts = b.all.map(x => x[0]);
        if (texts.some(t => ukText(level).has(t))) res.problems.push(`${region} ${level} ${c}: has a British question`);
        const catalan = texts.filter(t => catText(level).has(t)).length;
        if (region === 'world' && catalan) res.problems.push(`${region} ${level} ${c}: has a Catalan question`);
        if (region === 'cat' && catalan !== (TRIVIA_CATALAN[level][c] || []).length) res.problems.push(`${region} ${level} ${c}: Catalan questions missing`);
        if (b.key !== `bdg-used-${level}-${region}-${c}`) res.problems.push(`${region} ${level} ${c}: key ${b.key}`);
        if (b.level !== level) res.problems.push(`${region} ${level} ${c}: level ${b.level}`);
        const buzz = b.all.filter(x => Blind.canAsk(x[0], x[1])).length;
        res.counts[`${region} ${level} ${c}`] = `${b.all.length} (${buzz} buzz-in)`;
        if (b.all.length < { hard: 8, medium: 25, easy: 28 }[level]) res.problems.push(`${region} ${level} ${c}: only ${b.all.length} questions`);
        if (level !== 'hard' && buzz < 15) res.problems.push(`${region} ${level} ${c}: only ${buzz} for buzz-in`);
      }
    }
    // What a game really draws from, medium and easy together: at least 30 in every
    // category, however it's played, and that many draws in a row without a repeat.
    res.mix = [];
    const modes = { 'pick from 4': () => true, 'read out': r => !Blind.needsChoices(r[0]), 'buzz in': r => Blind.canAsk(r[0], r[1]) };
    for (const region of ['uk', 'world', 'cat']) {
      set(region);
      for (const c of cats) for (const [mode, ok] of Object.entries(modes)) {
        const m = triviaBank(c, 'medium'), e = triviaBank(c, 'easy');
        const total = [...m.all, ...e.all].filter(ok).length;
        store.set(m.key, []); store.set(e.key, []);
        const drawn = [...Array(total)].map(() => triviaDraw(c, 'medium', ok));
        const texts = drawn.map(d => d.row[0]), med = new Set(m.all);
        if (total < 30) res.mix.push(`${region} ${c} ${mode}: only ${total}`);
        if (new Set(texts).size !== total) res.mix.push(`${region} ${c} ${mode}: repeats before all are asked`);
        if (!drawn.every(d => ok(d.row) && d.level === 'medium')) res.mix.push(`${region} ${c} ${mode}: asked one it can't`);
        if (!drawn.some(d => med.has(d.row)) || drawn.every(d => med.has(d.row))) res.mix.push(`${region} ${c} ${mode}: not a mix`);
        if (!triviaDraw(c, 'medium', ok)?.row) res.mix.push(`${region} ${c} ${mode}: doesn't start again`);
        const easyOnly = [...Array(total + 5)].map(() => triviaDraw(c, 'easy', ok));
        if (!easyOnly.every(d => d.level === 'easy' && !med.has(d.row) && ok(d.row))) res.mix.push(`${region} ${c} ${mode}: easy level asked a medium one`);
        store.set(m.key, []); store.set(e.key, []);
      }
    }
    // Dates and Prime Ministers are only asked with the four answers showing.
    const all = [TRIVIA_HARD, TRIVIA_MEDIUM, TRIVIA_EASY].flatMap(b => Object.values(b).flat());
    const four = all.filter(r => Blind.needsChoices(r[0]));
    res.four = four.length >= 10 && all.filter(r => /^\d{4}$/.test(r[1])).every(r => four.includes(r)) &&
      ['Winston Churchill', 'Margaret Thatcher'].every(a => four.some(r => r[1] === a)) &&
      Blind.needsChoices('Which of these countries is an island?') && !Blind.needsChoices('Which city is home to the Alhambra?');
    // The medium bank (catch-up's first step down): the whole list in the UK, without
    // the British ones elsewhere, its own memory, and no question also in another bank.
    res.medium = [];
    const others = new Set(cats.flatMap(c => [...TRIVIA_EASY[c], ...TRIVIA_HARD[c]].map(x => x[0].toLowerCase())));
    for (const c of cats) for (const x of TRIVIA_MEDIUM[c]) if (others.has(x[0].toLowerCase())) res.medium.push(`also in another bank: ${x[0]}`);
    for (const region of ['uk', 'world', 'cat']) {
      set(region);
      for (const c of cats) {
        const b = triviaBank(c, 'medium');
        const want = region === 'uk' ? TRIVIA_MEDIUM[c] : [...TRIVIA_MEDIUM[c].filter(x => !ukText('medium').has(x[0])), ...(region === 'cat' ? TRIVIA_CATALAN.medium[c] || [] : [])];
        if (b.level !== 'medium' || b.all.length !== want.length || b.all.some((x, i) => x !== want[i])) res.medium.push(`${region} ${c}: wrong questions`);
        if (b.key !== (region === 'uk' ? `bdg-used-medium-${c}` : `bdg-used-medium-${region}-${c}`)) res.medium.push(`${region} ${c}: key ${b.key}`);
        res.counts[`${region} medium ${c}`] = `${b.all.length}`;
      }
    }
    const seen = all.map(r => r[0].toLowerCase());
    for (const t of seen.filter((t, i) => seen.indexOf(t) !== i)) res.medium.push(`twice: ${t}`);
    set('uk');
    return res;
  });
  // Once everything has been asked (a few nights of playing), what was asked last must not
  // come straight back: only the half asked longest ago, in every game with a memory.
  const again = await tv.evaluate(() => {
    const bad = [], seen = {};
    // Play through a list of n three times over: no question within the last half of it.
    const run = (name, n, draw) => {
      const asked = [];
      for (let k = 0; k < n * 3; k++) {
        const q = draw(), gap = asked.lastIndexOf(q) < 0 ? Infinity : asked.length - asked.lastIndexOf(q);
        if (gap <= Math.floor(n / 2)) bad.push(`${name}: "${q}" came back after ${gap}`);
        if (k < n && gap !== Infinity) bad.push(`${name}: "${q}" repeated before all were asked`);
        asked.push(q);
      }
      seen[name] = n;
    };
    store.set('bdg-region', 'uk');
    for (const c of TRIVIA_CATEGORIES.map(c => c.id)) for (const l of ['easy', 'hard']) {
      const { all, key } = triviaBank(c, l);
      store.set(key, []);
      run(`${l} ${c}`, all.length, () => triviaDraw(c, l).row[0]);
    }
    // Easy and medium mixed: nothing from the latest half of either list.
    for (const l of ['easy', 'medium']) { const { all, key } = triviaBank('geo', l); store.set(key, all.map((_, i) => i)); }
    for (let k = 0; k < 300; k++) {
      const before = ['easy', 'medium'].map(l => { const b = triviaBank('geo', l), u = store.get(b.key, []); return u.slice(Math.ceil(u.length / 2)).map(i => b.all[i][0]); }).flat();
      const q = triviaDraw('geo', 'medium').row[0];
      if (before.includes(q)) bad.push(`mixed geo: "${q}" was asked lately`);
    }
    // Saved by an older version, or before the lists changed: places that no longer exist.
    const { all, key } = triviaBank('geo', 'hard');
    store.set(key, [999, ...all.map((_, i) => i), 998]);
    if (!all.includes(triviaDraw('geo', 'hard').row)) bad.push('an old saved list breaks the draw');

    for (const d of MUSIC_QUIZ_DECADES.map(d => d.id)) {
      store.set('bdg-used-mq-' + d, []);
      run(`music quiz ${d}`, MUSIC_QUIZ[d].length, () => MusicQuizGame.prototype.draw.call({ hard: false }, d).q);
    }
    store.set('bdg-used-bnb', []);
    run('brothers', BROTHERS_QUIZ.length, () => BrothersGame.prototype.draw.call({}).band);

    // Bluff: the words left over first, and never one from the last few games.
    store.set('bdg-used-bluff', BLUFF_WORDS.slice(2).map(w => w.w));
    const late = BLUFF_WORDS.slice(2 + Math.ceil((BLUFF_WORDS.length - 2) / 2)).map(w => w.w);
    for (let k = 0; k < 50; k++) {
      const deck = BluffGame.prototype.makeDeck.call({ rounds: 8 }).map(w => w.w);
      if (deck.length !== 8 || new Set(deck).size !== 8) bad.push('bluff: not 8 different words');
      if (!BLUFF_WORDS.slice(0, 2).every(w => deck.includes(w.w))) bad.push('bluff: left out a word nobody has had');
      if (deck.some(w => late.includes(w))) bad.push('bluff: a word played lately');
    }
    for (const k of Object.keys(localStorage).filter(k => k.startsWith('bdg-used'))) localStorage.removeItem(k);
    return { bad, lists: Object.keys(seen).length };
  });
  check(!again.bad.length && again.lists === 18, `once a list has all been asked, only the half asked longest ago comes round again (${again.lists} lists, and Bluff)${again.bad.length ? ': ' + again.bad.slice(0, 5).join(' | ') : ''}`);

  check(!r.badRows.length, `every question has five different answers and no [brackets]${r.badRows.length ? ': ' + r.badRows.slice(0, 5).join(' | ') : ''}`);
  check(!r.badUk.length, `every UK-only wording matches exactly one question${r.badUk.length ? ': ' + r.badUk.slice(0, 5).join(' | ') : ''}`);
  check(r.ukSame, 'UK: the whole of each question list, with its own memory');
  check(r.hard, 'the hard questions are only drawn at the hard level');
  check(!r.mix.length, `medium and easy mixed: plenty in every category, and no repeats until all have been asked${r.mix.length ? ': ' + r.mix.join(' | ') : ''}`);
  check(r.four, 'dates and Prime Ministers count as needing the four answers');
  check(!r.problems.length, `Worldwide and Catalunya: no British questions, Catalan ones only in Catalunya, own memory, and enough in every category${r.problems.length ? ': ' + r.problems.join(' | ') : ''}`);
  check(!r.medium.length, `the medium questions: all of them in the UK, no British ones elsewhere, their own memory, none repeated from another bank${r.medium.length ? ': ' + r.medium.join(' | ') : ''}`);
  console.log('     questions left per category: ' + Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(', '));

  // A real game draws from the region's questions, and still says when they're the easier ones.
  const game = await tv.evaluate(() => {
    store.set('bdg-region', 'world');
    Host.startGame('trivia-quick');
    const g = Host.game;
    const uk = new Set(Object.values(TRIVIA_UK_ONLY).flatMap(l => Object.values(l).flat()));
    const ukEasy = new Set(Object.values(TRIVIA_UK_ONLY.easy).flat());
    g.h.player = () => ({ easy: false });
    const normal = [...Array(60)].map(() => g.draw(TRIVIA_CATEGORIES[Math.floor(Math.random() * 6)].id));
    g.h.player = () => ({ easy: true });
    const easy = [...Array(40)].map(() => g.draw('hist'));
    store.set('bdg-region', 'cat');
    g.h.player = () => ({ easy: false });
    const catTexts = new Set([...TRIVIA_CATALAN.easy.sport, ...TRIVIA_CATALAN.medium.sport].map(x => x[0]));
    const cat = [...Array(60)].map(() => g.draw('sport'));
    Host.endGame();
    store.set('bdg-region', 'uk');
    return {
      worldMain: normal.every(q => !uk.has(q.q) && !q.easier),
      worldEasy: easy.every(q => !ukEasy.has(q.q) && q.easier),
      catHasCatalan: cat.some(q => catTexts.has(q.q)) && cat.every(q => !uk.has(q.q)),
    };
  });
  check(game.worldMain, 'Worldwide Triv Purs never asks a British question');
  check(game.worldEasy, '...nor an easier British one, and still marks easier questions as easier');
  check(game.catHasCatalan, 'Catalunya Triv Purs asks Catalan questions too');

  // The setting, in ⚙️ Settings: UK to start with, remembered after a reload, and it fits.
  await tv.click('#hostHeader [data-act=settings]');
  check(await tv.evaluate(() => triviaRegion() === 'uk' && document.querySelector('[data-act=region][data-val=uk]')?.getAttribute('aria-pressed') === 'true'), 'UK to start with');
  await tv.click('[data-act=region][data-val=cat]');
  check(await tv.evaluate(() => triviaRegion() === 'cat' && document.querySelector('[data-act=region][data-val=cat]')?.getAttribute('aria-pressed') === 'true' &&
    document.querySelector('[data-act=region][data-val=cat]').title.includes('adds Catalan ones')), 'pressing Catalunya chooses it, and its tip says what it does');
  check(await tv.evaluate(() => { const t = document.querySelector('.settings-title'); return t.contains(document.querySelector('.regionbox')) && t.getBoundingClientRect().height < 80; }),
    '"Questions for" sits on the Settings title line, adding no height');
  check(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), 'Settings still fits the TV');
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-regions.png` });
  await tv.reload();
  await tv.waitForFunction(() => typeof triviaRegion === 'function');
  check(await tv.evaluate(() => triviaRegion() === 'cat'), 'it is remembered after a reload');
  await tv.evaluate(() => store.set('bdg-region', 'mars'));
  check(await tv.evaluate(() => triviaRegion() === 'uk'), 'a setting it does not know counts as UK');

  await browser.close();
  console.log(failures ? `${failures} failed` : 'All passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
