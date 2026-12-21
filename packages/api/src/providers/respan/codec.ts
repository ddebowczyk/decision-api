/**
 * The RESPAN span-01 wire format (`POST /api/v1/scores`): a conversation span
 * and plain-language behavior definitions. Each behavior is judged on its own
 * branch and answered with `p_present`, `p_absent` and `p_not_observable`.
 *
 * Only boolean questions map: a question becomes one behavior, its id the
 * behavior id. Criteria have no wire field, so they are appended to the
 * definition as `Present when:` / `Absent when:` lines. `p_not_observable` is
 * undetermined mass, not "absent" (RESPAN: treat it as unknown).
 *
 * Sources: https://respan.ai/docs/openapi.json (`Span1ScoreRequest`,
 * `Span1ScoreResponse`), https://www.respan.ai/docs/apis/gateway/run-span-01,
 * https://www.respan.ai/docs/documentation/span-01/concept
 *
 * @since 0.1.0
 */
import { Array as Arr, Option, Predicate, Result, Schema } from "effect"
import limits from "../../catalog/wire/respan.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type JsonObject } from "../../wire/Json.ts"
import * as Question from "../../domain/Question.ts"
import * as Wire from "../../wire/Wire.ts"

/**
 * One message of a span. The API marks both fields optional; span-01 scores
 * text, so `content` is required here.
 *
 * @since 0.1.0
 */
export const Message = Schema.Struct({
  role: Schema.optionalKey(Schema.String),
  content: Schema.String
})

/**
 * The input a RESPAN decision needs: the conversation so far, oldest first,
 * and the reply being judged. Use it as a definition's `input`.
 *
 * @example
 * Decision.make("support-review", { revision: "1", input: Respan.Span, questions: [...] })
 *
 * @since 0.1.0
 */
export const Span = Schema.Struct({
  input: Schema.Array(Message),
  output: Message
})

const ID = "respan"
const isSpan = Schema.is(Span)
const { minDefinitionChars } = limits

const text = (d: Question.Description): string => (typeof d === "string" ? d.trim() : Wire.stringify(d))

const definitionOf = ({ criteria, instructions }: Question.BooleanQuestion): string =>
  [
    text(instructions),
    ...(criteria?.true !== undefined ? [`Present when: ${text(criteria.true)}`] : []),
    ...(criteria?.false !== undefined ? [`Absent when: ${text(criteria.false)}`] : [])
  ].join("\n")

/** Fold for a format that carries boolean questions only. */
const booleanOr = <A>(q: Question.Any, onBoolean: (q: Question.BooleanQuestion) => A, other: (q: Question.Any) => A): A =>
  Question.match(q, { boolean: onBoolean, choice: other, score: other, other })

const preflight = ({ questions, state }: Codec.CallSpec): ReadonlyArray<Codec.Problem> => [
  ...(isSpan(state) ? [] : [{
    problem: "RESPAN needs a conversation span as input: { input: [{ role, content }], output: { role, content } }",
    hint: "Use Respan.Span as the definition's input schema, or map your input to that shape"
  }]),
  ...questions.filter(({ question }) => booleanOr(question, (q) => definitionOf(q).length < minDefinitionChars, () => false)).map(({ id }) => ({
    problem: `behavior "${id}" needs a definition of at least ${minDefinitionChars} characters`,
    hint: "Describe the behavior to look for in a sentence"
  }))
]

const decodeEnvelope = Codec.envelopeDecoder(ID, Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  results: Schema.Array(Schema.Unknown),
  usage: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
}))

const native = (fields: JsonObject): Codec.DecodedAnswer["native"] => ({ ...Codec.noNative, fields })

const decodeResult = (raw: JsonObject): Codec.DecodedAnswer => {
  const { p_absent: absent, p_not_observable: undetermined, p_present: present } = raw
  return typeof present === "number" && typeof absent === "number" && typeof undetermined === "number"
    ? Codec.DecodedAnswer.Candidate({ candidate: { probabilities: [["true", present], ["false", absent]], undetermined }, native: native(raw) })
    : Codec.malformed("p_present, p_absent and p_not_observable must be numbers", native(raw))
}

const decodeResults = (id: string) => (found: Arr.NonEmptyReadonlyArray<JsonObject>): Codec.DecodedAnswer =>
  found.length > 1
    ? Codec.malformed(`${found.length} results for behavior "${id}"`, native({ results: found }))
    : decodeResult(found[0])

/**
 * The RESPAN span-01 codec, version 1.
 *
 * @since 0.1.0
 */
export const codec: Codec.Codec = {
  id: ID,
  version: "1",
  preflight,
  encode: (spec) =>
    Wire.obj([
      ["model", spec.model],
      ["span", spec.state],
      ["behaviors", spec.questions.map(({ id, question }) =>
        booleanOr<Wire.Value>(
          question,
          (q) => Wire.obj([["id", id], ["definition", definitionOf(q)]]),
          ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
        ))]
    ]),
  decode: (spec, body) =>
    Result.map(decodeEnvelope(body), ({ model, results, usage }) => {
      // Prefixed, so an id such as "constructor" never meets an inherited member.
      const byKey = Arr.groupBy(
        results.filter(isJsonObject).filter((r): r is JsonObject & { readonly id: string } => Predicate.isString(r["id"])),
        (r) => `id:${r.id}`
      )
      return {
        reportedModel: model ?? null,
        answers: Codec.answersOf(spec, ({ id }) => Option.map(Option.fromUndefinedOr(byKey[`id:${id}`]), decodeResults(id))),
        // Output is not generated and not reported.
        usage: usage === undefined
          ? Codec.unknownUsage
          : { ...Codec.usageOf(usage, Codec.TOKEN_FIELDS), outputTokens: undefined, totalTokens: undefined }
      }
    })
}
