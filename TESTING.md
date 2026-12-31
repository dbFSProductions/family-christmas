# Testing before a games night

The automated check (`tests/e2e.js`, see the bottom of this page) covers the
connections and game logic in desktop Chrome. Everything below needs **real
devices on your home Wi-Fi**, so it can only be checked by hand.

## Before you start

New changes arrive as pull requests. The live (GitHub Pages) link only gets
them once the pull request is merged into `main`. After merging, wait
about 10 minutes and **reload the page on the TV and on every phone**.
The quickest way to see you're on the new version is section 3: on the old
version, a removed player is back within 5 seconds.

## What you need

- The **TV laptop**, plugged into the TV, with the music drive (NAS) reachable.
- At least **one iPhone or iPad** and **one Android phone**. Add any laptop someone will play on.
- The real **https link** (GitHub Pages). Don't use `?local`: it skips the real connection code.
- About **45 minutes**. Have a second person if you can.

Tick each box as you go. If something fails, write down which device, which
browser and what was on screen.

---

## 1. Joining (10 min)

- [ ] TV laptop: open the link, choose **📺 This is the TV screen**. The pill says **Online** within about 10 seconds.
- [ ] Press the four-corners button (top right): the TV goes full screen, everything fits without scrolling, and the corners turn inwards. Press it again, or Esc, to leave: they point outwards again. **In Firefox too:** in full screen, try **☰ Menu** during a game (an in-page "Stop the game?" box should appear), a few answer buttons, and **Next**. Note any button that does nothing.
- [ ] iPhone: scan the QR code with the **Camera app**. The page opens and the join form already has the code filled in.
- [ ] Android: scan the QR code (Camera or Google Lens). Same result.
- [ ] **Before the Android phone joins:** change the filled-in code to `ZZZZ` and press Join. It says "Can't find that game".
      Press **Change name or code**. The join form **stays put** while you type slowly for 15 seconds. *(It used to flicker back.)*
      Then put the right code back in and join.
      (Do this before the phone's first proper join: once a phone has joined, it goes straight back into the game whenever it's reopened.)
- [ ] Each phone: type a name and join. The name appears on the TV with a token and a green dot.
- [ ] **Home Screen (iPhone):** tap **📲 Put the game on your Home Screen** and follow the steps. The icon is a 👑 gold crown called *Three Kings*. Opened from the icon there's no Safari address bar. Type the name and code and join. The screen **stays awake** for 2 minutes with the phone untouched.
- [ ] **Home Screen (Android):** same in Chrome. The game opens full screen from the icon.

## 2. Staying connected (10 min)

