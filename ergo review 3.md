# Ergo Review 3: phone dice, ElevenLabs, Music Quiz songs, and the board game

Reviewed `main` at `130d918` (**v51**, 7 Dec 2026), covering everything added since Ergo Review 2 (`67695bf`): the review-fix branch, 3D dice on the phones, ElevenLabs voices, Triv Purs Board Game (including its own review and v43 fixes), the later board changes, Music Quiz's 2000s questions and song playback, the every-song artists, grouped menu cards, the "Rules & scores" speech mode, and the older-Safari fixes.

## Headline

No blockers. The Review 2 fixes are in and hold up, and the new features are generally careful: keys stay in the TV browser, cloud speech falls back to the laptop voice, song playback has stale-load protection, and the board game's later performance work is sound.

I found two small user-facing gaps, two latent edge cases, and a test-harness problem that still makes `tests/local.js` fail even though the game code is fine.

## Review 2: status of the old findings

All of the product-code findings are addressed:

- **Pid validation:** `Host.onMessage()` now rejects anything that is not 1–40 letters/digits/hyphens and rejects inherited `Object.prototype` names (`js/host.js:100-105`). I injected `constructor`, `toString`, `valueOf`, `hasOwnProperty`, `__proto__` and `__defineGetter__`; none became players. `Host.trophies` is now `Object.create(null)`, so names such as `constructor` are safe as trophy keys.
- **Name That Tune stale loads:** `loadAndPlay(track, gen)` checks the generation after every await and before starting playback; `clipNo` stops old clips fading a new one; `unlockAudio()` only pauses its own silent clip and only restores handlers it still owns.
- **Reconnects:** `Net.join()` now tracks the in-flight `attempt`, drops connections without counting them as a fresh disconnect, and checks peer/connection identity in every handler. The real-PeerJS `tests/e2e.js` passes, including the taken-code retry and "New code" cases.
- **Phone countdown:** `BuzzRound.phoneView()` sends `left: this.remaining()`, and `Host.pushViews()` leaves `left` out of its change-detection JSON so a countdown alone does not cause a redraw.
- **Keyboard paths:** host and phone shortcuts now ignore modifiers, dialogs/install help, and focused buttons; `Dialog` Enter activates the focused button. The phone buzzer no longer steals Space/Enter from "Play it safe".
- **Snakes removal:** `onPlayersChanged()` handles `roll`, `rolling`, `choose`, `question`, `bump`, `moving` and `slide`; `finish()` guards a removed winner; `startTurn()` clears `pending` and does not pass on "Roll again!"; `turnIdx` is refreshed. One remaining bump-victim edge is below.
- **The 3D dice:** `SnakesGame.destroy()` stops the dice; resize only draws while showing; top-row hops/bumps are capped to the available room and the board no longer clips them; WebGL context loss falls back and recovers; the loader uses its own `?v=`, reports parse/run failures, removes its error listener on both paths, rejects values outside 1–6, and `tick()` guards a missing roll. `3d-test.html` distinguishes WebGL 1 from WebGL 2 and escapes the renderer string.
- **Other old issues:** the Blind queue drops disconnected players, the classic Name That Tune clip timer starts when playback actually starts, Azure `forget()` stops audio, and a failed `loadVoices()` arms the cooldown.

The menu-layout failures from Review 2 are also fixed. The **test-harness half is not** (see Tests).

## New findings, ranked

### 1. Low, user-facing: Music Quiz songs miss artists named by a short or possessive form

