# Santa Drop

**Play it: https://santa-drop.santa-drop.workers.dev**

A 3D game (Three.js): fly Santa's sleigh over a snowy town and drop presents down the chimneys.
Play alone or with two players on one keyboard, and get your name into the online high score table.

## Game modes

| Mode | Players | How it works | Keys |
| --- | --- | --- | --- |
| **Solo** | 1 | The standard game. | ← → or A D to steer · hold Space to drop |
| **Competition** | 2 | Split screen. Both players fly through the same town at the same time; the best score wins. Both scores count for the normal high score table. | Left: A D + hold S · Right: ← → + hold ↓ |
| **Collaboration** | 2 | One screen, a red and a green sleigh, one shared score and clock. Each sleigh delivers to the houses of its own colour. The two rows of houses keep crossing, so the sleighs have to swap sides again and again. | Red: A D + hold S · Green: ← → + hold ↓ |
| **Co-pilot** | 2 | One sleigh. The pilot only steers. The dropper presses Space to release a gift on a parachute and then steers the falling gift into the chimney. A small top-down "gift cam" appears on the left while a gift is in the air. | Pilot: ← → · Dropper: Space, then W A S D |

| **Santa's Helper** | 2–10 | Party mode. Santa flies a perfect round by himself; the players are his elves. Each elf has a colour and a number key. When your number is up, press your key before the sleigh reaches the house and your elf throws the present. The first three rounds go in order (1, 2, 3…), then the order gets more and more mixed up. There is no speed limit: the sleigh keeps getting faster until someone slips. **Watch demo** shows Santa and ten perfect elves playing by themselves, forever (Esc to stop). The elf who throws next stands beside Santa; the others form a human pyramid on the sleigh. | Number keys 1–9, and 0 for the tenth elf |

Esc pauses, Enter starts. Santa's Helper is started from the sticker at the top left of the start screen.

## Rules

Rows of gingerbread houses keep coming. In Solo, Competition and Collaboration a present drops exactly as
each house comes up while the drop key is held, so steering into the right lane is all it takes.

The 60-second clock is frozen (❄) while you keep hitting chimneys. It only runs from a miss until your
next hit. Each present that misses its chimney costs 2 seconds, and every 10 hits in a row gives +5 seconds
(every 20 in Collaboration). The combo multiplier goes up to x10. The game ends when the clock reaches 0.
The sleigh, the music and the northern lights speed up with every delivery.

## Rhythm and streak levels

The music is locked to the game: its tempo follows the sleigh's speed so that a beat lands exactly when a
present drops, and the drop sound is a note from the chord being played. (When the sleigh gets fast, the
music switches from four beats per house to two, then one, so it never becomes frantic.) In Co-pilot the
beat marks the ideal moment to press Space.

Every 10 hits in a row (20 in Collaboration) raises the streak level. Each level adds an instrument to the
music, shifts the colours of the northern lights, makes the sleigh do a barrel roll, and widens the drop
zone a little (up to level 6). Presents inside the zone curve into the chimney. One miss resets it all.

| Level | New |
| --- | --- |
| 1 | Santa dances in the sleigh · sparkle in the melody |
| 2 | The reindeer leap and twist · kick drum |
| 3 | Sparkle trail · snare drum |
| 4 | Rainbow trail · arpeggio |
| 5 | Fireworks · harmony |
| 6 | Golden snow · busier drums |
| 7+ | More and more fireworks |

## High scores

You enter your name before each game. Every finished game is saved, and the start screen shows the top 20
for **Today**, **This Week** and **All Time**. There are four tables: Solo & Competition, Collaboration, Co-pilot and Helpers (Santa's Helper).
If the game cannot reach the score server, it shows the scores saved on that computer instead.

The score server does basic checks (a score must match the number of presents delivered), but it is a
game leaderboard, not a secure system: someone determined can still post a made-up score.

## Usage numbers

The start screen shows how many games were played online (all modes, and solo only), how often the Mac
and Windows apps were downloaded, and the number of GitHub stars. Games are counted when they start; a
Competition match counts as one game. Downloads and stars come straight from GitHub's public API (refreshed at most every 10 minutes per visitor).

## Run it

    npm install        # first time only
    npm start          # desktop app (Electron); uses the online high score table
    npm run dev:web    # website + score server on http://localhost:8787, with a local test database

## Put it online (Cloudflare, free plan)

The website and the score server run as one Cloudflare Worker; scores live in a Cloudflare D1 database.

    npx wrangler login
    npm run deploy

To host your own copy, first run `npx wrangler d1 create santa-drop`, copy the `database_id` it prints
into `wrangler.jsonc`, and put your site address into `src/config.js` (`API_BASE`) so the desktop app
finds the score server.

## Desktop downloads

The start screen of the website has **Download for Mac** and **Download for Windows** buttons. They fetch
the files attached to the newest [GitHub release](https://github.com/Paradigm-Shift-Dev/santa-drop/releases/latest).

- **Mac** (`SantaDrop-mac.dmg`, Apple Silicon and Intel): see the guide below.
- **Windows** (`SantaDrop.exe`, 64-bit): a single portable file, just double-click it. Windows SmartScreen
  may warn about an unknown publisher; click **More info → Run anyway**.

### Installing on a Mac

The Mac app is not signed with a paid Apple developer certificate, so macOS blocks it the first time.
You only need to do this once:

1. Open `SantaDrop-mac.dmg` from your Downloads folder and drag **Santa Drop** onto the **Applications** folder.
2. Open **Santa Drop** from Applications. macOS says it could not verify the app. Click **Done** (not "Move to Trash").
3. Open **System Settings → Privacy & Security** and scroll down to the **Security** section.
4. Next to "Santa Drop was blocked…", click **Open Anyway**, then confirm with **Open Anyway** and your password or Touch ID.

On macOS 14 or older you can instead right-click the app and choose **Open**.
The website shows the same steps when you click **Download for Mac**.

To build them yourself: `npm run export:mac` and `npm run export:win` (results land in `dist/`).
The small **⬇ Windows .exe** button in the bottom-left corner of the desktop app (only shown when running
from source with `npm start`) does the same Windows build. The first build downloads about 100 MB of tools.

## Files

- `src/world.js`: one game world (town, sleighs, presents, rules). Competition runs two of them.
- `src/game.js`: menus, game modes, keyboard, drawing (split screen, gift cam).
- `src/scores.js`: talks to the score server, with a local fallback.
- `worker/index.js`, `migrations/`: the score server and its database table.

## Licence

MIT, see `LICENSE`. Copyright 2026 Paradigm Shift OÜ. The music is "Jingle Bells" (J. Pierpont, 1857), which is in the public domain.
