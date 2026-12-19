/**
 * The Google Gemini Decisions API wire format (`POST /v1beta/decisions`):
 * string or content-block `input`, a keyed `questions` map (`noul`, `choice`,
 * `score`), and keyed `answers` with calibrated probabilities and confidence.
 *
 * @since 0.4.0
 */
import { Match, Result, Schema } from "effect"
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type JsonObject } from "../../wire/Json.ts"
import type * as Question from "../../domain/Question.ts"
import * as Wire from "../../wire/Wire.ts"

const QUESTION_KEY = /^[A-Za-z0-9_-]{1,64}$/
const CONTROL_CHAR = /[\x00-\x1f\x7f]/
const NON_ASCII_OR_NON_SPACE_WS = /[^\S ]/
const MAX_OPTION_KEY_CHARS = 128
const MAX_INLINE_IMAGE_BYTES = 100 * 1024 * 1024

// Each UTF-16 code unit encodes to at most 3 UTF-8 bytes, so <= 128 chars
// is guaranteed <= 384 UTF-8 bytes (within Gemini's 512-byte cap) without allocating.
const validOptionKey = (label: string): boolean =>
  label.length > 0 &&
  label.length <= MAX_OPTION_KEY_CHARS &&
  label === label.trim() &&
  !CONTROL_CHAR.test(label) &&
  !NON_ASCII_OR_NON_SPACE_WS.test(label)

const formatLevel = (level: Question.Option<string>): string =>
  typeof level.description === "string" && level.description.length > 0
    ? `${level.label}: ${level.description}`
    : level.label

const encodeBooleanCriteria = (criteria: Question.BooleanQuestion["criteria"]): ReadonlyArray<readonly [string, Wire.Value]> => {
  if (criteria === undefined) return []
  const fields: ReadonlyArray<readonly [string, Wire.Value]> = [
    ...(criteria.true !== undefined ? [["true_description", criteria.true] as const] : []),
    ...(criteria.false !== undefined ? [["false_description", criteria.false] as const] : [])
  ]
  return fields.length > 0 ? [["criteria", Wire.obj(fields)]] : []
}

const encodeQuestion = (q: Question.Any): Wire.Value =>
  Match.value(q.kind).pipe(
    Match.when("boolean", () => {
      const b = q as Question.BooleanQuestion
      return Wire.obj([["type", "noul"], ["instructions", b.instructions], ...encodeBooleanCriteria(b.criteria)])
    }),
    Match.when("choice", () =>
      Wire.obj([
        ["type", "choice"],
        ["instructions", q.instructions],
        ["criteria", Wire.obj((q as Question.ChoiceQuestion<string>).options.map((o) => [o.label, o.description ?? ""]))]
      ])
    ),
    Match.when("score", () =>
      Wire.obj([
        ["type", "score"],
        ["instructions", q.instructions],
        ["criteria", (q as Question.ScoreQuestion<string>).levels.map(formatLevel)]
      ])
    ),
    Match.orElse(() => {
      throw new TypeError(`GeminiDecisions: no encoder for ${q.kind}; the planner should have rejected it`)
    })
  )

const encodeInput = (spec: Codec.CallSpec): Wire.Value => {
  if (typeof spec.state !== "string") {
    throw new TypeError("GeminiDecisions: input must be a string; allow the stringify-state lowering for object state")
  }
  const images = spec.images ?? []
  if (images.length === 0) return spec.state
  return [
    ...(spec.state.length > 0 ? [Wire.obj([["type", "text"], ["text", spec.state]])] : []),
    ...images.map((image) => Wire.obj([["type", "image"], ["data", image.dataBase64], ["mime_type", `image/${image.format}`]]))
  ]
}

const Envelope = Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  answers: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  usage: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  prompt_feedback: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
})
const decodeEnvelope = Schema.decodeUnknownResult(Envelope)

const nativeOf = (a: JsonObject) => ({ confidence: Codec.finiteOrUndefined(a["confidence"]), fields: a })

const entriesOf = (u: unknown): ReadonlyArray<readonly [string, number]> | undefined =>
  isJsonObject(u)
    ? Object.entries(u).map(([k, v]) => [k, typeof v === "number" ? v : Number.NaN] as const)
    : undefined

const decodeAnswer = (q: Question.Any, a: JsonObject): Codec.DecodedAnswer => {
  const native = nativeOf(a)
  const expected = q.kind === "boolean" ? "noul" : q.kind
  if (a["type"] !== undefined && a["type"] !== expected) {
    return { _tag: "Malformed", problem: `expected a ${expected} answer, got ${String(a["type"])}`, native }
  }
  return Match.value(q.kind).pipe(
    Match.when("boolean", (): Codec.DecodedAnswer => {
      const p = a["noul"]
      return typeof p !== "number"
        ? { _tag: "Malformed", problem: "noul probability is not a number", native }
        : { _tag: "Candidate", candidate: { probabilities: [["true", p], ["false", 1 - p]] }, native }
    }),
    Match.when("choice", (): Codec.DecodedAnswer => {
      const label = a["choice"]
      return label !== undefined && typeof label !== "string"
        ? { _tag: "Malformed", problem: "choice is not a string", native }
        : { _tag: "Candidate", candidate: { label, probabilities: entriesOf(a["probabilities"]) }, native }
    }),
    Match.orElse((): Codec.DecodedAnswer => {
      const levels = (q as Question.ScoreQuestion<string>).levels
      const probabilities = entriesOf(a["probabilities"])?.map(([i, p]) => [levels[Number(i)]?.label ?? `#${i}`, p] as const)
      return { _tag: "Candidate", candidate: { probabilities, nativeScore: Codec.finiteOrUndefined(a["score"]) }, native }
    })
  )
}

