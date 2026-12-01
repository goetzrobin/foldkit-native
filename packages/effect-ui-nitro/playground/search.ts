/**
 * Search: 20,000 notes searched by the native note index
 * (`packages/nitro-note-index`), off the main thread.
 *
 * Each key press sends the field's text to the native side and returns at
 * once. The native side waits 40 ms for typing to pause, searches on a
 * background thread, and sends the newest results back. Results for text
 * the field no longer shows are dropped. The list of titles is the native
 * list, so only the rows on screen are drawn.
 *
 * Making the 20,000 notes is JavaScript work on the main thread, once, when
 * the screen opens.
 */
import { Command, Subscription, UiSchema } from '@effect/ui'
import { Effect, Layer, Schema, Stream } from 'effect'
import { generateNotes } from 'nitro-note-index/generate'
import { NoteSearch, results } from 'nitro-note-index/effect'

import * as Nitro from '../src/Nitro.ts'
import * as Look from './look.ts'

export const NOTE_COUNT = 20_000

const Hit = Schema.Struct({ id: Schema.String, title: Schema.String })
type Hit = typeof Hit.Type

/** Titles by note id, kept beside the index so a result row can show one. */
const titles = new Map<string, string>()

export const SearchMessage = UiSchema.TaggedEnum({
  Loaded: { count: Schema.Number },
  ChangedQuery: { text: Schema.String },
  GotResults: { query: Schema.String, hits: Schema.Array(Hit), total: Schema.Number, tookMs: Schema.Number },
})

/** Makes the notes and builds the native index. Answers how many, or -1 when it failed. */
export class LoadNotes extends Command.Service<LoadNotes>()('Search/LoadNotes', {
  args: { count: Schema.Number },
  success: Schema.Number,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const search = yield* NoteSearch
      return ({ count }) =>
        Effect.suspend(() => {
          const notes = generateNotes(count)
          for (const note of notes) titles.set(note.id, note.title)
          return search.load(notes).pipe(
            Effect.as(notes.length),
            Effect.orElseSucceed(() => -1),
          )
        })
    }),
  )
}

/** Tells the native index the newest text. Returns at once; the answer comes through `results`. */
export class SendQuery extends Command.Service<SendQuery>()('Search/SendQuery', {
  args: { text: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const search = yield* NoteSearch
      return ({ text }) => search.query(text)
    }),
  )
}

/** What the Search screen needs, given a NoteSearch. */
export const SearchCommands = Layer.mergeAll(LoadNotes.layer, SendQuery.layer)

const answers = Subscription.make(
  'Search/results',
  results.pipe(
    Stream.map(found =>
      SearchMessage.GotResults({
        query: found.query,
        hits: found.ids.map(id => ({ id, title: titles.get(id) ?? id })),
        total: found.total,
        tookMs: Math.round(found.tookMs * 10) / 10,
      }),
    ),
  ),
)

const ResultRow = Nitro.component({
  name: 'SearchRow',
  props: Schema.Struct({ item: Hit, index: Schema.Number }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ Nothing: {} }),
}).make({
  init: () => ({}),
  update: { Nothing: $ => $.model },
  view: h =>
    h.view
      .layout({ height: 48, paddingHorizontal: 16, justifyContent: 'center' })
      .children(h.text.set({ numberOfLines: 1 }).style(Look.label).children(h.props.item.title)),
})

export const Search = Nitro.component({
  name: 'Search',
  model: Schema.Struct({
    count: Schema.Number,
    text: Schema.String,
    hits: Schema.Array(Hit),
    total: Schema.Number,
    tookMs: Schema.Number,
  }),
  message: SearchMessage,
}).make({
  init: $ =>
    $.set({ count: 0, text: '', hits: [], total: 0, tookMs: 0 }).run(
      LoadNotes.make({ count: NOTE_COUNT }).pipe(Command.map(count => SearchMessage.Loaded({ count }))),
    ),
  update: {
    Loaded: ($, { count }) => $.evolve({ count }),
    ChangedQuery: ($, { text }) => $.evolve({ text }).run(SendQuery.make({ text }).pipe(Command.asNoop)),
    // Only results for what the field shows now.
    GotResults: ($, { query, hits, total, tookMs }) =>
      query === $.model.text ? $.evolve({ hits, total, tookMs }) : $.model,
  },
  subscriptions: () => [answers],
  view: (h, model) =>
    h.view.layout(Look.page).children(
      h.view.layout(Look.pad).children(
        h.textInput
          .testId('search-field')
          .layout({ height: 44, paddingHorizontal: 12, borderWidth: 1 })
          .style({ borderColor: Look.LINE, cornerRadius: 8 })
          .placeholder(model.count > 0 ? `Search ${model.count} notes` : 'Loading notes')
          .value(model.text)
          .on('changeText', ({ text }) => SearchMessage.ChangedQuery({ text })),
        h.text
          .testId('search-readout')
          .style(Look.small)
          .children(
            model.count < 0
              ? 'The notes could not be loaded.'
              : model.text === ''
                ? `${model.count} notes loaded.`
                : `${model.total} matches. Searched in ${model.tookMs} ms, off the main thread.`,
          ),
      ),
      Look.rule(h),
      h.list.testId('search-results').rows({ items: model.hits, key: hit => hit.id, row: ResultRow, estimatedHeight: 48 }),
    ),
})
