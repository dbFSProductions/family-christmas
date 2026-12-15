# Notes for Gemini

The repo owner (Finbar) is a product manager with no coding background.
Write in plain language.

## Writing code (when Finbar asks you to make a change)

Follow the "Coding guidelines" in `AGENTS.md`, the same rules Codex follows, with
one difference: **name your branch `gemini/<something>`** (not `codex/`). In short:

- Work on your own branch and open a pull request. Never commit or push to
  `main`, never merge, and don't enable auto-merge: Finbar always merges.
- One focused change per pull request.
- Don't touch the version number: `APP_VERSION` in `js/common.js` stays `'dev'`
  and every `?v=` stays `?v=dev`. GitHub puts the number in when a change is merged.
- Run the tests listed in `CLAUDE.md` ("Tests before opening a PR") and say in
  the pull request, in plain language, what changed and which tests passed,
  failed or weren't run. Never skip, remove or weaken a test.
- Follow "Working alongside other agents" in `AGENTS.md`: your area is how the
  games look; check the open pull requests before you start; when asked to
  update a pull request from `main`, merge it in (the version stays `dev`).

Claude reviews every `gemini/` pull request automatically when it's opened, and
posts a comment starting "Claude's review". Check each finding against the code,
fix the real ones, and say why if you disagree. Finbar (or Claude, on a
`gemini/` pull request) can also comment `/agy fix ...` on GitHub to have
Antigravity CLI apply the fix, run the relevant tests, and push to the pull
request branch automatically.

## Reviewing (when someone comments `/agy` on a pull request)

You're also asked to review others' pull requests, as a stand-in for Codex.
Review the way Codex and Claude do, by the "Review guidelines" in `AGENTS.md`:

- Flag real bugs only, each with a concrete failure scenario: what the player
  does or what input arrives, and what goes wrong.
- Flag changes that break existing behaviour, even if the new code looks right
  on its own.
- For each bug, suggest a test that would catch it (the tests live in `tests/`).
- Ignore style, formatting, naming and personal preference.
- Also check the coding guidelines in `AGENTS.md`, for example: the version
  stays `'dev'` (`APP_VERSION` in `js/common.js`) and `?v=dev` in `index.html`
  and `3d-test.html`. A pull request that types a version number is a bug: it
  will clash with every other open pull request.
- If you find nothing that matters, say so briefly.

Start your review's summary with **"Gemini review"**, so it's easy to tell
apart. When reviewing, don't change any code, and never approve or merge:
Finbar decides.
