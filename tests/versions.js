// The version number is put in by GitHub when a change is merged (tools/stamp-version.js,
// run by .github/workflows/publish.yml), so the code always says "dev". This checks:
//  - js/common.js has APP_VERSION = 'dev', and every ?v= in index.html and 3d-test.html is
//    ?v=dev (a pull request that puts a number back in would clash with every other one);
//  - stamping a copy of the site gives one number everywhere, with no "dev" left over,
//    so a new version is never served with old cached files.
// Run: node tests/versions.js (no web server or browser needed)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stamp, dateLabel } = require('../tools/stamp-version.js');
const root = path.join(__dirname, '..');
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };
const links = html => [...html.matchAll(/(?:src|href)="([^"]+)\?v=([^"]+)"/g)];

const common = fs.readFileSync(path.join(root, 'js/common.js'), 'utf8');
check(/const APP_VERSION = 'dev';/.test(common), "js/common.js says APP_VERSION = 'dev' (GitHub puts the number in when publishing)");
for (const file of ['index.html', '3d-test.html']) {
  const found = links(fs.readFileSync(path.join(root, file), 'utf8'));
  const wrong = found.filter(f => f[2] !== 'dev').map(f => `${f[1]}?v=${f[2]}`);
  check(found.length > 0, `${file} loads versioned files`);
  check(!wrong.length, `${file}: every ?v= is ?v=dev${wrong.length ? ' (not: ' + wrong.join(', ') + ')' : ''}`);
}

// Stamp a copy, as the Publish workflow does.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
for (const f of ['js/common.js', 'index.html', '3d-test.html']) {
  fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
  fs.copyFileSync(path.join(root, f), path.join(tmp, f));
}
const when = new Date('2026-12-15T23:30:00Z');
let n = 0;
try { n = stamp(tmp, 123, when); } catch (e) { check(false, `stamping a copy works (${e.message})`); }
const out = f => fs.readFileSync(path.join(tmp, f), 'utf8');
check(out('js/common.js').includes("const APP_VERSION = 'v123 · 15 Dec 2026';"), "stamped: APP_VERSION = 'v123 · 15 Dec 2026'");
for (const file of ['index.html', '3d-test.html']) {
  const found = links(out(file));
  check(found.length > 0 && found.every(f => f[2] === '123'), `stamped: every ?v= in ${file} is 123`);
}
check(n === links(fs.readFileSync(path.join(root, 'index.html'), 'utf8')).length + 1, `stamped: all ${n} ?v= links changed`);
check(!/\?v=dev"|APP_VERSION = 'dev'/.test(out('js/common.js') + out('index.html') + out('3d-test.html')), 'stamped: no "dev" left anywhere');
check(dateLabel(new Date('2026-06-30T23:30:00Z')) === '1 Jul 2026', 'the date is UK time (half eleven at night UTC in June is already the 1st in the UK)');
let refused = false;
try { stamp(tmp, 124, when); } catch { refused = true; }
check(refused, 'stamping an already-stamped copy again is refused (nothing to stamp)');
for (const bad of [0, -1, 1.5, NaN]) {
  let threw = false;
  try { stamp(tmp, bad); } catch { threw = true; }
  check(threw, `a version of ${bad} is refused`);
}
fs.rmSync(tmp, { recursive: true, force: true });

console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
