// End-to-end check of joining, removing, codes and game flow over real PeerJS.
// How to run it: see the bottom of TESTING.md.
const { chromium } = require('playwright');
const BASE = 'http://localhost:8080/index.html';
const PS = '&peerserver=127.0.0.1:9000';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

const speechStub = () => {
  window.__said = [];
  // Each utterance "finishes" shortly after it starts, as real speech would, so queued lines carry on.
  const fake = { speak(u) { window.__said.push(u.text); setTimeout(() => u.onend?.(), 30); }, cancel() {}, getVoices() { return []; }, onvoiceschanged: null };
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
};

async function newPage(browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(speechStub);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); failures++; });
  return page;
}

async function waitFor(fn, ms = 20000, step = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(step); }
  return false;
}

async function joinAs(page, name, code) {
  await page.goto(`${BASE}?join=${code}${PS}`);
  await page.fill('#nameIn', name);
  await page.click('.pbig[type=submit]');
}

const hostPlayers = host => host.evaluate(() => Host.players.map(p => `${p.name}:${p.connected ? 'on' : 'off'}`).join(','));

(async () => {
  const browser = await chromium.launch();
  const tv = await newPage(browser);
  await tv.goto(`${BASE}?host${PS}`);
  check(await waitFor(() => tv.evaluate(() => Host.netStatus === 'ready')), 'TV goes online');
  const code = await tv.evaluate(() => Host.code);

  const gran = await newPage(browser);
  const ben = await newPage(browser);
  await joinAs(gran, 'Gran', code);
  await joinAs(ben, 'Ben', code);
  check(await waitFor(async () => (await hostPlayers(tv)) === 'Gran:on,Ben:on'), 'two phones join over PeerJS: ' + await hostPlayers(tv));

  /* 1. Remove sticks */
  const granPid = await gran.evaluate(() => Player.pid);
  await tv.click(`[data-act=remove][data-val="${granPid}"]`);
  check(await waitFor(() => gran.evaluate(() => document.body.innerText.includes('You were removed'))), 'removed phone shows "removed" screen');
  await sleep(17000); // several ping cycles + the 15s reconnect check
  check((await hostPlayers(tv)) === 'Ben:on', 'removed player stays removed after 17s: ' + await hostPlayers(tv));
  check(await gran.evaluate(() => document.body.innerText.includes('You were removed')), 'removed phone still on "removed" screen');
  await gran.click('[data-btn="0"]'); // Join again
  check(await waitFor(async () => (await hostPlayers(tv)).includes('Gran:on')), '"Join again" brings them back: ' + await hostPlayers(tv));

  /* 2. Change name or code stops the old connection */
  const lost = await newPage(browser);
  await joinAs(lost, 'Lost', 'ZZZZ');
  check(await waitFor(() => lost.evaluate(() => document.body.innerText.includes("Can't find that game"))), 'wrong code shows "Can\'t find that game"');
  await lost.click('[data-btn="0"]'); // Change name or code
  await lost.fill('#nameIn', 'Typing slowly');
  await sleep(12000);
  check(await lost.evaluate(() => !!document.querySelector('#nameIn') && document.querySelector('#nameIn').value === 'Typing slowly'),
    'join form is left alone for 12s after "Change name or code"');
  await lost.fill('#codeIn', code);
  await lost.click('.pbig[type=submit]');
  check(await waitFor(async () => (await hostPlayers(tv)).includes('Typing slowly:on')), 'can then join with the right code');
  await lost.evaluate(() => Player.leave());
  await tv.evaluate(pid => Host.removePlayer(pid), await lost.evaluate(() => Player.pid));

  /* 4a. Next guard: a phone can't skip the reveal for 3s */
  await tv.click('[data-act=startGame][data-val=trivia-quick]');
  await waitFor(() => tv.evaluate(() => Host.game?.phase === 'pick'));
  await tv.click('[data-act=pickCat][data-val=random]');
  await waitFor(() => tv.evaluate(() => Host.game?.phase === 'question'));
  for (const p of [gran, ben]) await waitFor(() => p.evaluate(() => !!document.querySelector('[data-opt="0"]')));
  await gran.click('[data-opt="0"]');
  await ben.click('[data-opt="1"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'reveal')), 'question auto-reveals when everyone has answered');
  await waitFor(() => gran.evaluate(() => !!document.querySelector('[data-btn="0"]')), 3000, 50);
  await gran.click('[data-btn="0"]'); // Next, immediately
  await sleep(500);
  check(await tv.evaluate(() => Host.game.phase === 'reveal'), 'phone "Next" straight after reveal is ignored');
  await sleep(3000);
  await gran.click('[data-btn="0"]');
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'pick')), 'phone "Next" works after 3s');

  /* 4b. Leaving mid-reveal-countdown: no speech or reveal in the lobby */
  await tv.evaluate(() => Host.onAction(HOST_ACTOR, 'pickCat', 'random'));
  await waitFor(() => tv.evaluate(() => Host.game.phase === 'question'));
  for (const p of [gran, ben]) await waitFor(() => p.evaluate(() => !!document.querySelector('[data-opt="0"]')));
  await gran.click('[data-opt="0"]');
  await ben.click('[data-opt="0"]');
  await waitFor(() => tv.evaluate(() => Object.keys(Host.game.answers).length === 2), 3000, 50);
  await tv.click('[data-act=menu]'); // within the 1.2s countdown
  await tv.click('#dialog .btn.primary'); // "Stop the game?" 
  await tv.evaluate(() => { window.__said = []; });
  await sleep(2000);
  check(await tv.evaluate(() => !Host.game && window.__said.length === 0), 'leaving a quiz during the reveal countdown says nothing: ' + JSON.stringify(await tv.evaluate(() => window.__said)));

  /* 5. Long speech is split up */
  await tv.click('#hostHeader [data-act=settings]'); // the voice settings are behind ⚙️ Settings
  await tv.click('[data-act=speech][data-val=all]');
  await tv.click('#hostHeader [data-act=settings]'); // ✓ Done: back to the games
  await tv.click('[data-act=startGame][data-val=bluff-5]');
  for (const p of [gran, ben]) { await waitFor(() => p.evaluate(() => !!document.querySelector('[data-helper="0"]'))); await p.click('[data-helper="0"]'); }
  check(await waitFor(() => tv.evaluate(() => Host.game.phase === 'vote')), 'bluff moves to voting');
  await waitFor(() => tv.evaluate(() => window.__said.some(s => /Vote now/.test(s))), 10000);
  const said = await tv.evaluate(() => window.__said.slice(-12));
  check(said.length >= 5 && said.every(s => s.length < 200), `Bluff options read as ${said.length} short pieces, longest ${Math.max(...said.map(s => s.length))} chars`);
  await tv.evaluate(() => Host.endGame());

  /* 3. "New code" while the old code is stuck retrying */
  const tv2 = await newPage(browser);
  await tv2.goto(`${BASE}?host&code=${code}${PS}`); // same code as the live TV → code-busy
  check(await waitFor(() => tv2.evaluate(() => Host.net.idTakenTries() > 3), 30000), 'second TV with a taken code keeps retrying');
  await tv2.click('[data-act=newcode]');
  await tv2.click('#dialog .btn.primary'); // "Make a new join code?" (an in-page box, not the browser's)
  check(await waitFor(() => tv2.evaluate(() => Host.netStatus === 'ready')), 'after "New code" the TV goes online');
  const statuses = [];
  for (let i = 0; i < 16; i++) { statuses.push(await tv2.evaluate(() => Host.netStatus)); await sleep(500); }
  check(statuses.every(s => s === 'ready'), 'and stays online (old code does not come back): ' + [...new Set(statuses)].join(','));

  /* 6. A phone whose link to the PeerJS server hangs (opens, then never answers, as after
     a locked screen or a Wi-Fi change) still gets in once the network is fine again. */
  const tv2code = await tv2.evaluate(() => Host.code);
  const hung = await newPage(browser);
  let hangSockets = true;
  await hung.routeWebSocket(/:9000\//, ws => { if (!hangSockets) ws.connectToServer(); });
  await joinAs(hung, 'Hal', tv2code);
  await sleep(12000);
  hangSockets = false; // later links work; the one that hung stays hung
  const halIn = () => tv2.evaluate(() => Host.players.some(p => p.name === 'Hal' && p.connected));
  check(await waitFor(halIn, 30000), 'phone gets in after its link to the server hung');

  /* 7. A phone waiting on "Can't find that game" whose link to the server goes silent
     (it looks open but nothing gets through) still gets in when the TV turns up. */
  const quiet = await newPage(browser);
  const links = [];
  await quiet.routeWebSocket(/:9000\//, ws => {
    const link = { silent: false };
    links.push(link);
    const srv = ws.connectToServer();
    ws.onMessage(m => { if (!link.silent) srv.send(m); });
    srv.onMessage(m => { if (!link.silent) ws.send(m); });
  });
  const lateCode = 'QZ' + String.fromCharCode(65 + Math.floor(Math.random() * 26), 65 + Math.floor(Math.random() * 26));
  await joinAs(quiet, 'Quin', lateCode);
  check(await waitFor(() => quiet.evaluate(() => document.body.innerText.includes("Can't find that game"))), 'phone with a code no TV has yet shows "Can\'t find that game"');
  links.forEach(l => { l.silent = true; }); // this link goes silent; new ones work
  await sleep(3000);
  const tv3 = await newPage(browser);
  await tv3.goto(`${BASE}?host&code=${lateCode}${PS}`);
  check(await waitFor(() => tv3.evaluate(() => Host.netStatus === 'ready')), 'the late TV goes online');
  const quinIn = () => tv3.evaluate(() => Host.players.some(p => p.name === 'Quin' && p.connected));
  check(await waitFor(quinIn, 40000), 'phone gets in after its link to the server went silent');

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASSED');
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
