# Notes for every agent (Claude and Agy)

Two agents work on this repo, usually at the same time:
- **Claude** (Claude Code): the code. How the games work, settings, voices,
  vouchers, the voice Worker (`worker/`), the tests and the GitHub workflows.
- **Agy** (Gemini, in Antigravity): how it looks. Boards, cards, colours,
  `css/`, the game screens.

`CLAUDE.md` and `GEMINI.md` add a few notes for each. These shared rules come
first.

The repo owner (Finbar) is a product manager with no coding background.
Explain anything they need to do in plain language, one step at a time.

## The routine

1. Finbar asks one agent for a change. That agent (the **author**) makes it
   on its own branch, runs the tests and opens a pull request.
2. Finbar asks the other agent to review it ("review PR 42"). The two agents
   can't see each other's chats, so **the pull request is the shared notebook**:
   - The author writes in the PR description, in plain language, what changed,
     what to check, and which tests passed, failed or weren't run.
   - The reviewer posts its review as a comment on the PR, headed
     **"Claude review"** or **"Agy review"** (you may both post from Finbar's
     account, so the heading is how to tell who wrote it).
3. **Fixes:**
   - The reviewer fixes **small, obvious** things itself and pushes them: a
     typo, a missed edge case, a test fix. Say in the review what you changed.
   - Anything bigger goes back to the author: list it in the review, and the
     author fixes it when Finbar asks.
   - **Nobody reviews their own fix.** If a fix was more than small, the other
     agent reviews it (Finbar asks).
4. Merge (see the next section).

At most **3 review rounds** per PR. After the third, stop and summarise the
open issues for Finbar instead of fixing further.

## Who may merge

An agent may merge a pull request only when **all** of these are true:
- Finbar asked for the merge, in that agent's own session;
- the other agent has reviewed it (and any fix since was small);
- the **Run tests** check on the PR is green;
- every review conversation on the PR is resolved (`main` requires this).

**Finbar always merges these,** whatever the size of the change:
- the voice Worker (`worker/`);
- how points are scored or how a game's rules work (changes only to how a
  game looks don't count);
- the GitHub workflows (`.github/`);
- the instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`).

Never enable auto-merge, and never merge a pull request nobody else reviewed.

## Coding guidelines

- **Work on your own branch** (`claude/<something>` or `gemini/<something>`)
  and open a pull request. Never commit or push to `main`.
- **One focused change per pull request.** If a request covers several
  unrelated things, say so and suggest splitting it.
- **One agent pushes to a branch at a time.** When you're reviewing or fixing
  the other agent's PR, push your fix, say so on the PR, and then stop.
- **Bring in the latest `main` before opening the pull request.** If `main` has
  moved on since you branched, merge it into your branch (no rebase, no
  force-push), then run the tests, so they and the review check the code as it
  will be merged.
- **Don't touch the version number.** `APP_VERSION` (`js/common.js`) stays
  `'dev'` and every `?v=` in `index.html` and `3d-test.html` stays `?v=dev`.
  GitHub puts the next number in by itself when a change is merged
  (`.github/workflows/publish.yml`), so pull requests never clash over it.
  `tests/versions.js` checks this.
- **Run the tests before opening the pull request,** as listed in `CLAUDE.md`
  under "Tests before opening a PR". If your environment can't run them (they
  need Node, Playwright and Chromium), say so in the pull request and rely on
  the "Run tests" check GitHub runs on it.
- **If a test fails,** find the cause before fixing it, and show the evidence
  (the failing lines, and whether it also fails on `main`). Never skip, remove
  or weaken a test to get a green tick.
- Keep the look consistent with the rest of the game: reuse the existing
  styles in `css/style.css` rather than adding new colours or fonts.
- **Don't write `@claude` in a GitHub comment** unless you mean to start the
  Claude bot on GitHub: any comment containing it starts a run.

## Keeping pull requests up to date with `main`

- **It happens by itself.** After every merge to `main`, the "Update pull
  requests" workflow (`.github/workflows/update-prs.yml`) brings `main` into
  each open `claude/` and `gemini/` PR that is behind. It's quiet when nothing
  clashes; a script settles version-number clashes; the Claude bot on GitHub
  settles real clashes; it comments on the PR whenever there was a clash. Pull
  before you carry on, and check what it pushed.
- **If it gets stuck,** Finbar (or you) comments `/update` on the pull request.
  That runs the same workflow for that PR only, and it always reports back.
- **What it leaves for a person:** clashes in the workflows or the instruction
  files, and pushes it isn't allowed to make. When Finbar asks you to "update
  PR N from main": merge the latest `main` into the branch (no rebase, no
  force-push), keep both sides' changes, keep the version as `dev`, run the
  tests again, push, and tell Finbar in plain language what clashed and how
  you settled it. If both sides changed the same thing in different ways, ask
  Finbar which to keep.
- **Before you start,** list the open pull requests
  (`gh api repos/{owner}/{repo}/pulls?state=open`). If one already changes the
  files you need, tell Finbar. Stay in your area unless Finbar says otherwise;
  if a job needs files in the other agent's area, say so in the pull request.
- **Keep pull requests small and short-lived,** so there's less to clash with.

## Review guidelines

- Flag real bugs only, each with a concrete failure scenario: what the player
  does or what input arrives, and what goes wrong.
- Flag changes that break existing behaviour, even if the new code looks right
  on its own.
- Check the coding guidelines above too. For example, a pull request that
  types a version number is a bug: it will clash with every other open PR.
- For each bug, suggest a test that would catch it (the tests live in `tests/`).
- Ignore style, formatting, naming and personal preference.
- Verify each finding against the code before you post it.
- If you find nothing that matters, say so briefly ("No bugs found").
- When you're the author, check each finding in the other agent's review
  against the code, fix the real ones, and reply explaining any you disagree
  with (leave that conversation open so Finbar can decide).
