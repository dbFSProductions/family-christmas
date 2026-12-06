# Code Review 2 — Review Fixes & Three.js 3D Dice

Reviewed:
- **`main`** at `67695bf` (Three.js 3D dice in `js/dice3d.js`, `3d-test.html`, `vendor/three-dice.min.js`, and Snakes & Questions board/piece updates in `js/games/snakes.js` and `css/style.css`)
- **`origin/claude/sharp-dirac-alak09`** at `a2d60af` (commits `a4c0814` and `a2d60af` fixing the issues from `Antigravity code review.md` and `ergo review.md`)

---

## 1. Branch State (Important Before Merging)

- **The review fixes are not on `main` yet.** `a4c0814` and `a2d60af` are on `origin/claude/sharp-dirac-alak09` (branched from `bfde968`), while `main` (`67695bf`) only has the 3D dice PRs (`#6`–`#11`) merged on top of `bfde968`.
- **Merge compatibility:** A `git merge-tree` check between `main` and `origin/claude/sharp-dirac-alak09` shows no textual conflicts.
- **Version bump needed when merging:** Both `main` and `origin/claude/sharp-dirac-alak09` independently bumped `APP_VERSION` (`js/common.js`) and `?v=` (`index.html`) to `v34`. Once `origin/claude/sharp-dirac-alak09` is merged into `main`, bump `v34` to **`v35`** (in `js/common.js`, `index.html`, `3d-test.html`, and `js/dice3d.js` line 26) so devices that already cached `v34` fetch the review fixes.

---

## 2. Review of Claude's Bug Fixes (`origin/claude/sharp-dirac-alak09`)

All major findings from both earlier reviews are addressed cleanly and accurately:

### Verified Fixes
- **Cache-busting & text wrapping (`index.html`, `js/common.js`, `css/style.css`):** `?v=` numbers match `APP_VERSION`; `.bluff-opt .txt` and `.pbtn .lbl` have `min-width: 0; overflow-wrap: anywhere;` to prevent 140-character Bluff entries from overflowing.
- **Timer cancellations & host authorization (`js/games/bluff.js`, `trivia.js`, `musicquiz.js`, `music.js`):**
  - `maybeAdvance()` and `maybeReveal()` now unconditionally `clearTimeout(...)` before checking whether everyone has submitted/answered.
  - Non-host phones can no longer invoke TV-only actions (`toVote`, `reveal`, `showOptions`, `reread`, `nextStage`, `replay`, `skip`, `unblock`).
- **Name That Tune races & scoring (`js/games/music.js`, `data/hits-3.js`):**
  - `newQuestion()` clears `revealTimer` and `stageTimer`, resets `stagePlaying = false`, and checks `gen !== this.qGen` after `await this.loadAndPlay(t)`.
  - `loadAndPlay()` clears its 15 s `giveUp` timeout inside `done()`.
  - `playExactly()` resets `this.stagePlaying = false` when `play()` fails with a non-`AbortError`, and `checkStage()` pauses automatic progression while `this.playBlocked` is true.
  - `replay` clears `stageTimer` and calls `this.h.update()`.
  - `MusicLibrary.findHits()` clears `this.hitTracks = []` at the start of a scan.
  - `Band Aid` and `Band Aid II` are split in `data/hits-3.js`, and `buildHitQuestion()` filters `x.titleKey === h.titleKey` so another recording of the same song isn't used as an artist distractor.
  - Ladder end screen on phones now reports points instead of `"You got X right"`.
- **Zero/negative scores & end screens (`js/host.js`, `js/games/musicquiz.js`):**
  - `topScorers()` allows a negative winning score when players aren't all tied, while returning `[]` if everyone is tied at `<= 0`.
  - `Host.overView()` shows `'Game over!'` instead of `' won!'` when `winners` is empty.
  - `MusicQuizGame.scoreSpeech()` skips announcing a leader when `n <= 0`, and stores `letter: L` so timeouts show `'Too slow!'` instead of `'Wrong letter!'`.
- **Reconnects, `pid` validation, countdowns & shortcuts (`js/net.js`, `js/host.js`, `js/player.js`, `js/common.js`):**
  - `Net.host` updates `byPid.set(pid, conn)` before calling `old.close()`.
  - `Net.join` guards connection callbacks and `openTimer` with `current = () => conn === c && !stopped`.
  - `Host.onMessage` validates `pid` with `/^[a-z0-9-]{1,40}$/i`.
  - `Host.render()` only defers redraws while an Azure input/select is focused if `this._drawnGame === this.game`.
  - `Player.startCountdown()` persists `{ id, end }` in `idStore` (`bdg-countdown`) across page reloads.
  - Both `host.js` and `player.js` ignore modified keys (`Ctrl`/`Cmd`/`Alt`) and suppress shortcuts when `#installHelp` or `#dialog` is open; `Dialog` no longer overrides `Enter` when a specific dialog button (`Cancel`) has focus; `Speech.say` forwards `{ finish }` when dequeuing.
- **Azure & Blind regex (`js/azure.js`, `js/games/blind.js`):**
  - `AzureVoice` adds a 60 s `failedAt` cooldown in `active()`, restores the previous working key/voices if a newly entered key fails `loadVoices()`, and revokes cached Blob URLs via `release()` after a 60 s delay.
  - `Blind.letters()` uses `/[\u0300-\u036f]/g` instead of literal combining characters.
