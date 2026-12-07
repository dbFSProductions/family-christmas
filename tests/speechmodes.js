// Regression checks for the "Rules & scores" speech mode (js/common.js and the games).
// Automatic question content stays quiet in that mode; the TV's Read again still works.
// Run: python3 -m http.server 8080 (in this folder), then node tests/speechmodes.js
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  await page.goto(`${BASE}?host&local&code=MODE`);
  await page.waitForFunction(() => typeof Speech !== 'undefined' && typeof BluffGame !== 'undefined' && typeof TriviaGame !== 'undefined' && typeof MusicQuizGame !== 'undefined');

  const out = await page.evaluate(() => {
    const origSay = Speech.say;
    let calls = [];
    Speech.say = (...args) => calls.push(args);
    const reset = () => { calls = []; };
    const res = {};

    // The helper: automatic question reading is off in Rules & scores, but force works.
    Speech.mode = 'rules';
    reset();
    Speech.question('A question?', ['One', 'Two'], null, false);
    res.helperAuto = calls.length;
    reset();
    Speech.question('A question?', ['One', 'Two'], null, true);
    res.helperForce = calls.length === 1 && calls[0][0] === 'A question?' && calls[0][1]?.force === true;

    // Bluff: the word and options are question content, so they stay quiet; Read again forces.
    const bluff = Object.create(BluffGame.prototype);
    bluff.round = 0;
    bluff.deck = [{ w: 'gobbledygook' }];
    bluff.h = { update() {} };
    bluff.word = bluff.deck[0];
    reset();
    bluff.startRound();
    res.bluffStart = calls.length === 1 && Array.isArray(calls[0][0]) && calls[0][0][0] === 'Word 1.' && !calls[0][0].includes('gobbledygook.') && calls[0][0].includes('What does it mean?');
    bluff.options = [{ text: 'a nonsense word' }, { text: 'a kind of soup' }];
    reset();
    bluff.readOptions();
    res.bluffOptions = calls.length === 0;
    reset();
    Speech.mode = 'question';
    bluff.readOptions();
    res.bluffOptionsQuestionMode = calls.length === 1 && /Number 1/.test(calls[0][0]);

    // Triv Purs: automatic reading is off in Rules & scores; Read again forces the question.
    const trivia = Object.create(TriviaGame.prototype);
    trivia.phase = 'question';
    trivia.q = { cat: 'geo', q: 'What is the capital of Iceland?', opts: ['Reykjavik', 'Nuuk', 'Oslo', 'Riga'] };
    Speech.mode = 'rules';
    reset();
    trivia.readQuestion(false);
    res.triviaAuto = calls.length === 0;
    reset();
    trivia.readQuestion(true);
    res.triviaReread = calls.length === 1 && /What is the capital of Iceland\?/.test(calls[0][0]) && calls[0][1]?.force === true;

    // Music Quiz: same.
    const quiz = Object.create(MusicQuizGame.prototype);
    quiz.phase = 'question';
    quiz.round = 0;
    quiz.q = { q: 'Who sang it?', opts: ['A', 'B', 'C', 'D'] };
    reset();
    quiz.read(false);
    res.quizAuto = calls.length === 0;
    reset();
    quiz.read(true);
    res.quizReread = calls.length === 1 && /Who sang it\?/.test(calls[0][0]) && calls[0][1]?.force === true;

    Speech.say = origSay;
    return res;
  });

  check(out.helperAuto === 0, 'Rules & scores: Speech.question stays quiet by default');
  check(out.helperForce, 'Speech.question(force) reads the question and asks Speech.say to force it');
  check(out.bluffStart, 'Bluff leaves the word itself off the TV in Rules & scores');
  check(out.bluffOptions, 'Bluff does not read the options in Rules & scores');
  check(out.bluffOptionsQuestionMode, 'Bluff still reads the options in Questions mode');
  check(out.triviaAuto, 'Triv Purs stays quiet in Rules & scores');
  check(out.triviaReread, 'Triv Purs Read again forces the question in Rules & scores');
  check(out.quizAuto, 'Music Quiz stays quiet in Rules & scores');
  check(out.quizReread, 'Music Quiz Read again forces the question in Rules & scores');

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });