// Brings the latest main into a pull request's branch, as far as a script safely can.
// Used by the "Update pull requests" workflow (.github/workflows/update-prs.yml)
// after every merge to main.
//
// Run it in a checkout of the pull request's branch, with origin/main fetched:
//   node tools/merge-main.js [main ref, default origin/main]
// It starts a merge (git merge --no-commit) and prints one line of JSON:
//   {"status": "...", "files": [...]}
// status:
//   up-to-date   the branch already has everything in main: nothing to do
//   clean        main merged in with no clashes (left staged, not committed)
//   versions     the only clashes were version numbers: settled by taking main's
//                ("dev"), and left staged
//   old-versions there are clashes, but main still has a hand-typed version number
//                (from before the automatic versions): taking main's number would
//                publish the change under an old number, so a person decides. The
//                merge is undone (git merge --abort)
//   conflict     real clashes, in `files`, left in the working tree with the usual
//                <<<<<<< markers for someone (the agent) to settle
//   protected    real clashes in the workflows or the instruction files: a person
//                decides those, so the merge is undone (git merge --abort)
// The caller commits (or aborts) the merge; this never commits or pushes.
const { execFileSync } = require('child_process');
const fs = require('fs');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gitOk = (...args) => { try { git(...args); return true; } catch { return false; } };

// Clashes here are never settled by a script or an agent.
const PROTECTED = [/^\.github\//, /^(CLAUDE|AGENTS|GEMINI)\.md$/];
const isProtected = f => PROTECTED.some(re => re.test(f));

/* A line with its version numbers blanked out: APP_VERSION's value and every ?v=. */
const withoutVersions = s => s
  .replace(/(const APP_VERSION = )'[^']*'/g, "$1'X'")
  .replace(/\?v=[^"'&\s)]+/g, '?v=X');

/* Settle the clashes in one file's text where both sides differ only in version
   numbers, taking main's side ("theirs"). Returns { text, left } where left is how
   many clashes are still there. Expects git's default conflict style (no |||||||). */
function settleVersions(text) {
  const re = /^<<<<<<< [^\n]*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> [^\n]*\n/gm;
  let left = 0;
  const out = text.replace(re, (whole, ours, theirs) => {
    if (/^\|\|\|\|\|\|\| /m.test(ours)) { left++; return whole; }
    if (withoutVersions(ours) === withoutVersions(theirs)) return theirs;
    left++;
    return whole;
  });
  return { text: out, left };
}

/* Does main have the automatic versions (APP_VERSION = 'dev')? */
function mainSaysDev(main) {
  try { return /const APP_VERSION = 'dev';/.test(git('show', `${main}:js/common.js`)); } catch { return false; }
}

function mergeMain(main = 'origin/main') {
  if (gitOk('merge-base', '--is-ancestor', main, 'HEAD')) return { status: 'up-to-date', files: [] };
  const merged = gitOk('-c', 'merge.conflictStyle=merge', 'merge', '--no-commit', '--no-ff', main);
  if (merged) return { status: 'clean', files: [] };
  const files = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  if (!files.length) {   // the merge failed for another reason (say, local changes)
    gitOk('merge', '--abort');
    throw new Error('git merge failed without any clashing files.');
  }
  if (!mainSaysDev(main)) {
    git('merge', '--abort');
    return { status: 'old-versions', files };
  }
  const still = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { still.push(f); continue; } // deleted on one side
    const { text: out, left } = settleVersions(text);
    if (left) { still.push(f); continue; }
    fs.writeFileSync(f, out);
    git('add', '--', f);
  }
  if (!still.length) return { status: 'versions', files };
  if (still.some(isProtected)) {
    git('merge', '--abort');
    return { status: 'protected', files: still };
  }
  return { status: 'conflict', files: still };
}

module.exports = { mergeMain, settleVersions, withoutVersions, isProtected };

if (require.main === module) {
  try {
    console.log(JSON.stringify(mergeMain(process.argv[2] || 'origin/main')));
  } catch (e) {
    console.error(`Couldn't bring main in: ${e.message}`);
    process.exit(1);
  }
}
