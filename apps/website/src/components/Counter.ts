import { Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

// In an article: <Counter initial={5} />
const CounterProps = Schema.Struct({
  initial: Schema.optionalKey(Schema.Number),
})

const CounterMessage = UiSchema.TaggedEnum({
  ClickedDecrement: {},
  ClickedIncrement: {},
})

export const Counter = Html.component({
  name: 'Counter',
  props: CounterProps,
  model: Schema.Struct({ count: Schema.Number }),
  message: CounterMessage,
}).make({
  init: $ => ({ count: $.props.initial ?? 0 }),
  update: {
    ClickedDecrement: $ => ({ count: $.model.count - 1 }),
    ClickedIncrement: $ => ({ count: $.model.count + 1 }),
  },
  view: (h, model) =>
    h.div
      .class('counter')
      .children(
        h.button
          .attr('type', 'button')
          .attr('aria-label', 'Decrement')
          .on('click', CounterMessage.ClickedDecrement())
          .children('-'),
        h.output.children(String(model.count)),
        h.button
          .attr('type', 'button')
          .attr('aria-label', 'Increment')
          .on('click', CounterMessage.ClickedIncrement())
          .children('+'),
      ),
})
