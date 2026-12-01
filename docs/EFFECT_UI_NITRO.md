# Effect UI on Nitro UI

`packages/effect-ui-nitro` draws Effect UI components with Nitro UI's native
views. React is not used: the package talks to Nitro UI's HybridObjects
directly. The playground app is `apps/eui-nitro` (build steps in its
README).

## What runs where

Nitro UI runs Hermes on the main thread, the thread UIKit draws on. There
is no second JavaScript thread and no bridge. A call such as
`label.text = "Hi"` goes straight into UIKit and returns.

| Part | Where it runs |
|---|---|
| Effect UI: Models, `update`, `view`, Commands, Subscriptions | JavaScript, main thread |
| The host (`NitroHost.ts`): makes and changes views | JavaScript, main thread, calling UIKit directly |
| Layout (`nitroLayout`) | C, main thread, called from the host once per draw |
| Gesture recognisers, list scrolling, cell reuse | UIKit, main thread |
| Note search (`nitro-note-index`) | Swift, background thread; results come back on the main thread |

So any JavaScript that runs long blocks touches, scrolling and drawing. A
frame is 16.7 ms at 60 Hz and 8.3 ms at 120 Hz.

## The host

`NitroHost.ts` is an Effect UI `Renderer.Host`. It does what Nitro UI's
React host config (`NitroRendererHostConfig.ts`) does, without React:

- Each element is one native view, made when the renderer asks. `text` is a
  `Label`; the words inside it are joined into its `text`. `scrollView` is a
  `ScrollView` with a `ScrollViewContent` inside it, and children go in the
  content view.
- Insert and remove change the view tree and the layout tree in one call.
- `.layout(...)` and `.style(...)` go through Nitro UI's own prop setters,
  copied into `src/vendor/nitro-ui` (MIT), because Nitro UI only exports
  them from its React entry.
- At the end of each draw the host sets label text, calls `afterUpdate()`
  on changed views, gives recognisers to views whose handlers changed, and
  lays the screen out once.
- Events: `press` uses a tap recogniser. With `pressIn`, `pressOut` or
  `.pressedStyle(...)` it uses a long press recogniser with no delay, as
  Nitro UI's own example does, so it sees the finger come down. `pan` uses
  a pan recogniser. Handlers are read when a recogniser fires, so a redraw
  does not touch the recognisers.
- A view removed and not put back in the same draw lets go of its
  recognisers and listeners.
- Motion: the host sets `translateX`, `translateY` and `translateZ` itself.
  With `translationSpring: { duration, damping }` in the style, a change
  moves the view as a UIKit spring (`animateSpring`); without it the view
  jumps. A new move stops a running spring where it is. Leave the spring
  off while a finger drags, and set it for the move back.
- `.drag({ springBack })` lets the host's own pan recogniser move the view:
  one `setTranslation` per step, with no Message and no draw, and one
  `dragEnd` event (translation and velocity) when the finger lifts. This is
  still JavaScript on each step, as Nitro UI has no drag that stays on the
  native side, but it is the least work a step can be.

`natives.ts` makes the real views. Views come from
`nitro-ui-renderer/hybrids`; the list, the recognisers and Liquid Glass are
made with `NitroModules.getHybridClass`, the call Nitro UI's generated code
makes, because their exports load React.

## The native list

`h.list.rows({ items, key, row })` uses Nitro UI's `ListView`
(UICollectionView). Each cell on screen is its own small Effect UI tree,
mounted from `row` with `{ item, index }` as props. When the phone reuses a
cell for another item it calls the host's renderer callback and expects the
cell drawn before the call returns. The host calls `root.setProps(...)` on
that cell's tree and draws it at once.

Effect UI normally draws on a microtask after a change, which would be too
late. Each cell tree therefore gets its own executor, the queue Effect UI
puts its draws on, and the host empties that queue right after
`setProps`. Effect UI does not export its executor, so the host uses a
`Context.Reference` with the same key (`@effect/ui/internal/Executor`). This
depends on an Effect UI internal. `test/list.test.ts` fails if it stops
working.

An item's version goes up when the item for a key is a new object, so the
phone asks again only for rows that changed. A row's `$.emit(...)` reaches
the list's `rowEvent` handler.

