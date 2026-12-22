/** Offline answers kept in a JSON file beside a cookbook, looked up by the exact input a question was asked about. */
import { Array, Effect, Equal, Layer, Option, Schema } from "effect"
import type { Engine } from "@decisions/api"
import { localEngine } from "./runtime.ts"

const CannedAnswer = Schema.Union([
  Schema.Finite,
  Schema.TaggedStruct("Distribution", { probabilities: Schema.Record(Schema.String, Schema.Finite) }),
  Schema.TaggedStruct("Refused", { reason: Schema.NullOr(Schema.String) })
])

const Samples = Schema.Array(Schema.Struct({
  input: Schema.Unknown,
  answers: Schema.Record(Schema.String, CannedAnswer)
}))

/** An input or question without a sample gets no answer, so its verdict shows that something else was asked. */
export const sampleEngine = (
  samples: ReadonlyArray<{ readonly input: unknown; readonly answers: unknown }>
): Layer.Layer<Engine.Engine, Schema.SchemaError> =>
  Layer.unwrap(Effect.map(Schema.decodeUnknownEffect(Samples)(samples), (known) =>
    localEngine(({ input, questionId }) =>
      Option.getOrUndefined(Option.map(
        Array.findFirst(known, (sample) => Equal.equals(sample.input, input)),
        ({ answers }) => answers[questionId]
      )))))
