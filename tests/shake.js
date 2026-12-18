// Checks shake-to-roll across desktop, Android (linear + gravity-only fallback),
// iOS (permission grant / deny), Chrome touch prompt, and both board games.
// Run: python3 -m http.server 8080 (in this folder), then node tests/shake.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const SHOTS = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
async function waitFor(fn, ms = 15000, step = 50) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(step); }
  return false;
}
async function safeClick(page, sel, msg, ms = 5000) {
  const ok = await waitFor(() => page.evaluate(s => {
    const el = document.querySelector(s);
    return !!el && !el.disabled;
  }, sel), ms);
  if (!ok) { check(false, msg || `clickable ${sel} appeared`); return false; }
  await page.click(sel);
  return true;
}

const sendMotion = (page, accel, accelG) => page.evaluate(([a, g]) => {
  window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
    acceleration: a,
    accelerationIncludingGravity: g,
    rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    interval: 16,
  }));
}, [accel, accelG]);

async function shakeLinear(page, { gap = 120, extraSpike = false } = {}) {
  await sendMotion(page, { x: 16, y: 0, z: 0 }, { x: 16, y: 0, z: 9.8 });
  await sleep(gap);
  await sendMotion(page, { x: -16, y: 0, z: 0 }, { x: -16, y: 0, z: 9.8 });
  if (extraSpike) {
    await sleep(gap);
    await sendMotion(page, { x: 18, y: 0, z: 0 }, { x: 18, y: 0, z: 9.8 });
  }
}

async function shakeGravityOnly(page) {
  await sendMotion(page, null, { x: 0, y: 0, z: 9.8 });
  await sleep(20);
  await sendMotion(page, null, { x: 20, y: 0, z: 9.8 });
  await sleep(100);
  await sendMotion(page, null, { x: 0, y: 0, z: 9.8 });
  await sleep(20);
  await sendMotion(page, null, { x: -20, y: 0, z: 9.8 });
}

const mockAndroidInit = `(() => {
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
  if (navigator.permissions?.query) {
    const realQ = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = desc => desc?.name === 'accelerometer'
      ? Promise.resolve({ state: 'granted' })
      : realQ(desc);
  }
})()`;

const mockTouchPromptInit = `(() => {
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
  if (navigator.permissions?.query) {
    const realQ = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = desc => desc?.name === 'accelerometer'
      ? Promise.resolve({ state: 'prompt' })
      : realQ(desc);
  }
  window.DeviceMotionEvent.requestPermission = () => Promise.resolve('granted');
})()`;

const mockIosInit = grantResult => `(() => {
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
  window.__permCalls = 0;
  window.__permSync = false;
  if (navigator.permissions?.query) {
    const realQ = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = desc => desc?.name === 'accelerometer'
      ? Promise.reject(new TypeError('not supported'))
      : realQ(desc);
  }
  window.DeviceMotionEvent.requestPermission = () => {
    window.__permCalls++;
    window.__permSync = window.__inClick === true;
    return Promise.resolve(${JSON.stringify(grantResult)});
  };
  document.addEventListener('click', () => { window.__inClick = true; setTimeout(() => { window.__inClick = false; }, 0); }, true);
})()`;

