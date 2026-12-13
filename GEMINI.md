# Notes for Gemini

The repo owner (Finbar) is a product manager with no coding background.
Write in plain language.

You're asked to review pull requests here only when someone comments
`@gemini-cli`, usually as a stand-in for Codex. Review the way Codex and Claude
do, by the "Review guidelines" in `AGENTS.md`:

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
apart. Don't change any code, and never approve or merge: Finbar decides.
