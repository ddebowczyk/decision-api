/**
 * The OpenAI Decisions wire format: string `input` or a user message with
 * `input_text`, `input_json`, and `input_image` parts, an ordered `questions`
 * array, and answers in question order. Any answer may be a refusal, named or
 * `null` when the question was unnamed.
 *
 * Every question is sent with its id as `name`. Answers are matched by
 * position when the counts agree (a named answer must carry the expected
 * name), otherwise by name.
 *
 * @since 0.1.0
 */
import { Match, Result, Schema } from "effect"
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type Json, type JsonObject } from "../../wire/Json.ts"
import type * as Question from "../../domain/Question.ts"
import * as Wire from "../../wire/Wire.ts"

const MAX_IMAGES = 128
const MAX_INPUT_JSON_BYTES = 256 * 1024
const utf8 = new TextEncoder()

const isInputJsonData = (state: Json): boolean =>
  isJsonObject(state) || (Array.isArray(state) && state.every(isJsonObject))

const encodeInput = (spec: Codec.CallSpec): Wire.Value => {
  const images = spec.images ?? []
  if (typeof spec.state === "string" && images.length === 0) return spec.state
  const statePart: Wire.Value | undefined = typeof spec.state === "string"
    ? (spec.state.length > 0 ? Wire.obj([["type", "input_text"], ["text", spec.state]]) : undefined)
    : isInputJsonData(spec.state)
      ? Wire.obj([["type", "input_json"], ["data", spec.state]])
      : (() => { throw new TypeError("OpenAiDecisions: input_json accepts a JSON object or an array of objects") })()
  const content: Array<Wire.Value> = statePart === undefined ? [] : [statePart]
  for (const image of images) {
    content.push(Wire.obj([["type", "input_image"], ["image_url", `data:image/${image.format};base64,${image.dataBase64}`]]))
  }
  return [Wire.obj([["role", "user"], ["content", content]])]
}

const described = (head: ReadonlyArray<readonly [string, Wire.Value]>, description: Question.Description | null) =>
  Wire.obj(description === null ? head : [...head, ["description", description]])

const encodeQuestion = (id: string, q: Question.Any): Wire.Value =>
  Match.value(q.kind).pipe(
    Match.when("boolean", () => {
      if ((q as Question.BooleanQuestion).criteria !== undefined) {
        throw new TypeError(`OpenAiDecisions: predicate "${id}" cannot carry criteria; the planner should have rejected it`)
      }
      return Wire.obj([["type", "predicate"], ["name", id], ["instructions", q.instructions]])
    }),
    Match.when("choice", () =>
      Wire.obj([
        ["type", "choice"],
        ["name", id],
        ["instructions", q.instructions],
        ["choices", (q as Question.ChoiceQuestion<string>).options.map((o) => described([["value", o.label]], o.description))]
      ])
    ),
    Match.when("score", () =>
      Wire.obj([
        ["type", "score"],
        ["name", id],
        ["instructions", q.instructions],
        ["levels", (q as Question.ScoreQuestion<string>).levels.map((l) => described([["label", l.label]], l.description))]
      ])
    ),
    Match.orElse(() => {
      throw new TypeError(`OpenAiDecisions: no encoder for ${q.kind}; the planner should have rejected it`)
    })
  )

const Envelope = Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  answers: Schema.Array(Schema.Unknown),
  usage: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
})
const decodeEnvelope = Schema.decodeUnknownResult(Envelope)

const nativeOf = (a: JsonObject) => ({ confidence: Codec.finiteOrUndefined(a["confidence"]), fields: a })

/** `[{ <key>, probability }]` → entries, keyed by `key`. */
const entries = (u: unknown, key: string): ReadonlyArray<readonly [string, number]> | undefined =>
  Array.isArray(u)
    ? u.map((x) =>
      isJsonObject(x)
        ? [String(x[key]), typeof x["probability"] === "number" ? x["probability"] : Number.NaN] as const
        : ["<malformed>", Number.NaN] as const
    )
    : undefined

