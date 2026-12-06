# Code Review

Review of the **Barnes Family Games** repository (`ab7ed2a`).

## Overall Impression

The architecture is clean and well-suited to its environment: zero build step, single-source-of-truth host state pushed as declarative views to phones, consistent XSS escaping (`esc()`), thoughtful real-world browser workarounds (Safari audio unlock, Firefox fullscreen in-page dialogs, wake lock, PeerJS reconnect/stale-peer guards, and the 400 ms buzz-to-letter tap guard), and strong Playwright test coverage in `tests/`.

---

## High Priority

### 1. Version bump mismatch breaks cache-busting (`v28` vs `?v=27`)
- `js/common.js` (`APP_VERSION`, line 7) is set to `'v28 · 6 Dec 2026'` (from commit `ab7ed2a`), while `index.html` (lines 15, 27–48) still loads `css/style.css` and all JS files with `?v=27`.
- When a cached phone receives `v28` from the TV, `Player.checkVersion()` (`js/player.js`, lines 125–144) reloads `index.html?fresh=...`, which still requests `?v=27` assets from the browser cache and triggers the `"This phone has an old copy of the game"` message.
- **Fix:** Update `?v=27` to `?v=28` on all stylesheet and script tags in `index.html`.

### 2. `" won!"` displayed on phones when nobody scores positive points
- In `BluffGame`, `MusicQuizGame`, and `MusicGame`, `topScorers(scores, pids)` (`js/host.js`, lines 562–566) returns `[]` if all players finish with `<= 0` points (possible in buzz-in `MusicQuizGame`, ladder `MusicGame`, or a 0-score `BluffGame`).
- The TV screens check `this.winners.length ? ... : 'Game over!'`, whereas `Host.overView()` (`js/host.js`, lines 544–558) unconditionally builds `` `${listNames(names)} won!` `` when `!iWon`, showing **`" won!"`** on every phone.
- **Fix:** Handle `winners.length === 0` in `Host.overView()` (e.g., `head: !winners.length ? 'Game over!' : iWon ? ...`).

### 3. Name That Tune `stagePlaying` gets stuck `true` if `audio.play()` is blocked
- In `MusicGame.playStage()` (`js/games/music.js`, line 458), `this.stagePlaying` is set to `true` before calling `playExactly()` (lines 221–249).
- If `a.play()` rejects with a non-`AbortError` (e.g., Safari autoplay block), the `.catch()` clears `timer` without invoking `onDone()`.
- `this.stagePlaying` remains `true`, keeping the TV's `⏩ Play a longer bit` button disabled (line 745) and causing `checkStage()` (line 469) to ignore phone `Play a longer bit` votes until the host manually clicks `▶ Click to play` or `Show the answer`.
- **Fix:** Set `this.stagePlaying = false` in the non-`AbortError` catch path of `playExactly()`. Also note that the `replay` action (line 538) sets `this.stagePlaying = true` without calling `this.h.update()`.

---

## Medium Priority

### 4. Name That Tune game-over text says `"You got X right"` for points
- `MusicGame.viewFor()` (`js/games/music.js`, line 845) returns `` `You got ${this.scores[p.pid] || 0} right.` ``.
- In **Quickest wins** (`this.ladder`), `this.scores` holds points (`6` down to `-2` per song) rather than the number of songs answered correctly.
- **Fix:** Display points in ladder mode (e.g., `You scored ${s} points.`).

### 5. Re-scanning a second music folder shows the previous folder's hit count
- `MusicLibrary.findHits()` (`js/games/music.js`, lines 73–116) resets `this.hitMap = new Map()` at the start, but does not clear `this.hitTracks = []` until line 110 after scanning finishes.
- During a second scan, `renderSetup()` (line 678) renders `${L.hitTracks.length || L.hitMap.size} hits found so far`, showing the previous folder's count until the new scan completes.
- **Fix:** Reset `this.hitTracks = []` at the start of `findHits()`.

### 6. Removing the active player mid-turn in Snakes & Questions
- `SnakesGame.onPlayersChanged()` (`js/games/snakes.js`, lines 350–354) only advances if `this.phase === 'roll' && !this.turnPid`.
- If the TV host removes the current player (`Host.removePlayer`) while it is their turn, `this.turnPid` keeps pointing to the removed player (`this.h.player(this.turnPid)` becomes `undefined`), leaving the header showing `"Waiting for players…"` until the host manually uses `Skip` / judge controls (and in `moving`/`slide`, `this.P(this.turnPid)` creates an orphaned entry in `this.pieces`).
- **Fix:** In `onPlayersChanged()`, if `this.turnPid && !this.h.player(this.turnPid)`, advance via `this.nextTurn()` when in `roll`, `choose`, `question`, or `bump`.