- **Snakes player removal (`js/games/snakes.js`):**
  - `startTurn()` records `turnIdx`, `nextPid()` resumes from `turnIdx - 1` if `turnPid` was removed, and `onPlayersChanged()` advances the turn if `turnPid` is removed during `roll`, `rolling`, `choose`, `question`, or `bump`.

### Minor Remaining Notes on the Fixes
- **Azure `clearCache()` runs before checking the new key (`js/azure.js`):** In `save()`, `this.clearCache()` runs before `loadVoices()`. If the new key fails and `prev` is restored, previously cached audio clips are still discarded (low impact: they are just re-fetched if replayed).
- **Snakes `this.pending` on mid-bump removal (`js/games/snakes.js`):** If the active player is removed during `phase === 'bump'`, `startTurn()` doesn't clear `this.pending` (harmless since `pending` is only read when `phase === 'bump'`, though `this.pending = null` in `startTurn()` is cleaner).

---

## 3. Review of the New Three.js 3D Dice & Snakes Visuals (`main`)

### What Works Well
- **Bundle & lazy loading (`js/dice3d.js`, `vendor/three-dice.min.js`):** Three.js r187 is custom-bundled with `esbuild --target=safari15` (~533 KB), loaded lazily only on the TV when a Snakes game starts (`Dice3D.load()`), and never downloaded by phones.
- **Graceful fallback & diagnostics (`js/dice3d.js`, `3d-test.html`):** Missing WebGL or older-browser parse errors leave `Dice3D.ready === false`, seamlessly falling back to `.sl-die.rolling`. `3d-test.html` cleanly separates raw WebGL detection from Three.js initialization.
- **Scripted tumble & slow-device handling:** Pre-orienting `final` with `setFromUnitVectors` + random Y-axis yaw, clamping per-frame `t` progress to `STEP = 50` ms, keeping the 3D dice visible during `choose`/`nomove` until the player acts or `HOLD` expires, and using `++Dice3D.rolls` across games (`ab90d7e`) are all well thought out.
- **Board & piece upgrades (`js/games/snakes.js`, `css/style.css`):** Separating `.sl-token` and `.sl-shadow` for hop/slide arcs, `--cell` pixel sizing for Safari 15 compatibility, SVG cast shadows without expensive `feGaussianBlur` filters, and moving the `1`/`2` badge on `.sl-stack.n2` when two pieces share a square all look solid.

### Issues Found in the 3D / Snakes Changes

1. **`SnakesGame.destroy()` does not stop `Dice3D` (`js/games/snakes.js`, line 67)** — *Medium*
   - If the TV operator stops the game (`☰ Menu`) or restarts while the 3D dice is rolling or in its 900 ms `HOLD` phase, `SnakesGame.destroy()` clears `this.timer` and `this.dieTimer`, but never calls `Dice3D.stop()`.
   - As a result, the 3D dice stays visible over the main lobby or the next game until its `HOLD` + fade or `safety` timer expires.
   - **Fix:** Call `Dice3D.stop();` inside `SnakesGame.destroy()`.

2. **`Dice3D.resize()` renders a hidden WebGL scene (`js/dice3d.js`, lines 121–130 & 173–178)** — *Low*
   - `Dice3D.stop()` leaves `this.roll_` set to the finished roll object. `Dice3D.resize()` checks `if (this.roll_) this.draw();`, so resizing the TV browser window during any other game still triggers WebGL draws on the hidden `.dice3d` canvas.
   - **Fix:** Check `if (this.roll_ && this.cv.classList.contains('on')) this.draw();` (or `if (this.raf && this.roll_) this.draw();`) in `resize()`.

3. **Minor defensive guards in `js/dice3d.js`** — *Low*
   - `roll(id, value)` (line 139): if `value` is ever outside `1..6`, `face` is `-1` and `this.NORMALS[face]` throws `TypeError`; adding `if (face < 0) return;` avoids crashing.
   - `tick()` (line 182): guarding `if (!r) return;` inside the `requestAnimationFrame` callback avoids a `TypeError` if `roll_` is ever cleared while a frame is queued.
   - `load()` (lines 33–35): `window`'s `'error'` listener (`onErr`) is removed on `s.onload`, not on `s.onerror`.
   - `load()` (line 26): `s.src = 'vendor/three-dice.min.js?v=34'` hardcodes `?v=34` separately from `APP_VERSION` / `index.html`.

4. **`3d-test.html` minor notes** — *Low*
   - Line 55 interpolates the WebGL `gpu` string into `innerHTML` without HTML escaping.

5. **Leftover `container-type: size` on `.sl-cell` (`css/style.css`, line 559)** — *Low*
   - Piece sizing in `.sl-stack` was migrated from `cqmin` to `--cell` (`js/games/snakes.js` line 641) for Safari 15, so `container-type: size;` on `.sl-cell` is no longer used and can be removed.

---

## 4. Checks Run

- `node --check js/*.js js/games/*.js` on `main` (`67695bf`): **passed** for all JS files.
- Playwright suites (`tests/local.js`, `tests/snakes.js`, `tests/azure.js`, `tests/e2e.js`) could not be run in this environment because `playwright` is not installed.
