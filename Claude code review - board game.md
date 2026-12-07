# Review: Triv Purs — the board game (PR #16, e87faad..9eadb77)

Scope: js/games/cakeboard.js, js/board3d.js, the host.js/player.js/css/index.html changes, tests/cake.js, new trivia questions.

Headline: no blockers. Rules, turn handling, authorization and the flat-board fallback are solid. One performance risk, one small bug, a few UX nits.

## Findings, ranked

1. **Plausible, medium: the 3D board is heavy and never idles.** Measured 1,193 draw calls and 123k triangles per frame (headless Chromium, choose phase). The loop renders every frame for the whole game, with a 2048 PCF shadow map recomputed each frame, antialias, and up to 1.5× DPR (board3d.js:39-41,445-487). Each of the 72 squares is its own mesh with a 6-material array (≈6 draw calls each); the shadow pass likely adds more (inferred, not measured separately). On an older TV laptop this risks jank and fan noise over a 1½-hour game.
   Cheap wins: `renderer.shadowMap.autoUpdate = false` (the scene is static; set needsUpdate when pieces move), merge the static squares into two batches (textured tops, plain sides) or one merged geometry, and drop to 1× DPR. Check the TESTING.md "runs smoothly" item on the real laptop.

2. **Confirmed, low: the first roll after restarting a game that was stopped after exactly one roll shows no dice on the TV (or on one phone).**
   Host.startGame sets `game.gameId = id` (host.js:176), overwriting CakeGame's random `makeId(6)` (cakeboard.js:105). So roll ids are `cake-quick-1`, `cake-quick-2`… in every game. Dice3D never clears `roll_`, and Dice3D.roll returns early on a repeated id (dice3d.js:216); the flat die is suppressed because Dice3D.ready is true (cakeboard.js:463).
   Reproduced: start quick game, roll once, ☰ Menu, start it again, roll → TV shows neither 3D nor flat dice, and one phone misses it too. After a game with 3 rolls, restarting is fine (rolls 1–3 all show). Snakes has the same pattern (snakes.js:64).
   Fix: keep the list id under another name (e.g. `game.listId`) so the game's own random gameId survives, or clear `Dice3D.roll_` in stop().

3. **Confirmed, low: letter keys don't pick a square on a laptop player.** The TV says "Choose A, B or C", but player.js:437 maps A–H only in `grid` layout; the board game uses `list`. Pressing `c` does nothing; pressing `2` works (both reproduced).

4. **Confirmed, low (UX): on a phone, most choices are below the fold.** At 390×760 the huge die picture plus slices bar leave only A–C visible; D–G (7 options from a lane square near the middle) need scrolling. A smaller die in `choose` with ≥4 options would fix it.

5. **Confirmed, low (UX): the TV header truncates the important text.** With 6 category or 7 letter buttons, the header text is ellipsized at 1366×768: "final question: …" hides the "(n of m)" vote count, and "choose…" is cut short.

6. **Confirmed, low: small question pool for a long game.** There are about 50 questions per category, and Triv Purs, Snakes and the board game share the same `bdg-used-<cat>` list (same format, question indexes, so no clash). A full game after other quizzes the same day will start repeating (cakeboard.js:283-292).

7. **Low (design, same as Snakes):** a phone that's briefly disconnected when its turn starts is skipped, including a bonus "roll again" (cakeboard.js:152). If the only other voter drops during the final vote, the category is random.

## Nits
- The `this.auto` path is dead: the script check shows every square and roll gives at least 2 options (cakeboard.js:191-197,403,536).
- Pieces' geometries and materials aren't disposed in detach() or when a piece is rebuilt; markers are (board3d.js:306,337). This is a tiny leak per game.
- gameCardsHtml assumes the "full" entry directly follows the "quick" one (host.js:487-495).
- decideFinal(+value) from the TV doesn't validate the category (unreachable via the UI).

## Checked and fine
- Reproduced: removing the turn player mid-move goes to the next turn and their 3D piece disappears. Removing them mid-vote also goes to the next turn. With no one left to vote, the final question gets a random category and the TV judges it. Play again gives a fresh board: pieces back in the middle, no cherries, camera on the overview. No page errors.
- By reading: authorization (only the turn player or the TV can roll, go or pickcat; the answering player can't judge or vote; skip and reread are TV-only; values are validated); escaping of every user string; destroy() stops the dice and detaches the board; context loss falls back to the flat board.
- Script over every square × roll 1–6: never 0 options (so no stuck choose phase), at most 7 (A–H is enough).
- Data: every row has 5 items, no duplicates, no right answer among the wrong ones; the one "Which of these" question is filtered out. Spot-checked new facts (Teide, Tagus) are correct.
- Version bump consistent (v42 everywhere; three-board takes board3d.js's ?v). Three r187 MIT banner is present in the vendor file.
- tests/cake.js already checks Play again (fresh pieces, no cherries). It has no case for restarting mid-game or removing a player (covered by ad-hoc scripts here; restarting is now in the suite, see below).
- Tests: cake, snakes, local, azure, eleven all pass, 0 FAIL. e2e.js was not run at review time (it was run for the fixes, see below).

---

## Fixed in v43

- **3D performance (1):** the shadows are worked out again only when a piece moves, jumps or gets a cherry, not every frame (`shadowMap.autoUpdate = false` plus `shadowsDirty`). Squares share their geometry and materials, and each is drawn in 3 goes instead of 6. The renderer runs at 1× pixel ratio, and the glow ring no longer casts a shadow. Draw calls, settled on the choose screen: **1,193 before; 378 now, and 725 on a frame that redoes the shadows** (logged and checked in `tests/cake.js`).
  - Checked: after a move, a frozen frame is pixel-identical to one with the shadows forced to redo, so no shadow is left behind.
  - Trade-off: 1× pixel ratio makes letters and icons a little softer on a high-DPI laptop. To undo, set `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))` in `js/board3d.js`.
- **Dice after a restart (2):** `Host.startGame` stores the game-list id as `game.listId` (used by Play again), so each game keeps its own random `gameId` and roll ids never repeat across games. This fixes Snakes too.
- **Letter keys (3):** on a laptop player, a letter key picks the option whose symbol is that letter, in any layout; the grid's A–D still work as before.
- **Phone fit (4):** when the board game offers more than 3 squares, its view sets `compact`. The dice picture is then smaller and the list buttons shorter (only this screen; other games' menus and votes are unchanged). All 7 squares now fit at 390×760 without scrolling.
- **TV header (5):** shorter wording ("pick a letter", "0 of 2 voted", "choosing a category", "🎵 Music: answer out loud!"), so the vote count isn't cut off.
- **Nits:** pieces' 3D geometries and materials are freed when a piece is removed or a game ends, and the TV's final-vote buttons are validated.
- **Not changed:** the question pool (6) needs more questions, not code. The quick skip on reconnect (7) is shared with Snakes and is by design. The dead `auto` path and the Quick/Full pairing in `gameCardsHtml` are harmless.
- **New checks in `tests/cake.js`:** dice on the first roll after a restart, 7 options on screen, a letter key picking the right square, the settled draw-call budget, and that Play again restarts the same variant.
- **Tests:** cake, snakes, local, azure and eleven all pass. `e2e.js` passed 18/18 against a local PeerJS server; one earlier run failed only its check of the order two phones joined in, which is a timing quirk in the test.
