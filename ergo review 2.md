# Follow-up review: review fixes and the 3D dice

Reviewed:

- **`main` at `67695bf`** — the Three.js dice and Snakes graphics changes.
- **`origin/claude/sharp-dirac-alak09` at `a2d60af`** — commits `a4c0814` (review fixes) and `a2d60af` (follow-ups).
- A test merge of `a2d60af` into `main`, which applies cleanly.

## Important: the fixes are not on `main` yet

The fix commits are on a side branch; `main` only has the 3D/Snakes PRs. Until that branch is merged, the live game still has the old timer, authorization, scoring and other bugs.

There is also a **version collision**: both `main` and the fix branch call themselves **v34**. Merging the fix branch leaves `APP_VERSION` and the `?v=` URLs unchanged, so devices that already cached v34 may not fetch the fixes. Bump to **v35** as part of the merge.

The fix branch itself also has inconsistent version references:

- `js/common.js:7` and `index.html` use **v34**;
- `3d-test.html:41` loads `js/dice3d.js?v=33`;
- `js/dice3d.js:26` loads `three-dice.min.js?v=33`.

`main` has all of these at v34. When merging, update the version in `js/common.js`, every `?v=` in `index.html`, the dynamic loader in `js/dice3d.js`, and `3d-test.html` (and add the last two to the README's versioning checklist).

## Fixes that look correct

- The auto-advance timer fixes in Trivia, Music Quiz, Bluff and Music now clear the old timer before re-checking their conditions. I reproduced the Bluff "Change my bluff" case and it stays in the write phase correctly.
- TV-only actions are now host-only in Trivia, Music Quiz, Bluff and Music.
- `topScorers()` now allows a highest negative score, and `overView()` shows **Game over** instead of **" won!"** when there is no winner.
- Music's skip/new-question path clears `revealTimer` and `stageTimer`; replay clears the stage timer; the playback-error path clears `stagePlaying`; `MusicLibrary.findHits()` clears the old hit count.
- The synchronous `Net.host` close race is fixed by setting `byPid` before closing the old connection.
- The Bluff timer, host action, keyboard modifier, dialog Enter, Azure cooldown/key restoration, Band Aid II data, and text-wrapping fixes are all present.
- `Host.render()` now redraws when a game starts/ends even if an Azure field had focus.

## Remaining / new issues

### 1. The pid validation is incomplete (game integrity)

`js/host.js:93` accepts any alphanumeric pid up to 40 characters. That still allows inherited object keys such as **`constructor`**, **`toString`**, **`hasOwnProperty`** and **`valueOf`**.

I injected `constructor` and `toString` as pids on the fix branch: they passed validation, and `pid in this.answers` was true without either player answering, which schedules an early reveal. Bluff's `subs` has the same problem.

Use prototype-free state objects (`Object.create(null)` or `Map`) and/or `Object.prototype.hasOwnProperty.call(...)` for all per-player lookups. Also bind one pid per connection: currently a peer can send `hello` again with another pid, leaving the old `byPid` entry behind. Names used as trophy keys should get the same treatment.

### 2. Name That Tune's old audio callback can still start the new track (reproduced)

The new `qGen` check in `newQuestion()` runs only after `await loadAndPlay(t)`. Inside `loadAndPlay()` (`js/games/music.js:302-325`), the metadata callback still checks only `this.dead` before awaiting `soundStart()` and then calling `startLadder()` / `playClip()`.

I simulated a slow `soundStart()` for track A, started track B, then let A's callback finish: `startLadder()` ran twice for B. A stale load can therefore restart or interfere with the current song after a timeout/skip.

Pass the generation into `loadAndPlay()` (or give each load its own token), check it after every await and before starting playback, and invalidate the metadata handler on timeout/replacement. `unlockAudio()` has the same lack of ownership of its async callbacks.

### 3. Reconnect retry can still kill a slow handshake

`js/net.js:114-115` reconnects a disconnected peer and schedules `connect()` after two seconds. If the new WebRTC connection is still negotiating, `connect()` closes it because `conn.open` is false, then starts another. `reconnect()` (`js/net.js:158-162`) has the same problem: it closes the old connection before clearing `conn`, so a synchronous `close` can pass the `current()` check and schedule another retry. The peer error handlers also still use the mutable outer `peer`, so a late event from an old peer can affect its replacement.

Capture the peer identity in each handler, clear `retryTimer` when deliberately reconnecting, and avoid scheduling a second connect attempt while one is already in progress; let the connection's own timeout handle a failed handshake.

### 4. The phone countdown fix only covers reloads

`Blind.phoneView()` still sends `ms: Blind.SECONDS * 1000` (`js/games/blind.js:161`). Persisting the end time in `js/player.js:242-249` fixes a reload **after** the phone has received the turn, but a view that first arrives several seconds late still starts a fresh 10-second countdown while the TV's official timer may be nearly over.

Send the TV's `remaining()` value (or an end timestamp) in the view.

### 5. Two keyboard paths still activate the wrong control

- `js/host.js:303-308` still presses `[data-primary]` on Enter/Space even when another button (for example **Back to the games menu**) has focus.
- In the phone buzzer view, Space/Enter while **Play it safe** is focused is captured by the global buzzer shortcut and sends **buzz**, rather than activating the focused button (`js/player.js:395-399`).

Ignore these shortcuts when the event target is an interactive control (`button`, `a`, etc.), unless it is the intended target.

### 6. Snakes removal is only partly handled

`js/games/snakes.js:356-363` now advances the turn for removals during `roll`, `rolling`, `choose`, `question` and `bump`. A removal during `moving` or `slide` still lets the removed player's move finish; it can even call `finish()` with a pid that is no longer in `Host.players`, producing "Someone wins!" with no trophy. (`pause` is not affected: the move has already finished and the next-turn timer recovers.)

This is currently latent because the remove button is only shown in the lobby, but the game callback is a public path. Handle/cancel all in-flight phases, and clear `this.pending` when advancing.

### 7. Earlier issues still present

- `Blind.playersChanged()` (`js/games/blind.js:143-147`) still leaves disconnected players in the visible buzz queue until the current turn ends.
- Classic Name That Tune starts its clip/fade timer before playback begins, so buffering on a NAS shortens the audible clip.
- `Snakes.startTurn()` can still tell a replacement player **"Roll again!"** after the player who earned it disconnects (`js/games/snakes.js:274`).
- Snakes turn order can skip a player after multiple removals: `turnIdx` is captured when the turn starts (`js/games/snakes.js:90`), but removing earlier players shifts the indices. Refresh it in `onPlayersChanged()` while the current player is still present.
- `AzureVoice.forget()` clears the key/cache but does not stop audio already playing.
- Azure's cooldown is not armed when `loadVoices()` itself fails (`js/azure.js:104-108`): `ok` becomes false but `failedAt` stays unchanged, so the first speech after a bad stored key can still try Azure and wait for the timeout. Set `failedAt` in that catch too.

## The new 3D code

The overall approach is good: Three.js is lazy-loaded only on the TV, the flat dice remains the fallback, the custom bundle is local and licensed, and the dice layer is outside the host's redraw area.

In headless Chromium the `3d-test.html` page reached `ready`, rolled and hid the dice with no page errors. With WebGL disabled it failed cleanly and showed the fallback guidance.

Issues to address:

1. **`SnakesGame.destroy()` does not stop the dice** (`js/games/snakes.js:67`). Leaving Snakes mid-roll can leave the dice over the lobby/next game until its hold/safety timer expires. Call `Dice3D.stop()` (or `hide()`) from `destroy()`.
2. **Hidden-scene rendering on resize** (`js/dice3d.js:121-130,173-178`). `stop()` leaves `roll_` set, so `resize()` still calls `draw()` while the canvas is hidden. Gate on `this.raf` / the `on` class, or clear `roll_` in `stop()`.
3. **Top-row hops/bumps can be clipped.** `.sl-board` has `overflow: hidden` (`css/style.css:481`), while `playPieceAnim()` lifts top-row pieces by up to `0.6 * ch` for a hop and `1.1 * ch` for a bump (`js/games/snakes.js:595-599`). On a 1366×768 board that is enough for a bumped piece to leave the board entirely at the top of its arc. Cap the lift using the piece's position and the board's top edge, or render the moving piece in an unclipped overlay; test squares 41–50.
4. **A lost WebGL context leaves 3D enabled but blank.** `js/dice3d.js:47-57,86-91` never handles `webglcontextlost`. `Dice3D.state` remains `ready`, Snakes keeps suppressing the flat die, and rolls render to a dead canvas. On context loss, stop the dice, leave the `ready` state and trigger a Snakes redraw; optionally reinitialise when the context returns.
5. **Version/error-handling details in the loader**:
   - the fix branch's `?v=33` loader references are stale relative to the v34 app (see above);
   - `s.onerror` reports "couldn't download" even when the script downloaded but failed to parse/run, and does not use the captured `scriptError`;
   - the window `error` listener is removed on load but not on failure;
   - `roll()` should reject values outside 1–6 before indexing `NORMALS`, and `tick()` should guard against a missing `roll_`.
6. `3d-test.html:48-59` reports "WebGL works" for WebGL 1, but the bundled Three r187 renderer requires WebGL 2. Distinguish WebGL 1-only browsers in the diagnostic instead of saying "something else stopped it".
7. `3d-test.html:55` interpolates the WebGL renderer string into `innerHTML` without escaping. Low risk, but it should use text nodes or `esc()`-style escaping.

## Tests

On the fix branch:

- `node --check` over all JS: **passed**.
- `tests/snakes.js`: **all passed**.
- `tests/azure.js`: **all passed**.
- `tests/local.js`: still fails the three menu-fit checks at 1366x768 / 1280x720, then cascades because `page.close()` leaves local players marked active. With an explicit `Player.leave()` in the test, only the three menu-layout failures remain. This needs both a layout fix and a test-harness fix.
- `3d-test.html`: **ready and rolled successfully** in headless Chromium; **failed gracefully** with WebGL disabled.
- Custom reproductions confirmed the `constructor`/`toString` pid problem and the stale `loadAndPlay()` callback.
- `tests/e2e.js` was not run because it needs the local PeerJS server setup.

There are still no automated regression tests for the new fixes or the 3D path; adding a Playwright check for `3d-test.html` and the Snakes fallback would be worthwhile.
