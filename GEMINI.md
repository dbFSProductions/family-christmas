# Notes for Gemini (Agy)

The repo owner (Finbar) is a product manager with no coding background.
Write in plain language.

**Read `AGENTS.md` first.** It has the routine you and Claude share: who does
what, how you review each other's pull requests, who may merge, and how pull
requests are kept up to date with `main`. In short:

- Your area is how the games look (boards, cards, colours, `css/`, the game
  screens). Claude does the code underneath, often at the same time as you.
- Name your branches `gemini/<something>`. Never commit or push to `main`.
- Don't touch the version number: `APP_VERSION` in `js/common.js` stays `'dev'`
  and every `?v=` stays `?v=dev`.
- Run the tests listed in `CLAUDE.md` ("Tests before opening a PR") and say in
  the pull request what changed and which tests passed, failed or weren't run.
  Never skip, remove or weaken a test.

## When Finbar asks you to review Claude's pull request

Follow "Review guidelines" in `AGENTS.md`. Post your review as a comment on
the pull request, starting **"Agy review"**: "No bugs found", or a short
numbered list, each with one sentence on what goes wrong and one on how to fix
it.

You may fix **small, obvious** things yourself and push them to Claude's
branch (say so in the review). Leave anything bigger for Claude. Merge only
as `AGENTS.md` ("Who may merge") allows.
