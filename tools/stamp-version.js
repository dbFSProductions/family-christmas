// Puts the real version number into the game just before GitHub publishes it.
//
// In the code, the version is always the placeholder "dev" (APP_VERSION = 'dev' in
// js/common.js, and ?v=dev on the files in index.html and 3d-test.html), so pull
// requests never change those lines and never clash over them. When a change is
// merged, the "Publish" workflow (.github/workflows/publish.yml) runs this on a copy
// of the site with the next number, then publishes that copy.
//
// Run: node tools/stamp-version.js <number> [folder]   (folder: the site; default: here)
// It changes the files in place, so only run it on a copy (or undo it with git).
const fs = require('fs');
const path = require('path');

const PLACEHOLDER = 'dev';
const FILES = ['js/common.js', 'index.html', '3d-test.html'];

/* "15 Dec 2026", as the label on the TV shows it (UK time). */
function dateLabel(now = new Date()) {
  return now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }).replace(/Sept/, 'Sep');
}

/* Stamp the site in `root` with version n. Returns how many ?v= it changed. */
function stamp(root, n, now = new Date()) {
  if (!Number.isInteger(n) || n < 1) throw new Error(`The version must be a whole number above 0 (got ${n}).`);
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const write = (f, s) => fs.writeFileSync(path.join(root, f), s);

  const common = read('js/common.js');
  const line = /const APP_VERSION = 'dev';/;
  if (!line.test(common)) throw new Error(`js/common.js doesn't have "const APP_VERSION = '${PLACEHOLDER}';" to stamp.`);
  write('js/common.js', common.replace(line, `const APP_VERSION = 'v${n} · ${dateLabel(now)}';`));

  let count = 0;
  for (const f of FILES.slice(1)) {
    const html = read(f);
    const out = html.replace(/\?v=dev"/g, () => { count++; return `?v=${n}"`; });
    write(f, out);
  }
  if (!count) throw new Error('No ?v=dev found in index.html or 3d-test.html.');
  return count;
}

module.exports = { stamp, dateLabel, PLACEHOLDER, FILES };

if (require.main === module) {
  const n = Number(process.argv[2]);
  const root = path.resolve(process.argv[3] || '.');
  try {
    const count = stamp(root, n);
    console.log(`Stamped v${n} (${dateLabel()}) on APP_VERSION and ${count} ?v= links.`);
  } catch (e) {
    console.error(`Couldn't stamp the version: ${e.message}`);
    process.exit(1);
  }
}