- [ ] **Lock a phone** during a quiz question, **with at least one other player still to answer**. Wait 30 seconds, then unlock it. Within about 10 seconds it shows the current question again, and its earlier answer is still selected. (If everyone else has already answered, the TV moves on without the locked phone after about 13 seconds. That's expected: the phone then shows the answer screen.)
- [ ] **Switch apps** on the iPhone (e.g. open Messages), then come back. It reconnects by itself.
- [ ] Put a phone in **Airplane mode** for 30 seconds, then turn it off again. (Turning just the Wi-Fi off doesn't work as a test: the phone carries on over mobile data.) The phone shows "Reconnecting to the TV…", then carries on. The TV shows that player greyed out and then back.
- [ ] While a question is waiting on that player, the TV moves on once they're greyed out. It doesn't wait forever.
- [ ] **Refresh the TV page.** It comes back with the **same code** (it may say "Waiting for code to free up…" for a bit). Every phone reconnects by itself, without anyone re-typing anything.
- [ ] If the TV still says "Waiting for code to free up…" after about 15 seconds, a **New code** button appears and **stays visible**. Pressing it gives a working new code, and the pill stays **Online**. *(The button used to flash up for only a split second.)* Everyone then has to **scan the new QR code** to rejoin.
- [ ] Leave the phones idle on the lobby for 5 minutes. The screens stay awake and connected.

## 3. Removing a player (2 min)

- [ ] On the TV lobby, press **✕** next to a player. The phone shows "You were removed from the game".
- [ ] Wait **30 seconds**. The player does **not** come back on the TV. *(They used to reappear within 5 seconds.)*
- [ ] On the phone, press **Join again**. They're back on the TV.

## 4. Speech on the TV (5 min)

- [ ] Press **◀ ▶** beside the voice list: each press switches voice and reads a sample question.
- [ ] Choose **🗣️ Rules & scores**, then play a few turns of the board game: the TV says whose turn it is, the rules and the scores, but **not the questions**; the other phones say "Read this out to …".
- [ ] 🤥 Bluff: each new word is read a phrase at a time with a clear pause: "Word 1." … the word … "What does it mean?" … "Make up a convincing definition."
- [ ] 🧠 Music Quiz — buzz in: the rules are read out **in full** before the first question appears (no cut-off, no odd noise at the end).
- [ ] ElevenLabs voice: start the board game and listen to the opening lines: no "err" or "aoah" between sentences. (If it still happens, note which **Mood** is chosen.)
- [ ] On the TV menu, open the **Voice** list. It lists the laptop's English voices. Pick one, and it says "Hello! This is my voice." **▶ Test**, **🐢 Slower** and **Faster** all work. Reload the TV page: the choice is remembered.
- [ ] Try the same in **Edge** if the TV laptop has it: the "(Natural)" voices should sound much better.
- [ ] **☁️ Azure:** press **☁️ Azure**, paste your key and region, and press **Save**. It says "Connected" and lists English voices; pick one and press **▶ Test**. Play a few quiz questions: the Azure voice reads them. Reload the TV page: still connected. Unplug the internet briefly and press **🔊 Read again** during a question: the laptop voice reads it and the menu says Azure stopped working.
- [ ] **🎙️ ElevenLabs:** press **🎙️ ElevenLabs**, paste your API key and press **Save**. It says "Connected" and lists voices; press **▶** a few times (each plays the voice's own sample) and **🔊 Test**. **Mood** starts on **calmly**. Try **Mood ▸ calmly** and **Mood ▸ shouting excitedly**: they should sound clearly different, and the voice should never say the mood words out loud. Play a few quiz questions: the ElevenLabs voice reads them. Reload the TV page: still connected.

Set **🔊 Questions + answers** on the TV menu, then:

- [ ] Triv Purs: the question and all four answers are read out in full, in a British voice.
- [ ] Bluff: when voting starts, **every** option is read out, down to "Vote now." *(Chrome's best voices used to stop partway through long speech. It's now read a sentence at a time. Check there are no odd long gaps.)*
- [ ] Press **☰ Menu** on the TV just after the last person answers a question. The TV stays quiet in the lobby: no answer is read out.
- [ ] Try **🔇 Off**: nothing is said.

## 5. Name That Tune (15 min)

Ideally do this **in Safari and in Chrome** on the TV laptop. Safari is the one to watch: it blocks sound that doesn't start straight from a click.

- [ ] Connect to the NAS in Finder / File Explorer, then **📁 Choose a music folder** and pick the whole music folder.
      In **Chrome or Edge**, the TV shows **"Looking through your music folder…"** with the number of songs found so far going up, and the folder it's in. In **Safari**, it shows **"Opening your music folder…"** with a moving bar and the time. Then the hit search (second bar) starts.
- [ ] In Chrome, while it's looking, turn the laptop's Wi-Fi off. Either the TV says **"The music drive has stopped answering"** after about 30 seconds and offers to use the songs found so far, or it finishes early and warns that some folders couldn't be read. Write down which.
- [ ] Press **📁 Choose a music folder** again and **Cancel** the folder window. The TV goes back to the setup screen. (In older browsers it may stay on "Opening…": press its **Cancel** button.)
- [ ] Note how long the scan takes and how many hits it finds. Do the counts per decade look sensible?
- [ ] Press **▶ Start**. **The very first song is audible.** *(Start now unlocks the sound on its click.)*
- [ ] If the first song is silent, a red bar should say "The browser stopped the song from playing" with a **▶ Click to play** button. Click it: the song plays. Write down which browser this happened in.
- [ ] **⏱ Quickest wins** (default): the first clip is **half a second** of actual music (or 1 second if *First clip: 1 second* is chosen), not silence at the start of the track. Players who don't know it tap **🎧 Play a longer bit**; once everyone has answered or asked, it plays 2 seconds, then 4, 8 and 16. Answering after half a second scores 6 (after 1 second, 5), the fastest right answer gets ⚡ +1, a wrong answer is −2, and changing an answer later costs 2. Check that songs which fade in still start on sound.
- [ ] Play 5 songs. Check **⏮ Play this bit again**, **⏩ Play a longer bit**, **Show the answer**, **Skip this song** and **Keep listening** on the answer screen.
- [ ] Switch to **🎧 Classic** in setup and play 2 songs: the old 20-second clips with **⏮ Play again** and **⏸ Pause**.
- [ ] Do the multiple-choice answers make sense? Are the wrong answers plausible, with no duplicates? Note any song that's wrongly named or in the wrong decade.
- [ ] Press **☰ Menu** while it says "Finding a song…". No song starts playing afterwards in the lobby.
- [ ] Try a folder of **Apple Lossless (ALAC) .m4a** files in Chrome: these are expected to be skipped. In Safari they should play.

## 6. Playing through each game (10 min)

Play a short round of each with at least 3 devices:

- [ ] 🎓 Triv Purs (quick): the chooser rotates. A right answer is +2 in that category; **6 points wins its slice of cake**. The TV's **score board** (choosing screen and after each answer) shows every player's points out of 6 per category, with the question's column highlighted and +2 badges. Each phone shows its own six categories. Can you tell from across the room who needs what?
- [ ] 🧠 Triv Purs Questions Only — buzz in: the TV shows the question **with no answers**, and each phone is one big **BUZZ!** button. Two phones buzz. The first gets the A–Z keypad with a 10-second bar; the second sees "You're next". Tap a wrong letter: −1 in that category, and the keypad moves to the second phone. Let that one run out of time: "Too slow!", −1. Tap **🛡️ Play it safe** on the rest, and the four answers appear, but only on the phones that didn't buzz wrong (right +1). The two wrong buzzers see **"You sit this one out"**. Another question where everyone buzzes wrong goes straight to the answer. Next question: buzz and tap the right letter: +3. Two right buzzes in one category (6 points) win its slice of cake.
- [ ] Every phone shows the big **BUZZ!** button (a phone with an old copy of the game reloads itself; if it says "This phone has an old copy", close the tab or app fully and reopen the link).
- [ ] Buzzing feels instant: the phone reacts as your finger touches the button, not when you let go. The letter under your finger is **not** tapped by accident.
- [ ] 🧠 Music Quiz — buzz in: a right letter +3, wrong or too slow −1 and sit out, a right answer from the four +1 (wrong buzzers don't get the four).
- [ ] On a laptop player, **Space** buzzes, and then a **letter key** picks that letter.
- [ ] 🤥 Bluff (5 words): typing a bluff, tapping a ready-made bluff, **Change my bluff**, and voting all work. You can't vote for your own bluff, and the scores add up.
- [ ] 🎤 Music Quiz: 16 questions, cycling through the decades, 60s to 2000s.
- [ ] 🎵 Music Quiz songs: choose the music folder in Name That Tune, go back to the menu and start the Music Quiz. The intro says how many songs it found. After an answer about a song you have (or an artist you have: then another of their hits), the TV reads the scores, then plays about 20 seconds of it ("🎵 Now playing") and fades; **Next** stops it straight away. Is it the right song?
- [ ] 🐍 Snakes & Questions (3 devices): the board fills the TV, the finish is top right, and you can tell from the sofa whose piece is where. Every piece starts on square 1. Only the player whose turn it is gets the roll screen (**🎲 Shake or tap to roll** / **🎲 Tap to roll**); a **3D dice** tumbles in and lands on the number on the TV *and on every phone* (iPhone and Android both), then fades, and the number rolled is the biggest thing on the rolling player's phone. Lock a phone during the game, unlock it and roll again: the 3D dice still appears (or, at worst, the flat dice). In the **full** game (2 pieces each) the two piece buttons say what each move does, and the TV highlights both landing squares; in **quick** everyone has 1 piece, which moves by itself after the roll. On a question square the other phones show the question and answer with **✅ Correct / ❌ Wrong**; the player answering sees only the category, and the TV shows neither. Wrong sends the piece back. Land on someone: their piece goes back to square 1. Lock the phone whose turn it is, then unlock it: the roll button (or the piece choice) comes back. Climb a ladder: a question comes up at the top; get it wrong and the piece slides back down to where it started. Land where two different players' pieces are: your phone asks which one goes back. **Sound effects** play on the TV (turn the TV volume up): a hop per step, slide whistles for ladders and snakes, a boing when sent back, a dice rattle (on the TV only, not the phone), a jingle for right and a sad trombone for wrong. Are they funny, and not too loud next to the voice? Play the **quick** version to the end: the first piece at the finish stops for a **final question**, and the other phones show the six categories to choose from. Get one wrong (the piece goes back where it came from), then one right (that player wins). Time it.
- [ ] 🍰 Trivial Pursuit Board Game (3 devices, on the real TV laptop): the 3D village appears within a few seconds of starting (the flat board shows until then) and runs smoothly; snow falls. From the sofa, can you tell the categories' colours apart, and whose piece is whose? Roll: the 3D dice lands over the middle of the board (not the middle of the screen) and fades just as the voice says what was rolled. The camera flies in on the squares you can reach, each with a big letter, and your phone lists the same letters with what each square is. Pick one: the piece hops there square by square, then the camera moves in close for the question. Win a cake slice: a cherry in that colour pops onto your piece, the TV's side panel and the top of your phone. Get 3 slices (quick) and reach the market square: the other phones vote for the category, and the winning category's question comes up. Play a quick game to the end and time it.
- [ ] **📳 Shake to roll** (both board games): on **Android**, shake the phone straight away to roll (a gentle wobble nudges the 3D dice; a brisk shake rolls it); on **iPhone**, tap **📳 Turn on shake to roll**, tap **Allow**, then shake to roll (it stays enabled on later turns). Try turning shake off and back on, and check a laptop player sees no shake prompt.
- [ ] On a phone, tap **Next ▶** the instant the answer appears. Nothing happens for about 3 seconds, so everyone gets to see and hear the answer. After that, Next works. *(This delay is new.)* The TV's own Next button always works straight away.
- [ ] On a laptop player: keys **1–4** answer, and **Enter** presses Next.
- [ ] **Play again** and **Back to the games menu** both work from a phone at the end of a game.
- [ ] The trophy count on the TV goes up for each winner and survives a TV refresh.

## 7. Small screens and accessibility (3 min)

- [ ] The smallest phone you have: answer buttons are big, and no text is cut off or needs sideways scrolling.
- [ ] A long Bluff option (type the full 140 characters) still fits on the phone and the TV.
- [ ] The iPad in landscape and portrait both look fine.

---

## The automated check (for whoever changes the code)

`tests/local.js` checks the buzz-in quizzes, Name That Tune's quickest-wins
ladder (using a generated song with 1.5 seconds of silence at the start), the folder
progress bar, the Home Screen steps and that the TV screens fit with 8 players. It runs
in `?local` mode, so it only needs the folder served (`python3 -m http.server 8080`)
and then `node tests/local.js` (add a folder name to save screenshots).
`tests/cake.js` plays through the board game (rolling, choosing a lettered square, winning a slice, a wrong answer, the market square with and without enough slices, the final vote and a win) and checks a TV without WebGL gets the flat board. `tests/snakes.js` plays through Snakes & Questions (leaving home, a question judged wrong, knocking a piece home, a snake, a roll bigger than needed stopping at the finish, the final question before a win, right and wrong, and switching 🌱 Young player during the game) and checks that the board fits the TV at three sizes. Both also check the catch-up rule (two wrong in a row: down to only easy questions, marked 🌱; two right in a row: back up to medium and easy mixed; two right in a row on those: a hard one, until one is wrong; a 🌱 young player starts on the easy ones and never gets hard ones) and that medium and hard questions, dates and Prime Ministers come with four answers on every phone, and `tests/local.js` checks the quiz's version of it, where the whole room's answers count.
`tests/azure.js` checks the Azure voice option the same way, against a pretend Azure, so no key is needed.
`tests/eleven.js` checks the ElevenLabs voice option against a pretend ElevenLabs, so no key is needed either.
`tests/family.js` checks the family name and Voice Vouchers against the real voice Worker run in Node (it uses `?worker=`, which only works on localhost): the name box, using and removing a voucher, the family's name on the TV and phones, the settings behind ⚙️, ElevenLabs handing over to Azure when a voucher's characters are used up (with the message on the TV and in Settings), Azure handing over to the laptop's voice, topping a voucher up, your own (owner) code, the keys guide, an old family pass's monthly limit, and the start screen asking a first-time TV about a Voice Voucher (and not asking when it can't help). `node tests/worker.mjs` checks the Worker itself (`worker/index.js`) in Node, with no Cloudflare account: wrong passes, the daily limits, a new day, and that it passes on nothing but the voice requests.
`tests/hitartists.js` searches a made-up music folder and checks the every-song artists (`data/hit-artists.js`): a Beatles album track counts, two copies merge, the Anthology and takes are left out, a Motown compilation counts but a covers album called "Motown" doesn't, and there's no decade question for them. It also checks the two ways of choosing a folder: when the game goes through it itself (Chrome and Edge) it finds exactly the same songs as the old folder window, the songs play, a folder that can't be read is skipped, a drive that stops answering is noticed and the songs found so far can be used, and Cancel really stops it.
`tests/songs.js` feeds a generated song file through the music file picker and checks the Music Quiz plays it after the answer (both modes), says what's playing, and stops it on Next or when leaving.
`tests/quizsongs.js` checks the song matcher's artist aliases: a question saying "Kylie's" still finds the Kylie Minogue song, and "Which Spice Girl" falls back to a Spice Girls hit. `tests/speechmodes.js` checks that Rules & scores keeps automatic question content quiet while the TV's Read again button still reads it. `tests/rulescard.js` checks the "How to play" card: with the voice off, a game picked from the menu shows its rules on the TV and the phones until someone presses Ready (and every card fits on the screen); with the voice on, or on Play again, the game starts straight away. Mid-game, 📖 Rules on the TV and 📖 on a phone show the rules again over the game (on that phone only), and they fit, even in a narrow phone's top bar. `tests/regions.js` checks **Questions for** (UK / Worldwide / Catalunya): UK games use every question, the other two leave out the very British ones (Catalunya adds Catalan ones), every category still has enough, the medium and hard questions (`data/trivia-medium.js`, `data/trivia-hard.js`) follow the same rules, and the setting is remembered.

`tests/e2e.js` drives a TV and two phones in headless Chrome over real PeerJS
connections. It checks joining, removing a player, changing the code,
"New code", the 3-second guard on Next, leaving a game partway through, and
splitting long speech. It needs Node and Playwright, plus a local PeerJS server:

```sh
npm i peer                       # in a scratch folder
node -e "require('peer').PeerServer({port:9000,path:'/',host:'127.0.0.1'})" &
python3 -m http.server 8080 &    # in this folder
node tests/e2e.js                # takes about 1.5 minutes
```
