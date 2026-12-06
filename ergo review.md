# Code review

Reviewed the whole repository at `ab7ed2a` on `main`.

## Main findings

1. **Release blocker: v28 still loads v27 assets.**
   `js/common.js:7` declares `v28`, but all 23 stylesheet/script URLs in `index.html:15,27-48` still use `?v=27`. Phones can therefore run a mixture of old and new files or fail to update reliably. Change every `?v=27` to `?v=28`.

2. **Auto-advance timers are not cancelled when their conditions become false.**
   This pattern exists in `js/games/trivia.js:140-145`, `js/games/musicquiz.js:116-122`, `js/games/bluff.js:78-83,121-126`, and `js/games/music.js:568-573`.
   A concrete reproduction: in Bluff, everyone submits, then one player taps **Change my bluff** within the 1.2-second window. Voting still starts without their bluff. Reconnects or new players can similarly cause early reveals. Clear the timer unconditionally before checking whether to re-arm it.

3. **TV-only actions are not authorized.**
   A crafted phone action can call `reveal`, `showOptions`, `toVote`, `nextStage`, `replay`, etc. without being the host:
   - `js/games/trivia.js:128-130`
   - `js/games/musicquiz.js:94-96`
   - `js/games/bluff.js:64-74`
   - `js/games/music.js:537-539,548-551,558-559`
   These actions should require `p.host`; Snakes already handles this correctly.

4. **Name That Tune has several timing/state races.**
   - `skip` does not clear `revealTimer` or `stageTimer` (`js/games/music.js:540,552`). If the replacement loads quickly, the old timer can reveal the new song immediately or advance its clip stage. Clear both timers in `newQuestion()`/skip.
   - The stage timer can also fire after everyone has answered or during replay (`js/games/music.js:468-476,538`).
   - `loadAndPlay()` and `unlockAudio()` callbacks are not scoped to a particular load/game (`js/games/music.js:278-322`), so a late callback can act on a newer track. Use a generation token and clear stale handlers/timeouts.
   - If playback is blocked, `playStage()` leaves `stagePlaying` true (`js/games/music.js:241-248,455-464`), preventing automatic progression until manual intervention.

5. **Winner handling breaks with zero/negative scores.**
   `topScorers()` returns `[]` whenever the maximum is zero (`js/host.js:562-566`), so a negative-scoring player never wins even when they have the highest score. Separately, `overView()` renders **`" won!"`** when `winners` is empty (`js/host.js:544-558`). Handle negative scores as valid winning scores and render a neutral "Game over" when there are no winners.

6. **Reconnect and identity handling are fragile.**
   - `js/net.js:44-46` closes the old connection before installing the replacement. PeerJS can emit `close` synchronously, causing a spurious disconnect that can trigger the timer bugs above. Set the new mapping first and ignore events from superseded connections.
   - `js/net.js:109-145` can also close a still-negotiating replacement connection during retries; handlers should be bound to local peer/connection instances and all timers cleared.
   - Arbitrary pids are accepted and used as plain-object keys (`js/host.js:92-105`, `js/games/trivia.js:142`). A pid such as `__proto__` makes `pid in answers` true immediately. Bind one validated pid per connection and use `Map`, `Object.create(null)`, or `Object.hasOwn()` for per-player state.

7. **Keyboard shortcuts can activate the wrong action.**
   `js/player.js:376-404` ignores Ctrl/Cmd/Alt, so shortcuts such as Ctrl+1 or Cmd+R can answer a question and suppress the browser action. `js/common.js:294-304` makes Enter choose the dialog's primary action even when Cancel has focus. Ignore modified keys, suppress shortcuts under overlays, and preserve native focused-button behaviour.

8. **The phone's buzz countdown is not authoritative after a late view or reload.**
   The TV starts timing at `js/games/blind.js:127`, but the phone always receives a fresh 10,000 ms (`js/games/blind.js:161`). A delayed/reloaded phone can display time remaining after the TV has already failed it. Send `remaining()` or an end timestamp instead.

## Smaller confirmed issues

- `js/games/musicquiz.js:63,320-323` stores a timeout without its letter, so the reveal incorrectly says **"Wrong letter!"** instead of "Too slow!".
- `js/games/music.js:845` reports ladder points as **"You got X right"**, including negative values.
- Azure failure handling keeps retrying Azure because `active()` ignores `ok` (`js/azure.js:29-30,150-158`), and saving a bad key overwrites the previous working configuration (`js/azure.js:39-47`).
- The TV menu overflows at 1366x768 and 1280x720 with eight players; this is also caught by `tests/local.js:70-77`.
- A 140-character unbroken Bluff answer can overflow because `.bluff-opt .txt` and `.pbtn .lbl` lack wrapping rules (`css/style.css:168,225`).
- Band Aid II's "Do They Know It's Christmas?" resolves to the 1984 Band Aid entry (`data/hits-3.js:198`, `js/hits.js:78-83`).
- `Host.render()` can remain stuck on the lobby if a player starts a game while the TV operator has an Azure input focused (`js/host.js:331-335`).

## Test results

- `node --check`: passed for all JavaScript files.
- `tests/snakes.js`: **all passed**.
- `tests/azure.js`: **all passed**.
- `tests/local.js`: fails the three menu-fit checks above. It then cascades because its `page.close()` approach leaves the closed local players marked active; replacing those calls with an explicit `Player.leave()` allows the remaining checks to pass. This is a test-harness issue.
- `tests/e2e.js` was not run because it requires the local PeerJS server setup.