(async () => {
  const browser = await chromium.launch();

  // ==================== Part 1: Snakes & Questions ====================
  const ctx1 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx1.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
  const newPage = async (ctx, vp, initScript) => {
    const p = await ctx.newPage();
    if (vp) await p.setViewportSize(vp);
    if (initScript) await p.addInitScript(initScript);
    p.on('dialog', d => d.accept());
    p.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

  const tv = await newPage(ctx1);
  await tv.goto(`${BASE}?host&local&code=SHAK`);
  await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready'));

  const joinPhone = async (ctx, name, vp, initScript) => {
    const p = await newPage(ctx, vp || { width: 390, height: 760 }, initScript);
    await p.goto(`${BASE}?join=SHAK&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    return p;
  };

  const droid = await joinPhone(ctx1, 'Droid', null, mockAndroidInit);
  const desk = await joinPhone(ctx1, 'Desk'); // no touch / no sensor -> desktop stays 'none'
  const grav = await joinPhone(ctx1, 'Grav', null, mockAndroidInit);
  const iosOk = await joinPhone(ctx1, 'IosOk', null, mockIosInit('granted'));
  const iosNo = await joinPhone(ctx1, 'IosNo', null, mockIosInit('denied'));

  check(await waitFor(() => tv.evaluate(() => Host.activePlayers().length === 5)), '5 test players join');
  const G = (fn, arg) => tv.evaluate(fn, arg);
  const pid = n => G(n => Host.players.find(p => p.name === n).pid, n);
  const droidId = await pid('Droid');
  const iosOkId = await pid('IosOk');

  await tv.click('[data-act=startGame][data-val=snakes-quick]');
  await tv.click('[data-act=rulesReady]');
  check(await waitFor(() => G(() => Host.game?.phase === 'intro' || Host.game?.phase === 'roll')), 'Snakes starts');

  // Probe during intro/roll on Android phones once Shake has checked permission.
  await waitFor(() => droid.evaluate(() => !!Player.view?.dice3d && Shake.permission === 'granted'));
  await waitFor(() => grav.evaluate(() => !!Player.view?.dice3d && Shake.permission === 'granted'));
  await sendMotion(droid, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 9.8 });
  await sendMotion(grav, null, { x: 0, y: 0, z: 9.8 });

  check(await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[0].pid)), "it's Droid's turn first");
  check(await waitFor(() => droid.evaluate(() => /Shake or tap to roll/.test(document.body.innerText) && !!document.querySelector('[data-shake="off"]'))),
    'Android phone shows "Shake or tap to roll" and Turn off button');
  await shot(droid, 'shake-android-roll');

  // Wait for 3D dice on Droid to be ready & idle, then test jostle + false-positive guards.
  check(await waitFor(() => droid.evaluate(() => Dice3D.ready && Dice3D.showing() && !!Dice3D.roll_?.idle), 20000),
    '3D dice loads and idles on Droid');

  // 1. Deterministic 400ms grace period check inside a single evaluate call.
  const withinGrace = await droid.evaluate(() => new Promise(resolve => {
    Shake.disarm();
    Shake.arm();
    const fire = x => window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
      acceleration: { x, y: 0, z: 0 },
      accelerationIncludingGravity: { x, y: 0, z: 9.8 },
      interval: 16,
    }));
    fire(16);
    setTimeout(() => fire(-16), 110);
    setTimeout(() => resolve(Date.now() < Shake.armedAt), 140);
  }));
  check(withinGrace && await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 0),
    'shaking during the 400ms grace period does not roll');

  // Wait past ARM_MS.
  await sleep(450);

  // 2. Single impact spike does not roll, and shows .shaking pulse.
  await sendMotion(droid, { x: 18, y: 0, z: 0 }, { x: 18, y: 0, z: 9.8 });
  check(await droid.evaluate(() => !!document.querySelector('.rollbtn.shaking')), 'single impact pulses the roll button (.shaking)');
  check(await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 0), 'single impact spike alone does not roll');
  await sleep(800); // let the single peak expire past WINDOW (700ms)

  // 3. Gentle motion nudges 3D dice (jostle) without rolling.
  await sendMotion(droid, { x: 5, y: 2, z: 1 }, { x: 5, y: 2, z: 10.8 });
  check(await droid.evaluate(() => !!Dice3D.roll_?.j && Dice3D.roll_.j.energy > 0), 'gentle motion nudges the 3D dice via Dice3D.jostle');
  check(await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 0), 'gentle motion does not roll');

  // 4. Shaking on another player's phone while it is Droid's turn does not roll.
  await shakeLinear(grav);
  await sleep(100);
  check(await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 0), "shaking on another player's phone does not roll");

  // 5. Real 2-peak shake rolls exactly once (nextDice = [5]: plain square 6 -> moves automatically to Desk).
  await G(() => { Host.game.nextDice = [5]; });
  await shakeLinear(droid, { gap: 120, extraSpike: true });
  check(await waitFor(() => G(() => Host.game.rollNo === 1 && Host.game.phase !== 'roll')), 'Android 2-peak shake rolls the dice once');
  await sleep(200);
  check(await G(() => Host.game.rollNo === 1), 'extra trailing spike does not double-roll');

  // 6. Desktop (Desk) turn: no sensor -> uiMode() === 'none', "Tap to roll", no shake button; tapping rolls.
  check(await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[1].pid), 8000), "advances to Desk's turn");
  check(await waitFor(() => desk.evaluate(() => {
    const lbl = document.querySelector('[data-roll-label]')?.textContent || '';
    const bar = document.querySelector('#shakeBar');
    return Shake.uiMode() === 'none' && /Tap to roll/.test(lbl) && !/Shake/.test(lbl) && (!bar || bar.innerHTML.trim() === '');
  })), 'desktop without motion sensor shows "Tap to roll" and no shake button');
  await G(() => { Host.game.nextDice = [5]; });
  await safeClick(desk, '[data-roll]', "Desk's roll button appeared");

  // 7. Gravity-only Android (Grav): ignores resting sample, rolls on 2 gravity-delta spikes.
  check(await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[2].pid), 8000), "advances to Grav's turn");
  await sleep(450);
  await sendMotion(grav, null, { x: 0, y: 0, z: 9.8 });
  await sleep(50);
  check(await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 2), 'gravity-only first resting sample does not falsely trigger');
  await G(() => { Host.game.nextDice = [5]; });
  await shakeGravityOnly(grav);
  check(await waitFor(() => G(() => Host.game.rollNo === 3 && Host.game.phase !== 'roll')), 'gravity-only high-pass fallback rolls on 2-peak shake');

  // 8. iOS granted (IosOk): Turn on shake button, shakes ignored before granting, synchronous requestPermission.
  check(await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[3].pid), 8000), "advances to IosOk's turn");
  check(await waitFor(() => iosOk.evaluate(() => /Tap to roll/.test(document.querySelector('[data-roll-label]')?.textContent || '') && !!document.querySelector('[data-shake="on"]'))),
    'iOS before permission shows "Tap to roll" and "Turn on shake to roll"');
  await shot(iosOk, 'shake-ios-prompt');
  await sleep(450);
  await shakeLinear(iosOk);
  await sleep(100);
  check(await G(() => Host.game.phase === 'roll' && Host.game.rollNo === 3), 'iOS shake before permission is ignored');
  await safeClick(iosOk, '[data-shake="on"]', 'iOS Turn on shake button appeared');
  check(await waitFor(() => iosOk.evaluate(() => window.__permSync && window.__permCalls === 1 && /Shake or tap to roll/.test(document.querySelector('[data-roll-label]')?.textContent || '') && !!document.querySelector('[data-shake="off"]'))),
    'iOS tapping Turn on calls requestPermission() synchronously and enables shake UI');
  await sleep(250);
  await G(() => { Host.game.nextDice = [5]; });
  await shakeLinear(iosOk);
  check(await waitFor(() => G(() => Host.game.rollNo === 4 && Host.game.phase !== 'roll')), 'iOS shakes to roll immediately after granting');

  // 9. iOS denied (IosNo): polite denied message, no enable button, tap still rolls.
  check(await waitFor(() => G(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[4].pid), 8000), "advances to IosNo's turn");
  await safeClick(iosNo, '[data-shake="on"]', 'IosNo Turn on shake button appeared');
  check(await waitFor(() => iosNo.evaluate(() => !!document.querySelector('.shake-denied') && !document.querySelector('[data-shake]'))),
    'iOS denied shows polite note and hides enable button');
  await G(() => { Host.game.nextDice = [5]; });
  await safeClick(iosNo, '[data-roll]', "IosNo's roll button appeared");
  check(await waitFor(() => G(() => Host.game.rollNo === 5 && Host.game.phase !== 'roll')), 'iOS denied player can still tap to roll');

  // 10. iOS next turn stays enabled without re-prompting.
  await waitFor(() => G(() => Host.game.phase === 'roll'), 8000);
  await G(id => Host.game.startTurn(id), iosOkId);
  check(await waitFor(() => iosOk.evaluate(() => window.__permCalls === 1 && /Shake or tap to roll/.test(document.querySelector('[data-roll-label]')?.textContent || ''))),
    'iOS stays enabled on later turns without calling requestPermission again');

  // 11. Turn off / Turn on preference toggle on Droid.
  await G(id => Host.game.startTurn(id), droidId);
  await safeClick(droid, '[data-shake="off"]', 'Droid Turn off button appeared');
  check(await waitFor(() => droid.evaluate(() => /Tap to roll/.test(document.querySelector('[data-roll-label]')?.textContent || '') && !!document.querySelector('[data-shake="on"]'))),
    'tapping Turn off switches UI back to Tap to roll');
  await sleep(450);
  await shakeLinear(droid);
  await sleep(100);
  check(await G(id => Host.game.phase === 'roll' && Host.game.turnPid === id, droidId), 'shakes are ignored while turned off');
  await safeClick(droid, '[data-shake="on"]', 'Droid Turn on button appeared');
  check(await waitFor(() => droid.evaluate(() => /Shake or tap to roll/.test(document.querySelector('[data-roll-label]')?.textContent || '') && !!document.querySelector('[data-shake="off"]'))),
    'tapping Turn on re-enables shake');
  await sleep(250);
  await shakeLinear(droid);
  check(await waitFor(() => G(() => Host.game.rollNo === 6 && Host.game.phase !== 'roll')), 'shaking works again after turning back on');

  await ctx1.close();

  // ==================== Part 2: Trivial Pursuit Board Game (CakeBoard) ====================
  const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx2.addInitScript(() => { localStorage.setItem('bdg-speech', '"off"'); });
  const tv2 = await newPage(ctx2);
  await tv2.goto(`${BASE}?host&local&code=CKSH`);
  await waitFor(() => tv2.evaluate(() => Host.netStatus === 'ready'));

  const joinCake = async (name, vp, initScript) => {
    const p = await newPage(ctx2, vp, initScript);
    await p.goto(`${BASE}?join=CKSH&local`);
    await p.fill('#nameIn', name);
    await p.click('.pbig[type=submit]');
    return p;
  };
  const gran = await joinCake('Gran', { width: 390, height: 760 }, mockAndroidInit);
  const ben = await joinCake('Ben', { width: 375, height: 667 }, mockAndroidInit); // iPhone SE size
  const promptPhone = await joinCake('Prompt', { width: 390, height: 760 }, mockTouchPromptInit);
  check(await waitFor(() => tv2.evaluate(() => Host.activePlayers().length === 3)), 'CakeBoard: 3 players join');

  const G2 = (fn, arg) => tv2.evaluate(fn, arg);
  await tv2.click('[data-act=startGame][data-val=cake-quick]');
  await tv2.click('[data-act=rulesReady]');
  await waitFor(() => G2(() => Host.game?.phase === 'intro' || Host.game?.phase === 'roll'));
  await waitFor(() => gran.evaluate(() => !!Player.view?.dice3d && Shake.permission === 'granted'));
  await waitFor(() => ben.evaluate(() => !!Player.view?.dice3d && Shake.permission === 'granted'));
  await sendMotion(gran, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 9.8 });
  await sendMotion(ben, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 9.8 });

  check(await waitFor(() => G2(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[0].pid)), "CakeBoard: Gran's turn");
  check(await waitFor(() => gran.evaluate(() => /Shake or tap to roll/.test(document.body.innerText) && !!document.querySelector('.pslices') && !!document.querySelector('#shakeBar'))),
    'CakeBoard roll screen shows shake UI and cake slices');
  check(await gran.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2),
    'CakeBoard roll screen fits on 390x760 phone without scrolling');
  await shot(gran, 'shake-cake-390');

  await sleep(450);
  await G2(() => { Host.game.nextDice = [6]; });
  await shakeLinear(gran);
  check(await waitFor(() => G2(() => Host.game.rollNo === 1 && Host.game.phase === 'choose')), 'CakeBoard: Gran shakes to roll');
  await safeClick(gran, '[data-opt="0"]', "Gran's square choice appeared");
  check(await waitFor(() => G2(() => Host.game.phase === 'question'), 8000), 'CakeBoard: Gran lands on a question');
  await G2(() => Host.onAction(HOST_ACTOR, 'judge', 'wrong'));

  check(await waitFor(() => G2(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[1].pid), 12000), "CakeBoard: advances to Ben's turn");
  check(await waitFor(() => ben.evaluate(() => /Shake or tap to roll/.test(document.body.innerText) && !!document.querySelector('.pslices') && !!document.querySelector('#shakeBar'))),
    'CakeBoard: Ben (375x667 iPhone SE) shows shake UI');
  check(await ben.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2),
    'CakeBoard roll screen fits on 375x667 iPhone SE without scrolling');
  await shot(ben, 'shake-cake-se');

  await sleep(450);
  await G2(() => { Host.game.nextDice = [6]; });
  await shakeLinear(ben);
  check(await waitFor(() => G2(() => Host.game.rollNo === 2 && Host.game.phase === 'choose')), 'CakeBoard: Ben shakes to roll');
  await safeClick(ben, '[data-opt="0"]', "Ben's square choice appeared");
  check(await waitFor(() => G2(() => Host.game.phase === 'question'), 8000), 'CakeBoard: Ben lands on a question');
  await G2(() => Host.onAction(HOST_ACTOR, 'judge', 'wrong'));

  // Chrome touch phone whose accelerometer permission is 'prompt' (e.g. Playwright 1.63):
  check(await waitFor(() => G2(() => Host.game.phase === 'roll' && Host.game.turnPid === Host.players[2].pid), 12000), "CakeBoard: advances to Prompt's turn");
  check(await waitFor(() => promptPhone.evaluate(() => Shake.permission === 'prompt' && Shake.uiMode() === 'enable' && !!document.querySelector('[data-shake="on"]'))),
    'touch phone with prompt accelerometer permission offers Turn on shake to roll');
  await safeClick(promptPhone, '[data-shake="on"]', 'Prompt Turn on shake button appeared');
  check(await waitFor(() => promptPhone.evaluate(() => Shake.permission === 'granted' && Shake.uiMode() === 'on' && !!document.querySelector('[data-shake="off"]'))),
    'tapping Turn on shake enables shake UI on prompt touch phone');

  await ctx2.close();
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