Rows can differ in height. By default a cell is as tall as its content's
layout. With `height: item => number` in `rows(...)`, each item tells the
phone its height in the snapshot, and the cell is sized to it without
measuring text. The playground's feed does this: every part of a post has
a fixed height, and the test adds up the heights the row gave the layout
engine and checks them against what the list was told.

## Splitting work across frames

`FrameBudget` is an Effect service. `run({ items, compute, apply })`
computes items one at a time until the frame's budget (default 6 ms) is
used, then waits for the next frame with `requestAnimationFrame` and goes
on. Waiting on a microtask would not help: microtasks run before UIKit gets
the thread back.

- **progressive**: `apply` gets each chunk as soon as it is computed.
- **atomic**: chunks are kept aside and `apply` gets all of them after the
  last one. It is built on `Effect.acquireUseRelease`: the release step
  looks at the Exit and applies everything, or passes the partial work to
  `discard` if the fiber was interrupted.
- **none**: all at once, for comparison.

The fiber can be interrupted at each wait between chunks; the waiting frame
request is cancelled. A chunk itself is plain code and runs to its end. A
screen passes `mode` to `run`; the app sets the default with
`FrameBudget.layer(natives, { mode, budgetMs })`.

Drawing is work too. The playground's Frame budget screen draws only the
row count and the newest 50 rows, so its sizes (400, 5,000 and 50,000
rows, Light or Heavy) compare compute, not drawing. It shows the compute
time beside the late frames, and the same moving dot as the Search screen
(`playground/movingDot.ts`), so a freeze is visible without reading
numbers.

## Search on and off the main thread

The Search screen compares two `NoteSearch` layers: the native module,
which searches in Swift on a background thread, and
`NoteSearch.mainThread()`, which runs the same TypeScript rule
(`nitro-note-index/reference`) in JavaScript on the main thread, with the
same 40 ms wait and limit. The screen holds both in a `SearchEngines`
service and names the one it wants in each Command; it never branches on
how a search works. The one not in use is emptied, so the phone holds one
index. A dot that JavaScript moves on every frame (a Mount that calls
`setTranslation` directly, with no Message and no draw) and the frame meter
show the difference: at 200,000 notes the JS search stops the dot and the
Swift one does not.

## Tests

`src/testing` has a fake phone: fake views, labels, fields, scroll views, a
list that asks for cells after the JavaScript turn and reuses them by
position, recognisers, a frame clock, and a fake layout engine. It records
every native call. All tests run in Node:

```sh
cd packages/effect-ui-nitro && npx vitest run && npx tsc --noEmit
```

58 tests: the host's operations, components on the fake phone, the list,
FrameBudget, and every playground screen (Search runs on the note index's
fake). The tests were written before the code, or checked by putting a
defect in the code on purpose and watching them go red.

In the app, `bun run bundle` builds the iOS bundle on Linux and
`bun run smoke` runs that bundle in Node against the fake phone.

## Not checked on a device

Nothing here has run on a simulator or a phone. These are the open
questions, roughly in order of risk:

- Whether the no-delay long press on rows lets a scroll view or the list
  start scrolling when the finger moves.
- Whether cells are sized right. Cells are laid out the way Nitro UI's own
  list does it (`NLSolve` with no width or height); a cell's width comes
  from the native side. The feed gives each row a fixed height; whether a
  15 point label with a 20 point line height really draws 20 points per
  line, and whether a long name or a short line wraps on a narrow phone,
  was not checked.
- Whether a cell tree drawn inside the renderer callback is ready in time
  during fast scrolls, and how long a row takes in Hermes.
- Real frame times for the three FrameBudget modes. The 6 ms budget and
  the per-row work were not measured on a phone; Heavy is about three
  times Light in Node, which may differ in Hermes.
- Label sizing after text changes. The host relies on Nitro UI's labels to
  measure themselves, as the React host does.
- Text fields inside the layout: the host lays out again when a field says
  its size changed, but this was only checked with the fake.
- Liquid Glass, and `glassSupported` on iOS 26.
- The playground uses a fixed 54 point top inset instead of the safe area.
- Android was not built.
