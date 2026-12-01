/**
 * Touch: what a finger does, by recogniser.
 *
 * 1. The pad: "Down" while a finger rests on it (pressIn, then pressOut),
 *    and the press count goes up when the finger lifts on it. Slide off
 *    before lifting: no press.
 * 2. The tile: drag it. It follows the finger (a pan), and springs back to
 *    where it started when the finger lifts.
 *
 * Each pan step is a Message and a draw, so the tile shows how quickly a
 * Message reaches the screen.
 */
import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'

import * as Nitro from '../src/Nitro.ts'
import * as Look from './look.ts'

export const TouchMessage = UiSchema.TaggedEnum({
  PressedIn: {},
  PressedOut: {},
  Pressed: {},
  Panned: { state: Schema.String, x: Schema.Number, y: Schema.Number },
})

export const Touch = Nitro.component({
  name: 'Touch',
  model: Schema.Struct({
    isDown: Schema.Boolean,
    presses: Schema.Number,
    x: Schema.Number,
    y: Schema.Number,
    pans: Schema.Number,
  }),
  message: TouchMessage,
}).make({
  init: () => ({ isDown: false, presses: 0, x: 0, y: 0, pans: 0 }),
  update: {
    PressedIn: $ => $.evolve({ isDown: true }),
    PressedOut: $ => $.evolve({ isDown: false }),
    Pressed: $ => $.evolve({ presses: n => n + 1 }),
    Panned: ($, { state, x, y }) =>
      state === 'ended' || state === 'cancelled'
        ? $.evolve({ x: 0, y: 0, pans: n => n + 1 })
        : $.evolve({ x, y, pans: n => n + 1 }),
  },
  view: (h, model) =>
    h.view.layout(Look.pad).children(
      h.pressable
        .testId('touch-pad')
        .layout({ height: 120, alignItems: 'center', justifyContent: 'center', borderWidth: 1 })
        .style({ background: model.isDown ? Look.WASH : Look.PAPER, borderColor: Look.INK, cornerRadius: 12 })
        .on('pressIn', TouchMessage.PressedIn())
        .on('pressOut', TouchMessage.PressedOut())
        .on('press', TouchMessage.Pressed())
        .children(h.text.testId('touch-pad-state').style(Look.label).children(model.isDown ? 'Down' : 'Up')),
      h.text.testId('touch-presses').style(Look.small).children(`Presses: ${model.presses}`),
      h.view.layout({ height: 220, alignItems: 'center', justifyContent: 'center' }).children(
        h.view
          .testId('touch-tile')
          .layout({ width: 88, height: 88 })
          .style({ background: Look.INK, cornerRadius: 16, translateX: model.x, translateY: model.y })
          .on('pan', ({ state, translationX, translationY }) =>
            TouchMessage.Panned({ state, x: translationX, y: translationY }),
          ),
      ),
      h.text
        .testId('touch-pan')
        .style(Look.small)
        .children(`Tile at ${Math.round(model.x)}, ${Math.round(model.y)}. Pan steps: ${model.pans}`),
    ),
})
