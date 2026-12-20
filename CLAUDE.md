# Notes for Claude Code

The repo owner (Finbar) is a product manager with no coding background.
Explain anything they need to do in plain language, one step at a time.

## Pull request workflow

**Read `AGENTS.md` first.** It has the routine you and Agy share: who does
what, how you review each other's pull requests, who may merge, and how pull
requests are kept up to date with `main`. Notes for Claude:

- **Your area is the code:** how the games work, settings, voices, vouchers,
  the voice Worker, the tests and the GitHub workflows. Agy does how it looks,
  often at the same time as you.
- Always work on a `claude/` branch. Never commit or push to `main`.
- **Merge only as `AGENTS.md` allows** ("Who may merge"): Finbar asked in this
  session, Agy reviewed it, "Run tests" is green, and every conversation is
  resolved. Never for the Worker, game rules or scoring, `.github/` or the
  instruction files: Finbar merges those. Never enable auto-merge.
- **Never type a version number.** `APP_VERSION` stays `'dev'` and every `?v=`
  stays `?v=dev`; GitHub numbers each version when it's merged.
- **No GitHub review bots.** Codex and the `/agy` bots are retired. Don't
  comment `/agy` or `@codex review`, and don't write `@claude` in a comment
  unless you mean to start the Claude bot.

### Tests before opening a PR
Run the tests and report what passed and what failed (with the failing lines).
If you skip any, say which and why.

```sh
python3 -m http.server 8080 &          # serve this folder; stop it afterwards
export FONTCONFIG_FILE=$PWD/tests/fonts.conf   # same font as on GitHub
node tests/worker.mjs
node tests/versions.js                 # the version stays 'dev'; stamping it works
node tests/merge-main.js               # bringing main into a PR settles version clashes
for t in local cake snakes shake brothers azure eleven family hitartists songs quizsongs speechmodes rulescard regions; do
  node tests/$t.js || echo "FAILED: $t"
done
```

`tests/e2e.js` also needs a local PeerJS server: see the bottom of `TESTING.md`.
Each test prints `PASS`/`FAIL` lines and exits non-zero if anything failed.

GitHub runs the same tests on every PR (`.github/workflows/tests.yml`, shown as
"Run tests" on the PR). If you add a test file, add it there and to the list
above. A red cross on the PR means a test failed: follow the steps below.

### When a test fails
Here or on GitHub:
1. Gather the evidence first: the failing lines from the log, and how the same
   test did on `main` and in earlier runs (timings too, if it looks slow).
2. **Ask the advisor before deciding the cause.** Share the evidence and the
   possible explanations. Don't call a failure "flaky", "timing" or "unrelated
   to this change" without evidence, such as the same failure on `main`.
3. Reproduce the failure, then show the same check passing after the fix.
4. Ask the advisor again before pushing, to check the fix.
5. Tell Finbar in plain language what the advisor said, including anything it
   disagreed with.
6. Never skip, remove or weaken a test to get a green tick.

### Keeping PRs up to date with `main`
See `AGENTS.md`. Before opening a PR, fetch `main` and merge it in if it has
moved on, then run the tests on the merged code. After that the "Update pull
requests" workflow keeps the PR up to date; `/update` on the PR runs it again.
When Finbar says "update PR N from main", do it by hand as `AGENTS.md`
describes, then ask Finbar to have Agy check the merge if anything real clashed.

### Reviewing Agy's pull requests ("review PR N")
1. Read the PR description and the change, and run the tests.
2. Follow "Review guidelines" in `AGENTS.md`. Verify each finding against the
   code; don't post guesses.
3. Fix small, obvious things yourself on Agy's branch and push (one agent
   pushes at a time). If a fix needs a decision Finbar would make (a look, a
   rule, a trade-off), ask the advisor, then say in the review that it was the
   advisor's call.
4. Post the review as a PR comment starting **"Claude review"**: what you
   found, what you fixed, and what you've left for Agy.

### "Check the review" (on your own PR)
When Finbar says this:
1. Read Agy's review (a comment starting "Agy review") and any other feedback,
   in all three places:
   - reviews: `gh api repos/{owner}/{repo}/pulls/{n}/reviews`
   - inline comments: `gh api repos/{owner}/{repo}/pulls/{n}/comments`
   - general comments: `gh api repos/{owner}/{repo}/issues/{n}/comments`
   Ignore bot notices that aren't reviews. Comments headed "Codex Dot review"
   or "Gemini review" come from old setups that are now switched off: ignore
   them, but tell Finbar if a new one appears.
2. Check out what Agy pushed (it may have fixed small things itself).
3. Verify each finding against the code. Don't take it on trust.
4. Fix the real ones. Add a regression test where practical.
5. Run the tests again, push, and report what passed and failed.
6. Explain, in plain language, any finding you disagree with and why.
7. Resolve the review threads you fixed. Leave the ones you disagree with open
   (with your explanation as a reply) so Finbar can decide.
8. If your fixes were more than small, tell Finbar to ask Agy to look again.

At most 3 review rounds per PR (see `AGENTS.md`).

## When running on GitHub (the @claude workflow)
`.github/workflows/claude.yml` runs Claude when someone writes `@claude` in an
issue or pull request. The rules above still apply, with these differences:
- The game is already being served on port 8080 and Playwright is installed:
  run the tests with `node tests/<name>.js` (no need to start a server). A test
  file can take several minutes there: give each up to 10 minutes (a 600000 ms
  timeout) rather than giving up early.
- There is no advisor on GitHub. Where the rules above say "ask the advisor",
  write the evidence and your reasoning in your reply instead, so Finbar can
  check it.
- Reply on the issue or pull request in plain language. Never merge.
- You can't merge `main` into a branch from here. If asked to update a PR
  from `main` or fix its merge clash, reply that a `/update` comment on the
  pull request does that (it runs the "Update pull requests" workflow).