### 7. Snakes & Questions: snakes ending on a full safe square
- `SNAKES_BOARD` has snakes landing on safe squares (`26 → 14`, `37 → 22`, `48 → 34`).
- In `planMove()` (`js/games/snakes.js`, lines 152–155), `there` checks `rest` (`14`, `22`, or `34`), so if a safe square already has 2 pieces on it, moving onto the snake square (`26`, `37`, or `48`) is disabled with `"Square 14 is safe and full"`.
- This preserves the 2-piece cap on safe squares, though it can be surprising when a move like `20 → 26` is blocked because square 14 is full. Clarifying the message (e.g. `"Snake to 14, which is safe and full"`) or deciding whether snakes bypass the cap would make this clearer.

### 8. `Net.host` close-race when a player reconnects quickly
- In `js/net.js` (lines 44–46):
  ```js
  const old = byPid.get(pid);
  if (old && old !== conn) { try { old.close(); } catch { /* ignore */ } }
  byPid.set(pid, conn);
  ```
- If `old.close()` fires its `'close'` event synchronously, `gone()` sees `byPid.get(pid) === old`, deletes `pid`, and fires `onDisconnect(pid)` right before `byPid.set(pid, conn)` and `onMessage(pid, msg)` reconnect the player.
- **Fix:** Call `byPid.set(pid, conn)` before `old.close()`.

---

## Low Priority / Edge Cases

- **Laptop keyboard shortcuts fire behind `InstallHelp` modal (`js/player.js`, lines 376–404):** Unlike `host.js` (which checks `document.getElementById('dialog')`), `player.js`'s `keydown` listener does not check whether `#installHelp` is open, so pressing `1–4` or `Enter` on a laptop while reading the Home Screen instructions activates buttons underneath.
- **`Speech.say(..., { finish: true })` drops `finish` when queued (`js/common.js`, lines 131–141):** When `waitTimer` fires after an earlier `finish` utterance ends, it calls `this.say(text)` without forwarding `{ finish }`.
- **Blob URL leaks in `AzureVoice.cache` (`js/azure.js`, lines 112–137):** `URL.createObjectURL(b)` URLs are never revoked via `URL.revokeObjectURL()` when entries are evicted at `cache.size > 300` or cleared in `save()`, `forget()`, `setVoice()`, or `setStyle()`.
- **Literal combining diacritics in regex (`js/games/blind.js`, line 22):** `.replace(/[̀-ͯ]/g, '')` uses bare combining characters instead of `\u0300-\u036f` (unlike `js/hits.js`, line 13), which can be corrupted by editors or formatters.
- **Unrestricted host actions (`js/games/trivia.js` lines 128–130, `js/games/bluff.js` lines 64–74, `js/games/musicquiz.js` lines 94–96):** Unlike `SnakesGame` and `MusicGame`, `reveal`, `showOptions`, `toVote`, and `reread` do not check `p.host` (not exposed in phone UIs, so low risk in a family game).
- **15s `loadAndPlay` timeout not cleared (`js/games/music.js`, line 321):** `setTimeout(() => done(false), 15000)` is not cleared when metadata loads or on `destroy()` (benign because `settled` prevents double-resolution, though clearing it is tidier).

---

## Maintainability & CSS Cleanup

- **Duplicated quiz logic:** `TriviaGame` (`js/games/trivia.js`) and `MusicQuizGame` (`js/games/musicquiz.js`) share nearly identical `draw()`, `answerTilesHtml`, `maybeReveal()`, and `BuzzRound` wiring, and `MusicGame` (`js/games/music.js`, lines 723–729) repeats the same 4-tile answer grid markup. Extracting shared helpers for the 4-tile grid and `draw()` would remove ~80 lines of duplication.
- **Overridden / unused rules in `css/style.css`:** Version-by-version overrides (`.pbtns.letters`, `.countdown-bar`, `.ver-inline`, `.ver`, `.mboard`, `.mb-*`, `.voice-row select`, `.joinbox`, `.lobby .gamecard`) and unused selectors from earlier layouts (`.sl-side`, `.sl-turn`, `.sl-main`, `.sl-moves`, `.sl-q`, `.sl-news`, `.sl-homes`, `.sl-home`, `.cat-grid`, `.cat-tile`, `.wedges`, `.big-wedges`) can be consolidated to make the stylesheet easier to follow.
