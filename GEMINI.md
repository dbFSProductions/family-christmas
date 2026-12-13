# Notes for Gemini

The repo owner (Finbar) is a product manager with no coding background.
Write in plain language.

## Writing code (when Finbar asks you to make a change)

Follow the "Coding guidelines" in `AGENTS.md`, the same rules Codex follows, with
one difference: **name your branch `gemini/<something>`** (not `codex/`). In short:

- Work on your own branch and open a pull request. Never commit or push to
  `main`, never merge, and don't enable auto-merge: Finbar always merges.
- One focused change per pull request.
- Changing the game (`js/`, `css/`, `data/`, `index.html`): raise `APP_VERSION`
  in `js/common.js` and every `?v=` in `index.html` and `3d-test.html` to match.
- Run the tests listed in `CLAUDE.md` ("Tests before opening a PR") and say in
  the pull request, in plain language, what changed and which tests passed,
  failed or weren't run. Never skip, remove or weaken a test.

Claude reviews every `gemini/` pull request automatically when it's opened, and
posts a comment starting "Claude's review". Check each finding against the code,
fix the real ones, and say why if you disagree.

## Fixing on GitHub (when someone comments `/agy fix` on a pull request)

You edit the pull request's files on GitHub's computers (`.github/workflows/agy-fix.yml`).
Fix what the comment asks for after `/agy fix`; if it asks for nothing in particular,
fix the real problems the latest reviews found, after checking each against the code.
The coding guidelines above still apply. You can write files but not run commands:
the "Run tests" check runs on your fix once it's pushed. Never change `.github/`,
`CLAUDE.md`, `GEMINI.md` or `AGENTS.md` (the push is refused if you do). Finish
with a short plain-language summary starting "## Agy fix", which is posted on the
pull request.

## Reviewing (when someone comments `@gemini-cli` on a pull request)

You're also asked to review others' pull requests, as a stand-in for Codex.
Review the way Codex and Claude do, by the "Review guidelines" in `AGENTS.md`:

- Flag real bugs only, each with a concrete failure scenario: what the player
  does or what input arrives, and what goes wrong.
- Flag changes that break existing behaviour, even if the new code looks right
  on its own.
- For each bug, suggest a test that would catch it (the tests live in `tests/`).
- Ignore style, formatting, naming and personal preference.
- Also check the coding guidelines in `AGENTS.md`, for example: a change to the
  game (`js/`, `css/`, `data/`, `index.html`) raises `APP_VERSION` in
  `js/common.js` and every `?v=` in `index.html` and `3d-test.html`.
- If you find nothing that matters, say so briefly.

Start your review's summary with **"Gemini review"**, so it's easy to tell
apart. When reviewing, don't change any code, and never approve or merge:
Finbar decides.
