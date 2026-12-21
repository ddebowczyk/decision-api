/**
 * The Google Gemini Decisions API wire format (`POST /v1beta/decisions`):
 * string or content-block `input`, a keyed `questions` map (`noul`, `choice`,
 * `score`), and keyed `answers` with calibrated probabilities and confidence.
 *
 * @since 0.4.0
 */
import { Option, Predicate, Result, Schema } from "effect"
import deployment from "../../catalog/deployments/gemini.json" with { type: "json" }
import limits from "../../catalog/wire/gemini.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import type { JsonObject } from "../../wire/Json.ts"
import * as Question from "../../domain/Question.ts"
import * as SystemOne from "../../wire/SystemOne.ts"
import * as Wire from "../../wire/Wire.ts"

const ID = "gemini-decisions"
const QUESTION_ID = new RegExp(limits.questionIdPattern)
const CONTROL_CHAR = /[\x00-\x1f\x7f]/
const NON_ASCII_OR_NON_SPACE_WS = /[^\S ]/
const { maxBytes } = deployment.features.images.constraints

// Each UTF-16 code unit encodes to at most 3 UTF-8 bytes, so the character
// limit also keeps labels within Gemini's 512-byte cap without encoding them.
const validOptionKey = (label: string): boolean =>
  label.length > 0 &&
  label.length <= limits.maxOptionKeyChars &&
  label === label.trim() &&
  !CONTROL_CHAR.test(label) &&
  !NON_ASCII_OR_NON_SPACE_WS.test(label)

const formatLevel = ({ description, label }: Question.Option<string>): string =>
  typeof description === "string" && description.length > 0 ? `${label}: ${description}` : label

const criteriaOf = ({ criteria }: Question.BooleanQuestion): ReadonlyArray<readonly [string, Wire.Value]> => {
  const entries = Wire.present([["true_description", criteria?.true], ["false_description", criteria?.false]])
  return entries.length > 0 ? [["criteria", Wire.obj(entries)]] : []
}

const encodeQuestion = (q: Question.Any): Wire.Value =>
  Question.match<Wire.Value>(q, {
    boolean: (b) => Wire.obj([["type", "noul"], ["instructions", b.instructions], ...criteriaOf(b)]),
    choice: ({ instructions, options }) =>
      Wire.obj([["type", "choice"], ["instructions", instructions], ["criteria", Wire.obj(options.map((o) => [o.label, o.description ?? ""]))]]),
    score: ({ instructions, levels }) =>
      Wire.obj([["type", "score"], ["instructions", instructions], ["criteria", levels.map(formatLevel)]]),
    other: ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
  })

const encodeInput = ({ images = [], state }: Codec.CallSpec): Wire.Value => {
  if (typeof state !== "string") return Codec.unencodable(ID, "a state that is not text without the stringify-state lowering")
  if (images.length === 0) return state
  return [
    ...(state.length > 0 ? [Wire.obj([["type", "text"], ["text", state]])] : []),
    ...images.map((image) => Wire.obj([["type", "image"], ["data", image.dataBase64], ["mime_type", `image/${image.format}`]]))
  ]
}

const Fields = Schema.Record(Schema.String, Schema.Unknown)
const decodeEnvelope = Codec.envelopeDecoder(ID, Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  answers: Schema.optionalKey(Fields),
  usage: Schema.optionalKey(Fields),
  prompt_feedback: Schema.optionalKey(Fields)
}))

const nonEmptyText = (fields: typeof Fields.Type | undefined, key: string): Option.Option<string> =>
  Codec.field(fields, key).pipe(Option.filter(Predicate.isString), Option.filter((text) => text.length > 0))

/** The refusal every unanswered question gets when the prompt was blocked. */
const blockedBy = (feedback: typeof Fields.Type | undefined): Option.Option<Codec.DecodedAnswer> =>
  nonEmptyText(feedback, "block_reason").pipe(
    Option.map((reason) =>
      Codec.DecodedAnswer.Refused({
        reason: Option.getOrElse(nonEmptyText(feedback, "block_reason_message"), () => reason),
        native: { ...Codec.noNative, fields: { prompt_feedback: feedback as JsonObject } }
      })
    )
  )

const invalidOptions = (id: string, q: Question.Any): ReadonlyArray<Codec.Problem> =>
  Question.match<ReadonlyArray<Codec.Problem>>(q, {
    choice: ({ options }) =>
      options.filter((o) => !validOptionKey(o.label)).map((o) => ({
        problem: `choice option "${o.label}" in "${id}" violates Gemini's option key rules`,
        hint: `Use 1..${limits.maxOptionKeyChars} characters without leading/trailing spaces, control chars, or non-ASCII spaces`
      })),
    boolean: () => [],
    score: () => [],
    other: () => []
  })

const preflight = ({ images = [], questions, state }: Codec.CallSpec): ReadonlyArray<Codec.Problem> => [
  ...(state === "" && images.length === 0
    ? [{ problem: "Gemini Decisions input cannot be empty", hint: "Provide non-empty text input or at least one image" }]
    : []),
  ...questions.flatMap(({ id, question }) => [
    ...(QUESTION_ID.test(id) ? [] : [{
      problem: `question id "${id}" does not match Gemini's key rule (${limits.questionIdPattern})`,
      hint: `Rename "${id}" to match, or set wireIds: "neutral"`
    }]),
    ...invalidOptions(id, question)
  ])
]

/**
 * The Google Gemini Decisions codec, version 1.
 *
 * @since 0.4.0
 */
export const codec: Codec.Codec = {
  id: ID,
  version: "1",
  preflight,
  images: {
    preflight: (images) =>
      Codec.totalBytes(images) > maxBytes
        ? [{ problem: `Gemini Decisions accepts at most ${maxBytes} bytes of inline image data per request`, hint: "Send fewer or smaller images" }]
        : []
  },
  encode: (spec) => Wire.obj([
    ["model", spec.model],
    ["input", encodeInput(spec)],
    ["questions", Wire.obj(spec.questions.map(({ id, question }) => [id, encodeQuestion(question)]))]
  ]),
  decode: (spec, body) =>
    Result.flatMap(decodeEnvelope(body), ({ answers, model, prompt_feedback, usage }) => {
      const blocked = blockedBy(prompt_feedback)
      if (answers === undefined && Option.isNone(blocked)) {
        return Result.fail(new Codec.CodecError({ codec: ID, message: "missing answers object" }))
      }
      return Result.succeed({
        reportedModel: model ?? null,
        answers: Codec.answersOf(spec, ({ id, question }) =>
          Codec.field(answers, id).pipe(Option.map((raw) => SystemOne.decodeAnswer(question, raw)), Option.orElse(() => blocked))),
        usage: Codec.usageOf(usage, { input: "total_input_tokens", output: "total_output_tokens", total: "total_tokens" })
      })
    })
}
