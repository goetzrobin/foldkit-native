/**
 * Frame budget: builds 400 rows, each with a little JavaScript work, in
 * one of three ways. Pick a way, press Build, and scroll or drag while it
 * runs.
 *
 * - Progressive: rows appear chunk by chunk, one chunk per frame.
 * - Atomic: rows are computed chunk by chunk, then appear all at once.
 *   Press Stop before the end and none appear.
 * - No chunking: everything in one go. The screen freezes until it is done.
 *
 * "Late frames" counts frames the screen missed since Build was pressed.
 * Drawing the rows is work too: atomic and no chunking draw all 400 in one
 * frame at the end, so expect a late frame there even when computing is
 * split.
 */
import { Subscription, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

import { FrameBudget, type Mode } from '../src/FrameBudget.ts'
import * as Nitro from '../src/Nitro.ts'
import { frameMeter } from './frameMeter.ts'
import * as Look from './look.ts'

export const ROWS = 400
/** Loop turns per row. About a tenth to half a millisecond on a phone; measured, not assumed: see "compute". */
export const WORK_PER_ROW = 4000

const ModeSchema = Schema.Literals(['progressive', 'atomic', 'none'])

export const FrameBudgetMessage = UiSchema.TaggedEnum({
  PickedMode: { mode: ModeSchema },
  PressedBuild: {},
  PressedStop: {},
  GotRows: { rows: Schema.Array(Schema.String) },
  Finished: { chunks: Schema.Number, frames: Schema.Number, computeMs: Schema.Number },
  ReadMeter: { late: Schema.Number, worstMs: Schema.Number },
})

/** A little real work: a string hash, many times over. Returns the row's text. */
export const computeRow = (index: number, work = WORK_PER_ROW): string => {
  let hash = 2166136261
  const seed = `row-${index}`
  for (let turn = 0; turn < work; turn++) {
    hash ^= seed.charCodeAt(turn % seed.length) + turn
    hash = Math.imul(hash, 16777619)
  }
  return `Row ${index + 1}  ${(hash >>> 0).toString(16).padStart(8, '0')}`
}

const buildRows = (mode: Mode, run: number) =>
  Subscription.make('FrameBudget/build', [mode, run], () =>
    Stream.callback<typeof FrameBudgetMessage.Type, never, FrameBudget | Nitro.Host>(queue =>
      Effect.forkScoped(
        Effect.gen(function* () {
          const budget = yield* FrameBudget
          const host = yield* Nitro.Host
          let computeMs = 0
          const report = yield* budget.run({
            mode,
            items: Array.from({ length: ROWS }, (_, index) => index),
            compute: index => {
              const start = host.natives.now()
              const text = computeRow(index)
              computeMs += host.natives.now() - start
              return text
            },
            apply: rows => Effect.sync(() => void Queue.offerUnsafe(queue, FrameBudgetMessage.GotRows({ rows }))),
          })
          Queue.offerUnsafe(
            queue,
            FrameBudgetMessage.Finished({ chunks: report.chunks, frames: report.frames, computeMs: Math.round(computeMs) }),
          )
        }),
      ),
    ),
  )

const meter = Subscription.make(
  'FrameBudget/meter',
  Stream.unwrap(
    Nitro.Host.use(host =>
      Effect.succeed(
        frameMeter(host.natives).pipe(Stream.map(reading => FrameBudgetMessage.ReadMeter(reading))),
      ),
    ),
  ),
)

const Model = Schema.Struct({
  mode: ModeSchema,
  /** Which Build this is. A new number restarts the work, which stops the old run. */
  run: Schema.Number,
  isRunning: Schema.Boolean,
  rows: Schema.Array(Schema.String),
  status: Schema.String,
  late: Schema.Number,
  lateAtBuild: Schema.Number,
  worstMs: Schema.Number,
})

export const FrameBudgetScreen = Nitro.component({
  name: 'FrameBudget',
  model: Model,
  message: FrameBudgetMessage,
}).make({
  init: () => ({
    mode: 'progressive' as Mode,
    run: 0,
    isRunning: false,
    rows: [],
    status: 'Pick a way and press Build.',
    late: 0,
    lateAtBuild: 0,
    worstMs: 0,
  }),
  update: {
    PickedMode: ($, { mode }) => $.evolve({ mode }),
    PressedBuild: $ =>
      $.evolve({ run: n => n + 1, isRunning: true, rows: [], status: 'Working', lateAtBuild: $.model.late }),
    PressedStop: $ =>
      $.model.isRunning
        ? $.evolve({
            isRunning: false,
            status: $.model.mode === 'atomic' ? 'Stopped. Nothing applied.' : `Stopped after ${$.model.rows.length} rows.`,
          })
        : $.model,
    GotRows: ($, { rows }) => $.evolve({ rows: before => [...before, ...rows] }),
    Finished: ($, { chunks, frames, computeMs }) =>
      $.evolve({
        isRunning: false,
        status: `Done: ${chunks} chunks over ${frames} frames. Compute ${computeMs} ms.`,
      }),
    ReadMeter: ($, { late, worstMs }) =>
      late === $.model.late && worstMs === $.model.worstMs ? $.model : $.evolve({ late, worstMs }),
  },
  subscriptions: ({ model }) => [meter, model.isRunning && buildRows(model.mode, model.run)],
  view: (h, model) =>
    h.view.layout(Look.page).children(
      h.view.layout(Look.pad).children(
        h.view.layout({ flexDirection: 'row', gap: 8 }).children(
          Look.button(h, 'fb-progressive', 'Progressive', FrameBudgetMessage.PickedMode({ mode: 'progressive' }), model.mode === 'progressive'),
          Look.button(h, 'fb-atomic', 'Atomic', FrameBudgetMessage.PickedMode({ mode: 'atomic' }), model.mode === 'atomic'),
          Look.button(h, 'fb-none', 'No chunking', FrameBudgetMessage.PickedMode({ mode: 'none' }), model.mode === 'none'),
        ),
        h.view.layout({ flexDirection: 'row', gap: 8 }).children(
          Look.button(h, 'fb-build', `Build ${ROWS} rows`, FrameBudgetMessage.PressedBuild()),
          Look.button(h, 'fb-stop', 'Stop', FrameBudgetMessage.PressedStop()),
        ),
        h.text.testId('fb-status').style(Look.label).children(model.status),
        h.text
          .testId('fb-meter')
          .style(Look.small)
          .children(
            `Rows: ${model.rows.length}. Late frames: ${model.late - model.lateAtBuild}. Longest frame so far: ${model.worstMs} ms.`,
          ),
      ),
      Look.rule(h),
      h.scrollView
        .testId('fb-rows')
        .set({ contentLayout: { padding: 16, gap: 4 } })
        .children(...model.rows.map((text, index) => h.text.key(String(index)).style(Look.small).children(text))),
    ),
})
