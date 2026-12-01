/**
 * The playground app on the fake phone, screen by screen: what a person
 * holding the phone should see, checked in Node.
 */
import { Effect, Layer, type Scope } from 'effect'
import { NoteSearch, TestNoteIndex } from 'nitro-note-index/effect'
import { describe, expect, it } from 'vitest'

import { App } from '../playground/app.ts'
import { ROWS } from '../playground/frameBudget.ts'
import { LIST_SIZE } from '../playground/nativeList.ts'
import { NOTE_COUNT, SearchCommands } from '../playground/search.ts'
import { FrameBudget } from '../src/FrameBudget.ts'
import { type FakePhone, makeFakePhone } from '../src/testing/FakeNitro.ts'
import * as NitroTest from '../src/testing/NitroTest.ts'

const run = <A>(effect: Effect.Effect<A, never, any>): Promise<A> => Effect.runPromise(Effect.scoped(effect) as Effect.Effect<A>)

/** Builds the layer for the life of the test, not just the call it wraps. */
const provideForTest =
  <ROut, RIn>(layer: Layer.Layer<ROut, never, RIn>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, ROut> | RIn | Scope.Scope> =>
    Effect.flatMap(Layer.build(layer), context => Effect.provideContext(effect, context as never)) as never

const start = (phone: FakePhone = makeFakePhone()) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      FrameBudget.layer(phone, { budgetMs: 6 }),
      SearchCommands.pipe(Layer.provideMerge(NoteSearch.Test)),
    )
    const context = yield* Layer.build(services)
    const app = yield* NitroTest.mount(App, { glassSupported: false, topInset: 0 }, { phone }).pipe(
      Effect.provideContext(context as never),
    )
    return { app, phone, notes: Effect.provideContext(Effect.service(TestNoteIndex), context as never) }
  })

const open = (app: { press: (id: string) => Effect.Effect<void> }, screen: string) => app.press(`menu-${screen}`)

