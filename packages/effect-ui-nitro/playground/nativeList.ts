/**
 * Native list: 2,000 rows in Nitro UI's own list (UICollectionView on iOS).
 *
 * The phone keeps only the rows on screen. Each on-screen cell is a small
 * Effect UI tree. Scrolling reuses cells: the host gives the reused tree new
 * props and draws it before the phone's call returns. Pressing a row makes
 * a new item for it, so only that row is drawn again.
 *
 * "Cell draws" counts row trees drawn by the phone's request. Scrolling
 * moves it; pressing a row adds one.
 */
import { Subscription, UiSchema } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'

import * as Nitro from '../src/Nitro.ts'
import * as Look from './look.ts'

export const LIST_SIZE = 2000

const Item = Schema.Struct({ id: Schema.String, n: Schema.Number, presses: Schema.Number })
type Item = typeof Item.Type

const RowMessage = UiSchema.TaggedEnum({ PressedRow: {} })
export const RowEvent = UiSchema.TaggedEnum({ Pressed: { id: Schema.String } })

export const Row = Nitro.component({
  name: 'ListRow',
  props: Schema.Struct({ item: Item, index: Schema.Number }),
  model: Schema.Struct({}),
  message: RowMessage,
  events: RowEvent,
}).make({
  init: () => ({}),
  update: { PressedRow: $ => $.emit(RowEvent.Pressed({ id: $.props.item.id })) },
  view: h =>
    h.pressable
      .testId(`list-row-${h.props.item.id}`)
      .layout({ height: 56, paddingHorizontal: 16, justifyContent: 'center', gap: 2 })
      .style({ background: Look.PAPER })
      .pressedStyle({ background: Look.WASH })
      .on('press', RowMessage.PressedRow())
      .children(
        h.text.style(Look.label).children(`Row ${h.props.item.n + 1}`),
        h.text
          .style(Look.small)
          .children(h.props.item.presses === 0 ? 'Not pressed' : `Pressed ${h.props.item.presses} times`),
      ),
})

export const NativeListMessage = UiSchema.TaggedEnum({
  PressedRow: { id: Schema.String },
  PressedAdd: {},
  CountedDraws: { draws: Schema.Number },
})

const makeItem = (n: number): Item => ({ id: `r${n}`, n, presses: 0 })

const drawCounts = Subscription.make(
  'NativeList/draws',
  Stream.unwrap(
    Nitro.Host.use(host =>
      Effect.succeed(
        Stream.tick('500 millis').pipe(Stream.map(() => NativeListMessage.CountedDraws({ draws: host.stats.cellRenders }))),
      ),
    ),
  ),
)

export const NativeList = Nitro.component({
  name: 'NativeList',
  model: Schema.Struct({ items: Schema.Array(Item), draws: Schema.Number }),
  message: NativeListMessage,
}).make({
  init: () => ({ items: Array.from({ length: LIST_SIZE }, (_, n) => makeItem(n)), draws: 0 }),
  update: {
    PressedRow: ($, { id }) =>
      $.evolve({ items: items => items.map(item => (item.id === id ? { ...item, presses: item.presses + 1 } : item)) }),
    PressedAdd: $ =>
      $.evolve({
        items: items => [...items, ...Array.from({ length: 100 }, (_, k) => makeItem(items.length + k))],
      }),
    CountedDraws: ($, { draws }) => (draws === $.model.draws ? $.model : $.evolve({ draws })),
  },
  subscriptions: () => [drawCounts],
  view: (h, model) =>
    h.view.layout(Look.page).children(
      h.view.layout({ ...Look.pad, flexDirection: 'row', alignItems: 'center' }).children(
        h.text
          .testId('list-readout')
          .layout({ flex: 1 })
          .style(Look.small)
          .children(`${model.items.length} rows. Cell draws: ${model.draws}`),
        Look.button(h, 'list-add', 'Add 100', NativeListMessage.PressedAdd()),
      ),
      Look.rule(h),
      h.list
        .testId('list')
        .rows({ items: model.items, key: item => item.id, row: Row, estimatedHeight: 56 })
        .on('rowEvent', event =>
          RowEvent.guards.Pressed(event as never) ? NativeListMessage.PressedRow({ id: (event as { id: string }).id }) : undefined,
        ),
    ),
})
