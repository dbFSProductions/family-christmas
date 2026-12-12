// Checks that every ?v= number on the files in index.html and 3d-test.html matches
// APP_VERSION in js/common.js, so a new version is never served with old cached files.
// Run: node tests/versions.js (no web server or browser needed)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

const common = fs.readFileSync(path.join(root, 'js/common.js'), 'utf8');
const m = common.match(/const APP_VERSION = 'v(\d+)\b/);
check(!!m, 'APP_VERSION in js/common.js has a version number');
const want = m ? m[1] : '?';
for (const file of ['index.html', '3d-test.html']) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const found = [...html.matchAll(/(?:src|href)="([^"]+)\?v=(\d+)"/g)];
  const wrong = found.filter(f => f[2] !== want).map(f => `${f[1]}?v=${f[2]}`);
  check(found.length > 0, `${file} loads versioned files`);
  check(!wrong.length, `${file}: every ?v= is ${want}, as APP_VERSION${wrong.length ? ' (not: ' + wrong.join(', ') + ')' : ''}`);
}
console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