describe('the playground', () => {
  it('menu: every screen is listed; one opens, and Back returns', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start()
        for (const screen of ['Counter', 'Typing', 'NativeList', 'Touch', 'FrameBudget', 'Search', 'Glass']) {
          expect(app.has(`menu-${screen}`)).toBe(true)
        }
        yield* open(app, 'Counter')
        expect(app.text('title')).toBe('Counter')
        yield* app.press('counter-plus')
        yield* app.press('counter-plus')
        yield* app.press('counter-minus')
        expect(app.text('counter-count')).toBe('1')
        yield* app.press('back')
        expect(app.has('counter-count')).toBe(false)
        expect(app.has('menu-Counter')).toBe(true)
      }),
    ))

  it('typing: the echo follows the field, the limit cuts the field, Clear empties it', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start()
        yield* open(app, 'Typing')
        yield* app.type('typing-field', 'hello')
        expect(app.text('typing-echo')).toBe('hello')
        expect(app.text('typing-count')).toContain('5 of 40 letters')
        yield* app.type('typing-field', 'x'.repeat(50))
        expect(app.view('typing-field').text).toHaveLength(40)
        yield* app.press('typing-clear')
        expect(app.view('typing-field').text).toBe('')
      }),
    ))

  it('native list: one snapshot of 2,000 rows; a pressed row is drawn again with its count', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start()
        yield* open(app, 'NativeList')
        const list = app.view('list')
        expect(list.snapshot).toHaveLength(LIST_SIZE)
        expect(list.visibleCells()[0]!.allText()).toEqual(['Row 1', 'Not pressed'])
        yield* app.press('list-row-r2')
        expect(list.visibleCells()[2]!.allText()).toEqual(['Row 3', 'Pressed 1 times'])
        list.scrollTo(500)
        expect(list.visibleCells()[0]!.allText()).toEqual(['Row 501', 'Not pressed'])
        yield* app.press('list-add')
        expect(list.snapshot).toHaveLength(LIST_SIZE + 100)
      }),
    ))

  it('touch: Down while the finger rests, and a press when it lifts', () =>
    run(
      Effect.gen(function* () {
        const { app, phone } = yield* start()
        yield* open(app, 'Touch')
        const pad = app.view('touch-pad')
        phone.touch(pad, 'down')
        yield* app.settle
        expect(app.text('touch-pad-state')).toBe('Down')
        phone.touch(pad, 'up')
        yield* app.settle
        expect(app.text('touch-pad-state')).toBe('Up')
        expect(app.text('touch-presses')).toBe('Presses: 1')
      }),
    ))

  it('touch, Direct (the default): the tile follows with no Message per step, one on release, and springs back', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start()
        yield* open(app, 'Touch')
        const tile = app.view('touch-tile')
        const before = app.handle.stats.dispatched
        yield* app.pan('touch-tile', 'began', { x: 0, y: 0 })
        yield* app.pan('touch-tile', 'changed', { x: 40, y: -10 })
        yield* app.pan('touch-tile', 'changed', { x: 50, y: -12 })
        expect(app.handle.stats.dispatched).toBe(before)
        expect(tile.translation).toEqual({ x: 50, y: -12, z: 0 })
        expect(app.text('touch-pan')).toBe('Drags: 0. Last let go at 0, 0')
        yield* app.pan('touch-tile', 'ended', { x: 60, y: 0 })
        expect(app.handle.stats.dispatched).toBe(before + 1)
        expect(app.text('touch-pan')).toBe('Drags: 1. Last let go at 60, 0')
        expect(tile.springs).toHaveLength(1)
        expect(tile.translation).toEqual({ x: 0, y: 0, z: 0 })
      }),
    ))

  it('touch, Through Effect UI: each step is a Message that moves the tile at once; the release springs back', () =>
    run(
      Effect.gen(function* () {
        const { app, phone } = yield* start()
        yield* open(app, 'Touch')
        yield* app.press('touch-effect')
        const tile = app.view('touch-tile')
        yield* app.pan('touch-tile', 'began', { x: 0, y: 0 })
        yield* app.pan('touch-tile', 'changed', { x: 40, y: -10 })
        expect(app.text('touch-pan')).toBe('Tile at 40, -10. Pan steps: 2')
        expect(phone.log).toContain(`#${tile.id} View.setTranslation(40, -10, 0)`)
        expect(tile.springs).toHaveLength(0)
        yield* app.pan('touch-tile', 'ended', { x: 60, y: 0 })
        expect(app.text('touch-pan')).toBe('Tile at 0, 0. Pan steps: 3')
        expect(tile.springs).toHaveLength(1)
        expect(phone.log).toContain(`#${tile.id} View.setTranslation(0, 0, 0) in spring`)
        expect(tile.translation).toEqual({ x: 0, y: 0, z: 0 })
      }),
    ))

  // Each call to the fake clock moves it 1 ms: a row costs about 3 ms, so 2 rows fit a 6 ms budget.
  const budgetPhone = () => makeFakePhone({ msPerNow: 1 })

  it('frame budget, progressive: rows arrive a chunk per frame; Stop keeps what arrived', () =>
    run(
      Effect.gen(function* () {
        const { app, phone } = yield* start(budgetPhone())
        yield* open(app, 'FrameBudget')
        yield* app.press('fb-build')
        expect(app.text('fb-meter')).toContain('Rows: 2.')
        yield* app.frame()
        yield* app.frame()
        expect(app.text('fb-meter')).toContain('Rows: 6.')
        yield* app.press('fb-stop')
        yield* app.frame()
        expect(app.text('fb-meter')).toContain('Rows: 6.')
        expect(app.text('fb-status')).toBe('Stopped after 6 rows.')
        void phone
      }),
    ))

  it('frame budget, atomic: no rows until the end; Stop before the end applies none', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start(budgetPhone())
        yield* open(app, 'FrameBudget')
        yield* app.press('fb-atomic')
        yield* app.press('fb-build')
        for (let frame = 0; frame < 5; frame++) yield* app.frame()
        expect(app.text('fb-meter')).toContain('Rows: 0.')
        yield* app.press('fb-stop')
        for (let frame = 0; frame < 5; frame++) yield* app.frame()
        expect(app.text('fb-meter')).toContain('Rows: 0.')
        expect(app.text('fb-status')).toBe('Stopped. Nothing applied.')
        // Built to the end, everything comes at once.
        yield* app.press('fb-build')
        let frames = 0
        while (!app.text('fb-status').startsWith('Done') && frames < 400) {
          yield* app.frame()
          frames++
        }
        expect(app.text('fb-meter')).toContain(`Rows: ${ROWS}.`)
        expect(app.text('fb-status')).toMatch(/^Done: 200 chunks over 199 frames/)
      }),
    ))

  it('frame budget, no chunking: everything in one turn, no frame waited for', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start(budgetPhone())
        yield* open(app, 'FrameBudget')
        yield* app.press('fb-none')
        yield* app.press('fb-build')
        expect(app.text('fb-meter')).toContain(`Rows: ${ROWS}.`)
        expect(app.text('fb-status')).toMatch(/^Done: 1 chunks over 0 frames/)
      }),
    ))

  it('frame budget: the meter counts a frame that came late', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start()
        yield* open(app, 'FrameBudget')
        for (let frame = 0; frame < 20; frame++) yield* app.frame(16)
        yield* app.frame(80)
        for (let frame = 0; frame < 20; frame++) yield* app.frame(16)
        expect(app.text('fb-meter')).toContain('Late frames: 1.')
        expect(app.text('fb-meter')).toContain('Longest frame so far: 80 ms.')
      }),
    ))

  it('search: notes load, typing sends the query, results come back from the index and fill the list', () =>
    run(
      Effect.gen(function* () {
        const { app, notes } = yield* start()
        yield* open(app, 'Search')
        const test = yield* notes
        test.clock.advance(1000)
        yield* app.settle
        expect(app.text('search-readout')).toBe(`${NOTE_COUNT} notes loaded.`)
        yield* app.type('search-field', 'gar')
        yield* app.type('search-field', 'garden')
        test.clock.advance(100)
        yield* app.settle
        expect(app.text('search-readout')).toMatch(/^\d+ matches\. Searched in/)
        const list = app.view('search-results')
        expect(list.snapshot.length).toBeGreaterThan(0)
        expect(list.visibleCells()[0]!.allText().join('').toLowerCase()).toContain('garden')
        // Leaving the screen stops listening to the index.
        yield* app.press('back')
        expect(test.fake.listenerCount).toBe(0)
      }),
    ))

  it('glass: a plain view stands in, and says so, where there is no Liquid Glass', () =>
    run(
      Effect.gen(function* () {
        const { app } = yield* start(makeFakePhone({ glass: false }))
        yield* open(app, 'Glass')
        expect(app.view('glass-panel').kind).toBe('View')
        expect(app.text('glass-support')).toBe('No Liquid Glass here: this is a plain view.')
        yield* app.press('glass-effect')
        expect(app.text('glass-effect')).toBe('Clear glass')
      }),
    ))
})

void provideForTest
