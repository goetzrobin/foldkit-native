// The playground app's entry. Nitro UI runs this file on the phone.
//
// The program itself lives in packages/effect-ui-nitro (src for the host,
// playground for the screens) and is tested there in Node. `bun run sync`
// copies it to src/lib, so the app bundles exactly what the tests ran.
import { Layer } from 'effect'
import { NoteSearch } from 'nitro-note-index/effect'
import { NoteSearchLive } from 'nitro-note-index/effect/live'

import { App } from './lib/effect-ui-nitro/playground/app.ts'
import { SearchCommands, SearchEngines } from './lib/effect-ui-nitro/playground/search.ts'
import { registerApp } from './lib/effect-ui-nitro/src/registerApp.ts'

registerApp(
  App,
  // 54: the status bar's height on a recent iPhone. The playground does not read the safe area.
  natives => ({ glassSupported: natives.glassSupported, topInset: 54 }),
  // Search compares the native index with the same search run in JavaScript on the main thread.
  natives =>
    SearchCommands.pipe(
      Layer.provideMerge(SearchEngines.layer({ swift: NoteSearchLive, js: NoteSearch.mainThread({ now: natives.now }) })),
    ),
  { frameBudget: { budgetMs: 6 } },
)