const decodeAnswer = (q: Question.Any, a: JsonObject): Codec.DecodedAnswer => {
  const native = nativeOf(a)
  if (a["type"] === "refusal") return { _tag: "Refused", reason: null, native }
  const expected = q.kind === "boolean" ? "predicate" : q.kind
  if (a["type"] !== expected) return { _tag: "Malformed", problem: `expected a ${expected} answer, got ${String(a["type"])}`, native }
  return Match.value(q.kind).pipe(
    Match.when("boolean", (): Codec.DecodedAnswer => {
      const p = a["probability"]
      return typeof p !== "number"
        ? { _tag: "Malformed", problem: "probability is not a number", native }
        : { _tag: "Candidate", candidate: { probabilities: [["true", p], ["false", 1 - p]] }, native }
    }),
    Match.when("choice", (): Codec.DecodedAnswer => {
      const label = a["choice"]
      return label !== undefined && typeof label !== "string"
        ? { _tag: "Malformed", problem: "choice is not a string", native }
        : { _tag: "Candidate", candidate: { label, probabilities: entries(a["probabilities"], "value") }, native }
    }),
    Match.orElse((): Codec.DecodedAnswer => {
      const levels = (q as Question.ScoreQuestion<string>).levels
      const probabilities = entries(a["probabilities"], "value")?.map(([i, p]) => [levels[Number(i)]?.label ?? `#${i}`, p] as const)
      return { _tag: "Candidate", candidate: { probabilities, nativeScore: Codec.finiteOrUndefined(a["score"]) }, native }
    })
  )
}

const usageOf = (u: { readonly [k: string]: unknown } | undefined): Codec.Usage =>
  u === undefined ? Codec.unknownUsage : {
    inputTokens: Codec.finiteOrUndefined(u["input_tokens"]),
    outputTokens: Codec.finiteOrUndefined(u["output_tokens"]),
    totalTokens: Codec.finiteOrUndefined(u["total_tokens"]),
    fields: u as JsonObject
  }

/**
 * The OpenAI Decisions codec, version 2.
 *
 * @since 0.1.0
 */
export const codec: Codec.Codec = {
  id: "openai-decisions",
  version: "2",
  preflight: (spec) => {
    if (typeof spec.state === "string") return []
    if (!isInputJsonData(spec.state)) {
      return [{
        problem: "OpenAI input_json accepts only a JSON object or an array of objects",
        hint: "Wrap primitive or non-object array input in an object, or send string input"
      }]
    }
    const compact = Wire.stringify(spec.state)
    // Skip Uint8Array allocation when UTF-16 length already proves <= 256 KiB.
    if (compact.length * 3 <= MAX_INPUT_JSON_BYTES) return []
    const size = compact.length > MAX_INPUT_JSON_BYTES ? compact.length : utf8.encode(compact).length
    if (size > MAX_INPUT_JSON_BYTES) {
      return [{
        problem: `OpenAI input_json is ${size} bytes, exceeding the 256 KiB limit`,
        hint: "Reduce the JSON payload size or send text input"
      }]
    }
    return []
  },
  images: {
    preflight: (images) =>
      images.length > MAX_IMAGES
        ? [{ problem: `OpenAI Decisions accepts at most ${MAX_IMAGES} images per request`, hint: "Send fewer images" }]
        : []
  },
  encode: (spec) => Wire.obj([
    ["model", spec.model],
    ["input", encodeInput(spec)],
    ["questions", spec.questions.map(({ id, question }) => encodeQuestion(id, question))]
  ]),
  decode: (spec, body) => {
    const r = decodeEnvelope(body)
    if (Result.isFailure(r)) return Result.fail(new Codec.CodecError({ codec: "openai-decisions", message: r.failure.message }))
    const env = r.success
    const raw = env.answers.map((a) => (isJsonObject(a) ? a : {}))
    const answers = new Map<string, Codec.DecodedAnswer>()
    if (raw.length === spec.questions.length) {
      spec.questions.forEach(({ id, question }, i) => {
        const a = raw[i]!
        const name = a["name"]
        answers.set(
          id,
          name === null || name === undefined || name === id
            ? decodeAnswer(question, a)
            : { _tag: "Malformed", problem: `answer ${i} is named "${String(name)}", expected "${id}"`, native: nativeOf(a) }
        )
      })
    } else {
      for (const { id, question } of spec.questions) {
        const a = raw.find((x) => x["name"] === id)
        if (a !== undefined) answers.set(id, decodeAnswer(question, a))
      }
    }
    return Result.succeed({ reportedModel: env.model ?? null, answers, usage: usageOf(env.usage) })
  }
}