`QuizSongs.named()` and `questionArtists()` only recognise artist names as they appear in the hit list (and `artistKey()` only uses each hit's primary artist name). Two questions in the current bank therefore never play a song even when the exact song is in the music folder:

- "Kylie's 'Can't Get You Out of My Head' was on which 2001 album?" — `keys()` turns "Kylie's" into `kylie`, but the hit's artist parts only contain `kylieminogue`.
- "Which Spice Girl was known as 'Posh'?" — `spicegirl` does not match the primary artist `spicegirls`.

I loaded just the Kylie hit and just the Spice Girls hits into `MusicLibrary.hitTracks`: both `trackFor()` calls returned null. A control question using "Kylie Minogue" matched the same Kylie hit correctly. With a simulated full library, 119 of 128 questions found a song; these are two of the nine misses (the others have no matching artist/song in the data).

This is the cautious matching working a little too cautiously. A small alias map would fix it without inviting wrong songs: e.g. add `Kylie` to the Kylie Minogue hit line and `Spice Girl` to the Spice Girls line (the `Artist | alias` syntax already exists), and build `QuizSongs.artists` from all `artistParts`, not just primary names, so aliases work for the fallback too.

### 2. Low: the new "Rules & scores" speech mode is applied inconsistently

The mode is meant to leave question content to the humans, but the games disagree about what that means:

- `BluffGame` never consults `Speech.readsQuestions()`: `startRound()` reads the word, `readOptions()` reads every option, and `reveal()` reads the real definition (`js/games/bluff.js:42,119,151`). I confirmed that in `rules` mode `readOptions()` still sends the whole option list to `Speech.say`.
- Snakes and the board game's TV **Read again** buttons use `force: true` (`js/games/snakes.js:372`, `js/games/cakeboard.js:356`), so they read the question even in this mode.
- Triv Purs and Music Quiz's **Read again** go through `Speech.question()`, which is a no-op in this mode (`js/games/trivia.js:108`, `js/games/musicquiz.js:102`), so the button does nothing.

Decide which behaviour is intended (automatic reading off, but manual rereads allowed, is one sensible reading) and route all four games through the same helper.

### 3. Low / edge: `Dice3D.stop()` leaves the old roll id behind

`stop()` hides the layer but does not clear `roll_` (`js/dice3d.js:287-293`). `roll()` then refuses any roll whose id equals the old one (`js/dice3d.js:221`), even though nothing is showing.

Reproduced in Chromium: `roll('same-id', 5, 200)` → `stop()` → `roll('same-id', 5, 200)` leaves `showing()` false and `roll_.id === 'same-id'`. Because `Dice3D.ready` is still true, Snakes/Cake suppress their flat dice, so the TV can show no dice at all; the phone roll screen shows the blank `?` face.

This needs a context loss/restore or a leave/rejoin during the same roll, so it is narrow, but the fix is simple: clear `this.roll_` in `stop()` (or make the early return require `this.showing()`).

### 4. Latent: a removed Snakes bump victim stays in the choice

`SnakesGame.onPlayersChanged()` updates `turnIdx` and handles removal of the turn player, but it does not refresh `this.pending.victims` when a *non-turn* player is removed during `bump` (`js/games/snakes.js:375-385`). `pickBump()` can then choose the removed player; `afterBump()` still has/creates their `P()` entry and announces "sent Someone back to the start".

Reproduced by calling `Host.removePlayer()` for one of two bump victims: `pending.victims` still contained both, and `pickBump(0)` produced `💥 Ann sent Someone back to the start!` and moved on. This is latent because the remove buttons are only shown in the lobby, but the public game callback should still filter `pending.victims` (and clean up `pieces[pid]` for removed players).

## Tests

Run individually in headless Chromium (Playwright 1.49.1), with the folder served on `localhost:8080`:

- `node --check` over every JS file: **passed**.
- `tests/snakes.js`: **63/63 passed**.
- `tests/azure.js`: **all passed**.
- `tests/eleven.js`: **all passed**.
- `tests/cake.js`: **all passed**; the board still settles at 378 draw calls, 725 when shadows are redone.
- `tests/hitartists.js`: **all passed**.
- `tests/songs.js`: **all passed**.
- `tests/e2e.js` against a local PeerJS server: **18/18 passed**.

### The main suite is still red out of the box

`tests/local.js` still closes local-mode phone pages without calling `Player.leave()` (lines 98 and 351). Closing a page does not mark the local player disconnected, so `Host.activePlayers()` keeps all eight. The buzz-in "everyone has passed/failed" checks then wait for players who are gone, and a later auto-reveal check does the same. The `waitFor(...length === 4)` at line 99 is not asserted, so the suite carries on with the wrong player count.

This is the same harness issue as Review 2. With `Player.leave()` added before each `page.close()` in a scratch copy, **all 82 checks pass**. Please fix the test (or make local mode notice a closed channel) so the main suite is green; the game code itself passed.

### Two new tests are timing-sensitive

When I ran the suites in parallel, `tests/songs.js`'s two "intro says how many songs" checks and `tests/snakes.js`'s "lands showing a 5" check failed; all pass when the files run on their own.

- `tests/snakes.js:95` can be satisfied by the idle dice: `show(null)` has `t === ms === 1000`. Add `!Dice3D.roll_.idle` (or check the roll id) before reading the landed face.
- `tests/songs.js:83` asserts the intro text immediately after `startGame()`. Use `waitFor()` for the text, as the neighbouring checks do.

## Data and version checks

- Trivia: **326** questions (50/52/50/72/51/51 by category), all rows five non-empty strings, no duplicate options or questions, correct answer never among the wrong ones.
- Music Quiz: **128** questions (25 per 60s–90s decade, 28 in the 2000s), same checks pass.
- Hits: **5,052** parsed from `hits-1.js`–`hits-5.js`; every raw line/item parses, years are sane, no duplicate artist/title/year rows. `hit-artists.js`: **47** entries, all parse with ordered years.
- `decadeQuestion()` was exercised for every year 1960–2029: the correct decade is always one of the four options.
- Version references are consistent at **v51**: `APP_VERSION`, every `?v=` in `index.html`, `3d-test.html`, and the dynamic `three-dice`/`three-board` loader URLs.

## The board game specifically

The dedicated `Claude code review - board game.md` findings are fixed in v43: shadows only re-render when something moves, squares share geometry/materials, the host keeps each game's random dice id, letter keys work, the compact phone list is board-only, and the TV header wording fits. The later changes (Ring Road naming, speech-mode wording, the dice landing over the board and fading as the voice starts, category validation in `decideFinal`) look correct, and `tests/cake.js` covers them.
---

## Fixed in v52

All of the findings above are fixed, and the version is now **v52** (`APP_VERSION`, every `?v=` in `index.html`, and `3d-test.html`).

- **Song matching (`js/quizsongs.js`, `data/hits-3.js`, `data/hits-4.js`, `data/hits-5.js`):** `artistKey()` now indexes every alias in `hit.artistParts`, and `artistFor()` matches candidates through `artistParts` too. Added `Kylie` to the Kylie Minogue lines and `Spice Girl` to the Spice Girls lines. The Kylie question now plays its own song and the Spice Girl question falls back to a Spice Girls hit. New `tests/quizsongs.js` covers both, plus the alias keys.
- **Speech mode (`js/common.js`, `js/games/bluff.js`, `js/games/trivia.js`, `js/games/musicquiz.js`):** `Speech.question()` takes a `force` flag. Automatic question content is quiet in Rules & scores (Bluff no longer reads the word, options or definition; it still explains what to do), while every game's TV **Read again** now forces the question, including Triv Purs and Music Quiz. New `tests/speechmodes.js` covers the helper and all three games.
- **Dice (`js/dice3d.js`):** `stop()` clears `roll_`, so the same roll id can be shown again after a context restore, leave/rejoin or a new game. `tests/snakes.js` now rolls the same id after `stop()`.
- **Snakes removal (`js/games/snakes.js`):** `onPlayersChanged()` forgets removed players' pieces and filters `pending.victims`; if no victims remain it continues the turn instead of getting stuck. `tests/snakes.js` removes a bump victim and checks the remaining player is the one bumped.
- **Test harness (`tests/local.js`):** the two `page.close()` loops now call `Player.leave()` first, and the player-count waits are asserted. The suite passes all 82 checks unmodified.
- **Timing-sensitive tests:** `tests/snakes.js` ignores the idle dice when checking the landed face; `tests/songs.js` waits for the intro text instead of asserting it immediately.

Re-run after the fixes: `node --check` over all JS, data validation, `snakes`, `songs`, `local`, `cake`, `azure`, `eleven`, `hitartists`, `quizsongs`, `speechmodes`, and `e2e` (18/18) all pass.
