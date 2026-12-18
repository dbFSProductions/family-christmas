# Notes for Claude Code

The repo owner (Finbar) is a product manager with no coding background.
Explain anything they need to do in plain language, one step at a time.

## Pull request workflow

The routine: Finbar asks for a change → Claude opens a PR and asks Gemini to
review it → Finbar says "check the reviews" (or "check the Codex review") →
Claude fixes → Finbar merges once the tests pass and the review is clean.

### Who reviews (Claude asks; nothing reviews Claude's PRs by itself)
- **Gemini, sparingly.** It isn't free: it spends the prepaid Gemini credit
  the family language apps also run on. Comment `/agy` once on a PR when the
  change is worth a second look, or when Finbar asks; not for small or
  text-only changes, and not again after every push. The review is short:
  "No bugs found" or a numbered list of fixes.
- **Fixing Gemini's PRs on GitHub:** When reviewing a `gemini/` PR, if there's
  a clear bug or failing test to fix, comment `/agy fix ...` with the exact
  instruction and Gemini will edit the branch, run tests, and push the fix
  (capped at 2 automatic fixes per PR).
  - If the fix needs a decision Finbar would make (a look, a rule, a
    trade-off), ask the advisor, not Finbar, then put its decision in the
    `/agy fix` instruction and tell Finbar it was the advisor's call.
  - Afterwards, Claude reviews Agy's fix: read the change and run the tests.
    **Nobody reviews their own fix:** don't ask Gemini (`/agy`) to review
    Agy's fix, and Claude's own fixes go to Gemini.
- **Codex, only occasionally:** its tokens are scarce. Comment `@codex review`
  only when Finbar asks, or for a big or risky change (the voice Worker, scoring
  or game rules, the GitHub workflows), at most once per PR, and tell Finbar you
  did.
- Codex's own PRs (`codex/` branches) are still reviewed by Claude
  automatically.

### Branches and PRs
- Always work on a feature branch. Never commit or push to `main`.
- One focused change per pull request. If a request covers several unrelated
  things, say so and suggest splitting it.
- **Never merge.** Finbar always merges. Don't enable auto-merge either.
- **Never type a version number.** `APP_VERSION` stays `'dev'` and every `?v=`
  stays `?v=dev`; GitHub numbers each version when it's merged (see `AGENTS.md`).
- **Other agents work here too.** Follow "Working alongside other agents" in
  `AGENTS.md`: your area is settings, voices, vouchers and the voice Worker;
  check the open pull requests before you start; when Finbar says "update PR N
  from main", merge `main` in (the version stays `dev`).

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

### Keeping PRs up to date with `main` (the "Update pull requests" workflow)
Before opening a PR, fetch `main`; if it has moved on since you branched, merge
it in, then run the tests (on the merged code) and open the PR. Reviews happen
after that, so they see the code as it will be merged.

After every merge to `main`, `.github/workflows/update-prs.yml` brings `main`
into each open `claude/`, `gemini/` and `codex/` PR that is now behind it. With
no clashes it merges and pushes quietly (like GitHub's "Update branch" button)
and starts "Run tests". A script settles version-number clashes; Claude settles
real ones (at most twice per PR); clashes in `.github/` or the instruction files
are left for Finbar. It comments on the PR whenever there was a clash. When Finbar says "update PR N from main", do it
by hand: merge `main` in (no rebase, no force-push), keep both sides' changes,
run the tests, push, and ask Gemini (`/agy`) to check the merge.

### "Check the reviews" (or "check the Codex review")
When Finbar says this:
1. Read all the reviewers' feedback on the PR (Gemini's, and Codex's if it was
   asked), in all three places:
   - reviews: `gh api repos/{owner}/{repo}/pulls/{n}/reviews`
   - inline comments: `gh api repos/{owner}/{repo}/pulls/{n}/comments`
   - general comments: `gh api repos/{owner}/{repo}/issues/{n}/comments`
   Codex posts as a bot account (usually `chatgpt-codex-connector[bot]`; check
   the login rather than assuming). A 👍 reaction from it with no comments
   usually means it found nothing.
   Ignore the bot's "create an environment for this repo" notices: they aren't
   reviews. A review whose summary starts "Gemini review" (asked for with
   `/agy`, posted by `github-actions[bot]`) counts as a reviewer's too:
   treat its findings exactly like Codex's. Comments headed "Codex Dot review" (posted under Finbar's own
   account) come from an old setup that's now switched off: ignore them, but
   tell Finbar if one appears.
2. Verify each finding against the code. Don't take it on trust.
3. Fix the real ones. Add a regression test where practical.
4. Run the tests again, push, and report what passed and failed.
5. Explain, in plain language, any finding you disagree with and why.
6. Resolve the review threads you fixed. Leave the ones you disagree with open
   (with your explanation as a reply) so Finbar can decide. `main` requires all
   conversations to be resolved before merging.

### Follow-up reviews
- Nothing re-reviews after new pushes by itself. Ask Gemini again (`/agy`)
  only if the fixes were substantial; ask Codex again only on Finbar's say-so.
- If Codex is asked, comment `@codex review` only if it hasn't already reviewed
  the latest commit. Get the head commit with
  `gh api repos/{owner}/{repo}/pulls/{n} --jq .head.sha`, then look for it in
  either place:
  - a review from Codex whose `commit_id` matches (Codex posts a formal review
    only when it has findings), or
  - a Codex comment saying `Reviewed commit:` with the start of that commit id
    (posted when it finds nothing, alongside a 👍), or the
    `codex-review-state` summary comment whose `commit_sha` matches.
  If Codex is still running (👀 reaction), wait rather than asking again.
- **Maximum 3 review rounds per PR.** After the third, stop and summarise the
  open issues for Finbar instead of fixing further.

## When running on GitHub (the @claude workflow)
`.github/workflows/claude.yml` runs Claude when someone writes `@claude` in an
issue or pull request. The rules above still apply, with these differences:
- The game is already being served on port 8080 and Playwright is installed:
  run the tests with `node tests/<name>.js` (no need to start a server). A test
  file can take several minutes there: give each up to 10 minutes (a 600000 ms
  timeout) rather than giving up early.
- There is no advisor on GitHub. Where the rules above say "ask the advisor",
  write the evidence and your reasoning in your reply instead, so Finbar and
  Codex can check it.
- Reply on the issue or pull request in plain language. Never merge.
