# Effect UI on Nitro: playground app

A Nitro UI app with no React in its code. Its screens are Effect UI
components drawn by the host in `packages/effect-ui-nitro`. How the host
works is in `docs/EFFECT_UI_NITRO.md`.

The program lives in `packages/effect-ui-nitro` (`src` and `playground`) and
is tested there. `bun run sync` copies it into `src/lib`, and copies
`packages/nitro-note-index` into `Modules/` as a local Nitro module. Git
ignores both copies, and also `ios/` and `android/`, which `bun run native`
makes from Nitro UI's templates.

## Build on a Mac

You need an Apple Silicon Mac, Xcode 27 and Bun. Run every command from
this folder (`apps/eui-nitro`).

```sh
bun run sync      # copy the host, the screens and the note index into this app
bun install       # install, then `nitro-ui prepare` runs Nitrogen for the modules
bun run native    # make ios/ and android/ (once), then prepare again to link them
```

`bun install` and `bun run native` print `Prepared EuiNitro: resolved
framework sources and 2 app modules.` The two modules are the note index
and Liquid Glass.

### Simulator

```sh
xcrun simctl list devices available   # pick an iPhone and copy its UDID
xcrun simctl boot <UDID>
open -a Simulator
```

Debug builds load their JavaScript from the dev server, so start it first,
in its own terminal:

```sh
bun run start
```

Then press `i` in that terminal, or in a second terminal:

```sh
bun run ios --device <UDID>
```

For frame timing that is closer to a phone, build Release. It needs no dev
server: Static Hermes compiles the JavaScript into the app.

```sh
bun run ios --device <UDID> --release
```

### iPhone

1. `open ios/NitroUI.xcodeproj`
2. Select the `NitroUI` target, then Signing & Capabilities. Pick your team.
   If Xcode says the bundle identifier is taken, change
   `com.example.euinitro` to one of your own.
3. Product > Scheme > Edit Scheme > Run > Build Configuration: `Release`.
   The JavaScript is then inside the app, and the phone does not need to
   reach the dev server.
4. Pick your iPhone as the run destination and press Run.

A Debug build on a phone loads JavaScript from the dev server on your Mac.
That was not tried.

### After a change

Change code in `packages/effect-ui-nitro` or `packages/nitro-note-index`,
then run `bun run sync`. The dev server picks up the new files. After a
change to the note index's Swift or its spec, run `bun install` again (it
runs Nitrogen) and rebuild.

## Checks that run without a Mac

```sh
bun run typecheck
bun run bundle    # the iOS JavaScript bundle, to .nitro/check/main.js
bun run smoke     # runs that bundle in Node against a fake phone
```

`smoke` loads the real bundle with Nitro's native side replaced by the
fake views from `packages/effect-ui-nitro/src/testing`. It opens the menu,
presses through Counter, opens the native list, and builds rows on the
Frame budget screen. It checks the wiring, not UIKit or timing.

## What each screen should show

The menu lists seven screens. Back, top left, returns to it.

- **Counter.** A large number and Minus, Reset and Plus. Each press changes
  the number at once.
- **Typing.** A field, the text echoed under it, and a count such as
  `5 of 40 letters. 7 changes.` Typing past 40 letters cuts the field back
  to 40. Clear empties the field.
- **Native list.** A feed of 2,000 made-up posts from athletes and
  coaches. Each post has a round avatar with initials, the name, handle and
  time on one line, 1 to 6 lines of text, sometimes a grey image tile, and
  `Reply N`, `Repost N` and `Like N` under it, so rows have different
  heights. It should scroll as smoothly as any iPhone list, with no row
  cut off or overlapping the next. Tap Like: it reads `Liked N` with the
  count one higher, and only that row is drawn again; tap again to undo.
  Starting a scroll with your finger on Like should still scroll. The line
  at the top shows `Cell draws`, which goes up as you scroll (rows the
  phone asked for). Add 100 adds posts at the end.
- **Touch.** A pad that reads `Down` while your finger rests on it and `Up`
  after; the press count goes up when you lift on the pad, not when you
  slide off first. Below it, a switch and a black tile. Drag the tile: it
  follows your finger and springs back to the middle when you let go.
  - Direct (the default): the host moves the tile, with no Message per
    step. The line under the tile reads `Drags: N. Last let go at x, y`
    and changes only when you let go.
  - Through Effect UI: each step is a Message and a draw. The line reads
    `Tile at x, y. Pan steps: N` and changes as you drag. If the tile lags
    the finger here but not in Direct, the Message path is the cost.
- **Frame budget.** Pick Progressive, Atomic or No chunking, a size
  (400, 5,000 or 50,000 rows) and the work per row (Light, or Heavy, about
  three times as much), press Build, and watch the dot while it runs. The
  dot is moved by JavaScript on every frame, so when the main thread is
  busy it stops. The defaults are 5,000 rows, Heavy.
  - Progressive: rows appear a few at a time. The dot keeps moving and late
    frames stay at or near 0 while computing.
  - Atomic: no rows, then all at once. Stop before the end shows
    `Stopped. Nothing applied.`
  - No chunking: the dot stops and the screen freezes until all rows
    appear. Late frames go up.

  The line under the status reads `Rows: N. Compute: X ms. Late frames: L.
  Longest frame so far: W ms.` When the compute time is longer than one
  frame (16.7 ms, or 8.3 ms at 120 Hz), No chunking has to freeze. A fast
  Mac can fit 400 rows in one frame, so on the simulator No chunking can
  look best: use 50,000 Heavy there to see the freeze. On a phone 5,000
  Heavy is enough. Only the count and the newest 50 rows are drawn, so a
  big run costs little to draw.
- **Search.** Notes searched two ways, picked by the switch at the top:
  - Swift, off main (the default): each key press only sends the text; the
    search runs in Swift on a background thread.
  - JS, on main: the same search rule, the same 40 ms wait and the same 50
    results, run in JavaScript on the main thread.

  Pick 20,000 or 200,000 notes. Making the notes takes a moment, a few
  seconds for 200,000, and the screen is frozen while it happens in either
  mode. Under the choices, a dot moves back and forth on every frame, and a
  line reads `Late frames: N. Longest stall: X ms.` with a Reset button.
  Press Type for me to type `recovery plan for the next away game`, one
  letter every 100 ms; it clears the field a second after the last letter.
  Press it again to stop early. The line under the field reads
  `N matches. Searched in X ms, off the main thread.` or `on the main
  thread.`, whichever is true.

  What to try: pick 200,000, press Reset, then Type for me, once in each
  mode. In Swift mode the dot keeps moving and late frames stay at or near
  0. In JS mode at 200,000 each search holds the main thread, so the dot
  stops and jumps, late frames go up, the longest stall is about as long as
  the search time, and the letters come more slowly. At 20,000 the JS
  stalls are short and may be hard to see.
- **Glass.** A panel over black and white stripes that you can drag up and
  down. On iOS 26 and later it is Liquid Glass and the line below says
  `Liquid Glass is on.`; elsewhere it is a plain view and says so. The
  button switches between regular and clear glass.