const usageOf = (u: { readonly [k: string]: unknown } | undefined): Codec.Usage =>
  u === undefined ? Codec.unknownUsage : {
    inputTokens: Codec.finiteOrUndefined(u["total_input_tokens"]),
    outputTokens: Codec.finiteOrUndefined(u["total_output_tokens"]),
    totalTokens: Codec.finiteOrUndefined(u["total_tokens"]),
    fields: u as JsonObject
  }

function* preflightProblems(spec: Codec.CallSpec): IterableIterator<Codec.Problem> {
  if (typeof spec.state === "string" && spec.state.length === 0 && !(spec.images?.length)) {
    yield { problem: "Gemini Decisions input cannot be empty", hint: "Provide non-empty text input or at least one image" }
  }
  for (const { id, question } of spec.questions) {
    if (!QUESTION_KEY.test(id)) {
      yield {
        problem: `question id "${id}" does not match Gemini's key rule ([A-Za-z0-9_-]{1,64})`,
        hint: `Rename "${id}" to 1..64 ASCII [A-Za-z0-9_-] characters or set wireIds: "neutral"`
      }
    }
    if (question.kind === "choice") {
      for (const o of (question as Question.ChoiceQuestion<string>).options) {
        if (!validOptionKey(o.label)) {
          yield {
            problem: `choice option "${o.label}" in "${id}" violates Gemini's option key rules`,
            hint: "Use 1..128 characters (<= 512 UTF-8 bytes) without leading/trailing spaces, control chars, or non-ASCII spaces"
          }
        }
      }
    }
  }
}

function* decodeEntries(
  spec: Codec.CallSpec,
  rawAnswers: Readonly<Record<string, unknown>> | undefined,
  blockReason: string | undefined,
  blockMessage: string | undefined,
  feedback: Readonly<Record<string, unknown>> | undefined
): IterableIterator<readonly [string, Codec.DecodedAnswer]> {
  for (const { id, question } of spec.questions) {
    const raw = rawAnswers?.[id]
    if (raw !== undefined) {
      yield [
        id,
        isJsonObject(raw)
          ? decodeAnswer(question, raw)
          : { _tag: "Malformed", problem: "answer is not an object", native: { confidence: undefined, fields: {} } }
      ]
    } else if (blockReason !== undefined) {
      yield [id, {
        _tag: "Refused",
        reason: blockMessage ?? blockReason,
        native: { confidence: undefined, fields: { prompt_feedback: feedback as JsonObject } }
      }]
    }
  }
}

/**
 * The Google Gemini Decisions codec, version 1.
 *
 * @since 0.4.0
 */
export const codec: Codec.Codec = {
  id: "gemini-decisions",
  version: "1",
  preflight: (spec) => Array.from(preflightProblems(spec)),
  images: {
    preflight: (images) =>
      images.reduce((sum, image) => sum + image.bytes, 0) > MAX_INLINE_IMAGE_BYTES
        ? [{ problem: "Gemini Decisions accepts at most 100 MiB of inline image data per request", hint: "Send fewer or smaller images" }]
        : []
  },
  encode: (spec) => Wire.obj([
    ["model", spec.model],
    ["input", encodeInput(spec)],
    ["questions", Wire.obj(spec.questions.map(({ id, question }) => [id, encodeQuestion(question)]))]
  ]),
  decode: (spec, body) => {
    const r = decodeEnvelope(body)
    if (Result.isFailure(r)) return Result.fail(new Codec.CodecError({ codec: "gemini-decisions", message: r.failure.message }))
    const env = r.success
    const feedback = env.prompt_feedback
    const blockReason = feedback !== undefined && typeof feedback["block_reason"] === "string" && feedback["block_reason"].length > 0
      ? feedback["block_reason"]
      : undefined
    if (env.answers === undefined && blockReason === undefined) {
      return Result.fail(new Codec.CodecError({ codec: "gemini-decisions", message: "missing answers object" }))
    }
    const blockMessage = feedback !== undefined && typeof feedback["block_reason_message"] === "string" && feedback["block_reason_message"].length > 0
      ? feedback["block_reason_message"]
      : blockReason
    const answers = new Map(decodeEntries(spec, env.answers, blockReason, blockMessage, feedback))
    return Result.succeed({ reportedModel: env.model ?? null, answers, usage: usageOf(env.usage) })
  }
}
