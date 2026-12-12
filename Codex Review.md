# Codex Review

12 December 2026 · [Reviewed revision 3d530fc](https://github.com/dbFSProductions/family-christmas/tree/3d530fcbacab6a71c62ff0818f2535555686b90e) · main

**Before game night, verify a real TV and two phones can join and reconnect.** Local play passed, but the PeerJS run stopped before either phone appeared. The most useful immediate fixes for players are fair category rotation and filtering out questions that depend on hidden choices. For deployments using the optional voice Worker, fix daily accounting before relying on its totals.

## Reproduced defects

The examples below use the reviewed code in isolated browser contexts or Node with in-memory storage. The checks exercise game methods directly where waiting for random draws or midnight would be impractical. They are separate from the repository's test counts.

### 1. A late voice refund can clear today's usage

**High impact for a configured Worker, rare timing.** [worker/index.js, lines 100–116 and 191–209](worker/index.js#L100) records the day before contacting a provider. If that request fails after midnight UTC, the refund still names yesterday. The counter clears all stored usage whenever the incoming date differs, even when it is older.

I called `Usage.fetch` with the same in-memory storage pattern as the Worker suite. Reserve 8 Azure characters on day one, reserve 20 on day two, then refund the 8 from day one. Reading day two returned **0 instead of 20**. Both providers share the reset. This is a counter test, not a live Cloudflare measurement.

Advance the counter only for newer UTC dates. Ignore obsolete refunds and explicitly handle stale reservations without changing today's totals. Test the sequence with both providers populated, including a failed request that finishes after midnight. The checked-in [voice configuration](js/family.js#L16) leaves the Worker URL empty, so this does not affect laptop speech.

### 2. A disconnect can give someone two consecutive category picks

**Medium.** [TriviaGame.findChooser](js/games/trivia.js#L60) indexes the current connected list using an absolute turn number. [next](js/games/trivia.js#L206) increments that number even when the list shrinks.

With A, B and C in joining order, let A choose, then B. Disconnect A during B's question and advance. I observed **A → B → B**. C should be next. A player's easier-question setting also affects everyone on their turn.

Walk the roster from the last chooser's ID, skipping disconnected players. Remember the old slot if the chooser was removed. Use the board games' existing turn-order behavior as a reference. Test disconnects before and after the current seat, removal of the chooser, an empty roster and a reconnect.

### 3. Buzz-in can ask a multiple-choice question without the choices

**Medium.** [Geography question](data/trivia-questions.js#L26) asks “Which of these countries does NOT share a land border with Spain?” [The hard-mode draw](js/games/trivia.js#L70) checks whether the answer starts with a usable letter. It does not check whether the question makes sense on its own.

I marked the other geography entries used and drew in hard mode. The game entered `blind` with that prompt. Italy was expected, but many countries qualify without the four choices. A wrong initial costs a point and ends that player's chance to answer.

Mark prompts that require choices and exclude them from hidden-choice modes. [Cake](js/games/cakeboard.js#L280) and [Snakes](js/games/snakes.js#L316) already filter some of this wording. Keep the question available for ordinary play. Test both modes with only this entry left unused and check that hard mode recycles eligible entries.

### 4. Two players called Alex share the same trophies

**Medium if trophies are meant to be individual.** [Joining](js/host.js#L111) accepts duplicate names, while [awarding and displaying trophies](js/host.js#L207) uses the name as the key. Two distinct players joined as Alex. After only the first won, both showed one trophy. Changing the display name also changes which total a player sees.

Decide how returning players should reclaim trophies. The smallest change is to resolve duplicate names in the lobby and show the agreed name on both screens. If names should be editable, use a persistent player profile and define how to handle existing name-based totals. Cover duplicate names, shared wins, refresh and rejoining on another device.

### 5. A delayed family refresh restores the old name after sign-out

**Low, optional Worker only.** [Host startup](js/host.js#L52) launches a refresh. [Family.refresh](js/family.js#L113) applies the response even if sign-out happened while waiting.

I delayed the status response, signed out and completed the old request successfully. Family mode stayed off, but the old name returned in memory and in `bdg-family-name`. [familyName](js/family.js#L20) uses that saved name as a fallback. This reproduces a stale label, not a restored sign-in.

Invalidate outstanding requests on sign-out or family change. Check the request generation before applying success or refusal. Test delayed success after sign-out and delayed refusal after switching families.

## Test results

**12 of 13 scripts passed.** The 12 successful scripts logged 430 passing checks. The network script passed its TV-online check, failed at phone registration and did not complete. Counts below exclude retries and extra review probes.

| Scripts under `tests/` | Passing checks by script | Outcome |
| --- | --- | --- |
| local.js, cake.js, snakes.js, brothers.js | 84, 84, 68, 32 | Passed |
| songs.js, quizsongs.js, hitartists.js | 29, 4, 12 | Passed |
| azure.js, eleven.js, family.js, speechmodes.js | 15, 24, 35, 9 | Passed |
| worker.mjs | 34 | Passed |
| e2e.js | 1 | Failed at two-phone join |

**Network diagnosis.** The TV registered with the local PeerServer. The roster was empty at the join check and clicking the missing Remove button then timed out. A second run on fresh ports with loopback enabled gave the same result. An independent Chromium WebRTC data-channel check with no external ICE servers completed gathering with zero local candidates. That makes the runtime a plausible cause. It does not establish a defect in the app or prove that real phones can join. Removal, rejoining and subsequent network assertions were not reached in this run.

**Environment and scope.** Node 24.24.0, Playwright 1.62.1, Chromium 158.0.8127.0 and peer 1.0.2. Served the checkout on loopback port 8080 with PeerServer on 9000. Ran the scripts with Node using an external launcher to select a working headless Chromium binary. Voice providers and Worker storage were simulated. No live provider, physical phone, TV, home Wi-Fi or NAS testing. No application or test files changed.

The review covered host and phone state, transport, game rules, rendering lifecycle, audio, speech, the Worker, data and tests. All 47 first-party JavaScript and MJS files passed Node syntax checks. I checked 326 standard trivia, 210 easy trivia and 128 music rows for a prompt plus four distinct choices after trimming and lowercasing, and checked that all 39 Bluff entries had three fakes. No shape errors or exact repeated prompts within each quiz bank turned up. These checks do not verify factual accuracy. Vendored libraries and binary assets were outside the source review.

## Should the test set expand?

**Yes. Add targeted cases first.** The current suite already exercises substantial board play, layout, music matching and speech fallback. The largest gaps are changes in who is playing, delayed work completing after state changes and test failures that obscure the cause.

1. **Make multiplayer failures actionable.** In [tests/e2e.js, lines 46–55](tests/e2e.js#L46), compare the set of connected players independently of arrival order. Test joining order separately by waiting for the first join before submitting the second. Stop after a failed prerequisite and capture the TV roster, each phone's status and WebRTC connection state. Keep a real PeerJS run separate from the local suite. A local pass cannot establish phone connectivity.
2. **Turn the five examples above into deterministic regressions.** Use a controlled clock, deferred provider replies, small rosters and a fixed question draw. Check actual score, roster and storage values as well as the visible message.
3. **Expand Bluff beyond speech and reaching the vote screen.** Have two people submit the same fake definition with different capitalization. Confirm it appears once, neither author can vote for it, a third player's vote credits both authors exactly once, and selecting the truth earns two. Disconnect the final voter during the countdown, then reconnect before reveal. Assert one reveal and one award. See [Bluff scoring](js/games/bluff.js#L93).
4. **Keep a short device check.** Use [TESTING.md](TESTING.md) on the intended Wi-Fi with the TV, iOS and Android. Lock a phone during a question, return after the disconnect threshold, reload the TV and verify reconnection. Check the actual music drive and audible playback. Record the deployed revision instead of relying on the guide's old branch reference.

## Refactoring order

| Order | Change | Behavior to protect |
| --- | --- | --- |
| 1 | Extract a pure next-player helper from [Snakes](js/games/snakes.js#L108) and [Cake](js/games/cakeboard.js#L164), then adopt it for trivia. | Preserve joining order, skip offline seats and retain earned extra rolls only for the player who earned them. |
| 2 | Centralize eligible question selection and history in one helper used by both boards and both quizzes. Supply the bank, history key, eligibility rule and random picker. | Keep normal and easy histories separate. Avoid resetting unrelated history when only a filtered subset runs out. Return an explicit empty result if no question qualifies. |
| 3 | Share the cancellable reveal countdown between [Trivia](js/games/trivia.js#L149), [Music Quiz](js/games/musicquiz.js#L152) and [Bluff](js/games/bluff.js#L119). Let each game define eligibility and scoring. | A join, answer change or exit must cancel a pending reveal. Keep Name That Tune's staged audio timing separate. |
| 4 | Add a single documented test command with pinned development dependencies, server readiness checks and cleanup. Include [Brothers](tests/brothers.js), which is missing from the automated inventory. | Run quick logic tests first, then local browser tests, then the separate network suite. Report failures per script and return a failing exit code for incomplete runs. |

Keep these changes incremental. The existing split between the host, phone views and individual games makes it possible to test each rule without rewriting rendering or networking.
