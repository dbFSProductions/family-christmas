# Notes for Codex (and Gemini)

These rules are for Codex. Gemini follows the same coding guidelines (see
`GEMINI.md`), on `gemini/` branches instead of `codex/` ones.

The repo owner (Finbar) is a product manager with no coding background.
Explain anything they need to do in plain language, one step at a time.

## Coding guidelines

When you're asked to make a change:

- **Work on your own branch and open a pull request.** Never commit or push to
  `main`.
- **One focused change per pull request.** If a request covers several
  unrelated things, say so and suggest splitting it.
- **Never merge,** and don't enable auto-merge. Finbar always merges.
- **Bring in the latest `main` before opening the pull request.** If `main` has
  moved on since you branched, merge it into your branch (no rebase, no
  force-push), then run the tests, so they and the reviews check the code as it
  will be merged.
- **After that, `main` is brought in automatically** after each merge (the
  "Update pull requests" workflow, `.github/workflows/update-prs.yml`): quietly
  when nothing clashes, with a comment on your pull request when something did.
  Pull before you carry on, and check what it pushed.
- **Don't touch the version number.** `APP_VERSION` (`js/common.js`) stays
  `'dev'` and every `?v=` in `index.html` and `3d-test.html` stays `?v=dev`.
  GitHub puts the next number in by itself when a change is merged
  (`.github/workflows/publish.yml`), so pull requests never clash over it.
  `tests/versions.js` checks this.
- **Run the tests before opening the pull request,** as listed in `CLAUDE.md`
  under "Tests before opening a PR". If your environment can't run them (they
  need Node, Playwright and Chromium), say so in the pull request and rely on
  the "Run tests" check GitHub runs on it.
- **In the pull request description,** say what changed, in plain language,
  and which tests passed, failed or weren't run.
- **If a test fails,** find the cause before fixing it, and show the evidence
  (the failing lines, and whether it also fails on `main`). Never skip, remove
  or weaken a test to get a green tick.
- Keep the look consistent with the rest of the game: reuse the existing
  styles in `css/style.css` rather than adding new colours or fonts.
- **Reviews of others' work:** you review a pull request only when someone
  comments `@codex review` (automatic reviews are off, to save tokens).
- **Name your branch `codex/<something>`.** Claude then reviews the pull
  request automatically when it's opened (or when a draft is marked ready),
  the same way you review Claude's, and posts a comment starting "Claude's
  review". Treat its findings as you would a reviewer's: check each against the
  code, fix the real ones, and say why if you disagree.

## Working alongside other agents

Claude, Gemini (Agy) and Codex all work on this repo, often at the same time.
Two open pull requests that change the same lines **conflict**, and one of them
has to be updated before Finbar can merge it. To keep that rare and quick:

- **Stay in your area.** Unless Finbar says otherwise, Agy (Gemini) does how the
  games look (boards, cards, colours, `css/`, the game screens), and Claude does
  settings, voices, vouchers and the voice Worker (`worker/`). If a job needs
  files in the other area, say so in the pull request.
- **Check the open pull requests before you start.** List them
  (`gh api repos/{owner}/{repo}/pulls?state=open`). If one already changes the
  files you need, tell Finbar.
- **"Update PR N from main"** (or GitHub saying "This branch has conflicts"):
  merge the latest `main` into your branch (no rebase, no force-push). Keep both
  sides' changes. The version stays `dev`. Run the tests again, push, and tell Finbar in plain language what
  clashed and how you settled it. If both sides changed the same thing in
  different ways (not just the version), ask Finbar which to keep.
- **Keep pull requests small and short-lived,** so there's less to clash with.

## Review guidelines

- Flag real bugs only, each with a concrete failure scenario: what the user
  does or what input arrives, and what goes wrong.
- Flag changes that break existing behaviour, even if the new code looks right
  on its own.
- For each bug, suggest a test that would catch it (the tests live in `tests/`).
- Ignore style, formatting, naming and personal preference.
- If you find nothing that matters, say so briefly.
