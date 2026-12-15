// Checks tools/merge-main.js, which brings main into a pull request's branch after
// each merge (the "Update pull requests" workflow), on a throwaway git repository:
// nothing to do, a clean merge, clashes that are only version numbers, real
// clashes, and clashes in the workflows or instruction files (left for Finbar).
// Run: node tests/merge-main.js (needs git; no web server or browser)
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tool = path.join(__dirname, '..', 'tools', 'merge-main.js');
const { settleVersions } = require(tool);

let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-main-'));
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const commit = msg => { git('add', '-A'); git('commit', '-q', '-m', msg); };
const run = () => JSON.parse(execFileSync('node', [tool, 'main'], { cwd: dir, encoding: 'utf8' }));

const common = v => `// helpers\nconst APP_VERSION = '${v}';\nconst x = 1;\n`;
const html = v => `<html>\n<script src="js/common.js?v=${v}"></script>\n<p>Hello</p>\n<script src="js/host.js?v=${v}"></script>\n</html>\n`;
const host = word => `function greet() {\n  return '${word}';\n}\n// more\n// more\n// more\n// more\nfunction other() { return 1; }\n`;

try {
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('js/common.js', common('v79 · 14 Dec 2026'));
  write('index.html', html('79'));
  write('js/host.js', host('Hello'));
  write('AGENTS.md', '# Rules\n- one\n');
  write('GEMINI.md', '# Gemini\n- one\n');
  write('js/old.js', 'const OLD = 1;\n');
  fs.mkdirSync(path.join(dir, 'icons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'icons/icon.png'), Buffer.from([137, 80, 78, 71, 0, 0, 0]));
  commit('start');

  // A pull request that only adds a file: already has main, then main moves on.
  git('checkout', '-q', '-b', 'pr-uptodate');
  write('data/new.js', 'const NEW = 1;\n');
  commit('add a file');
  check(run().status === 'up-to-date', 'a branch that already has all of main: "up-to-date", nothing to do');
  git('checkout', '-q', 'main');

  // A branch that bumped the version by hand, while main still has hand-typed numbers.
  git('checkout', '-q', '-b', 'pr-old');
  write('js/common.js', common('v80 · 15 Dec 2026'));
  write('index.html', html('80'));
  commit('bump to v80');
  git('checkout', '-q', 'main');
  git('checkout', '-q', '-b', 'main-old');
  write('js/common.js', common('v80 · 15 Dec 2026'));
  write('index.html', html('80').replace('Hello', 'Hello again'));
  write('js/common.js', common('v81 · 15 Dec 2026'));
  write('index.html', html('81'));
  commit('another PR merged as v81');
  git('checkout', '-q', 'pr-old');
  let old = JSON.parse(execFileSync('node', [tool, 'main-old'], { cwd: dir, encoding: 'utf8' }));
  check(old.status === 'old-versions', `while main still has typed version numbers, a version clash is left for a person ("old-versions"; got ${old.status})`);
  check(!fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD')) && read('js/common.js') === common('v80 · 15 Dec 2026'), "... the merge is undone, so the change isn't published under main's old number");
  git('checkout', '-q', 'main');

  // Pull requests made before main moved on.
  git('checkout', '-q', '-b', 'pr-clean');
  write('data/other.js', 'const OTHER = 1;\n');
  commit('another file');
  git('checkout', '-q', 'main');

  git('checkout', '-q', '-b', 'pr-version');          // a game change that bumped the version by hand
  write('js/common.js', common('v80 · 15 Dec 2026'));
  write('index.html', html('80'));
  write('js/host.js', host('Hello').replace('return 1;', 'return 2;'));
  commit('change other() and bump to v80');
  git('checkout', '-q', 'main');

  git('checkout', '-q', '-b', 'pr-real');             // changes the same line as main, differently
  write('js/host.js', host('Hi there'));
  write('js/common.js', common('v80 · 15 Dec 2026'));
  commit('greet says Hi there, v80');
  git('checkout', '-q', 'main');

  git('checkout', '-q', '-b', 'pr-edits-deleted');    // edits files that main then deletes
  write('js/old.js', 'const OLD = 2;\n');
  write('GEMINI.md', '# Gemini\n- changed\n');
  write('js/common.js', common('v80 · 15 Dec 2026'));
  commit('edit old.js and GEMINI.md, v80');
  git('checkout', '-q', 'main');

  git('checkout', '-q', '-b', 'pr-picture');          // changes a picture that main changes too
  fs.writeFileSync(path.join(dir, 'icons/icon.png'), Buffer.from([137, 80, 78, 71, 1, 2, 3]));
  commit('new icon');
  git('checkout', '-q', 'main');

  git('checkout', '-q', '-b', 'pr-rules');            // changes the same rule as main
  write('AGENTS.md', '# Rules\n- one, but differently\n');
  commit('reword the rule');
  git('checkout', '-q', 'main');

  // main moves on: the automatic versions ("dev"), a new greeting, a reworded rule.
  write('js/common.js', common('dev'));
  write('index.html', html('dev'));
  write('js/host.js', host('Hello everyone'));
  write('AGENTS.md', '# Rules\n- one, from main\n');
  fs.rmSync(path.join(dir, 'js/old.js'));
  fs.rmSync(path.join(dir, 'GEMINI.md'));
  fs.writeFileSync(path.join(dir, 'icons/icon.png'), Buffer.from([137, 80, 78, 71, 9, 9, 9]));
  commit('main moves on');

  git('checkout', '-q', 'pr-clean');
  let r = run();
  check(r.status === 'clean', 'a branch that touches other files merges "clean"');
  check(!git('diff', '--name-only', '--diff-filter=U').trim() && git('status', '--porcelain').includes('js/host.js'), '... with main\'s changes staged, not committed');
  git('merge', '--abort');

  git('checkout', '-q', 'pr-version');
  r = run();
  check(r.status === 'versions', `clashes that are only version numbers are settled by the script ("versions"; got ${r.status})`);
  check(read('js/common.js') === common('dev') && read('index.html') === html('dev'), "... taking main's: APP_VERSION 'dev' and ?v=dev");
  check(read('js/host.js').includes("return 'Hello everyone'") && read('js/host.js').includes('return 2;'), '... keeping both sides\' real changes (main\'s greeting, the branch\'s other())');
  check(!/<<<<<<<|>>>>>>>/.test(read('js/common.js') + read('index.html') + read('js/host.js')), '... with no clash markers left');
  git('merge', '--abort');

  git('checkout', '-q', 'pr-real');
  r = run();
  check(r.status === 'conflict' && r.files.length === 1 && r.files[0] === 'js/host.js', `a real clash is left for the agent, only that file listed (got ${JSON.stringify(r)})`);
  check(read('js/common.js') === common('dev'), '... while the version clash beside it is already settled');
  check(/<<<<<<<[\s\S]*Hi there[\s\S]*=======[\s\S]*Hello everyone[\s\S]*>>>>>>>/.test(read('js/host.js')), '... with both sides shown in the clash markers');
  git('merge', '--abort');

  // main deleted files the branch edited: git shows no clash markers, but they're still clashes.
  git('checkout', '-q', 'pr-edits-deleted');
  r = run();
  check(r.status === 'protected' && r.files.includes('GEMINI.md'), `an instruction file deleted on main but edited here is "protected", not settled as a version clash (got ${JSON.stringify(r)})`);
  check(!fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD')), '... and the merge is undone');
  git('rm', '-q', 'GEMINI.md'); commit('drop the GEMINI.md change');   // now only the game file is left
  r = run();
  check(r.status === 'conflict' && r.files.length === 1 && r.files[0] === 'js/old.js', `a game file deleted on main but edited here goes to the agent ("conflict"), not settled (got ${JSON.stringify(r)})`);
  git('merge', '--abort');

  git('checkout', '-q', 'pr-picture');
  r = run();
  check(r.status === 'conflict' && r.files.includes('icons/icon.png'), `a picture changed on both sides isn't treated as a version clash (got ${JSON.stringify(r)})`);
  check(fs.readFileSync(path.join(dir, 'icons/icon.png'))[4] === 1, '... and the picture is not rewritten');
  git('merge', '--abort');

  git('checkout', '-q', 'pr-rules');
  r = run();
  check(r.status === 'protected' && r.files.includes('AGENTS.md'), 'a clash in the instruction files is "protected": left for Finbar');
  check(!fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD')) && read('AGENTS.md') === '# Rules\n- one, but differently\n', '... and the merge is undone, the branch untouched');
} catch (e) {
  check(false, `the checks ran without an error (${e.message})`);
}

// settleVersions on its own: a clash that's a version and a real change in one hunk stays.
const mixed = "<<<<<<< HEAD\nconst APP_VERSION = 'v80';\nconst y = 2;\n=======\nconst APP_VERSION = 'dev';\nconst y = 3;\n>>>>>>> main\n";
check(settleVersions(mixed).left === 1 && settleVersions(mixed).text === mixed, 'a clash mixing a version and a real change is not settled by the script');

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
