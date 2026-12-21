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
import { Array as Arr, Option, Result, Schema } from "effect"
import deployment from "../../catalog/deployments/openai.json" with { type: "json" }
import limits from "../../catalog/wire/openai.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type Json, type JsonObject } from "../../wire/Json.ts"
import * as Question from "../../domain/Question.ts"
import * as Wire from "../../wire/Wire.ts"

const ID = "openai-decisions"
const { maxImages } = deployment.features.images.constraints
const { maxInputJsonBytes } = limits

const isInputJsonData = (state: Json): boolean =>
  isJsonObject(state) || (Array.isArray(state) && state.every(isJsonObject))

const encodeState = (state: Json): ReadonlyArray<Wire.Value> => {
  if (typeof state === "string") return state.length > 0 ? [Wire.obj([["type", "input_text"], ["text", state]])] : []
  return isInputJsonData(state)
    ? [Wire.obj([["type", "input_json"], ["data", state]])]
    : Codec.unencodable(ID, "a state as input_json that is neither an object nor an array of objects")
}

const encodeInput = ({ images = [], state }: Codec.CallSpec): Wire.Value =>
  typeof state === "string" && images.length === 0
    ? state
    : [Wire.obj([
      ["role", "user"],
      ["content", [
        ...encodeState(state),
        ...images.map((image) => Wire.obj([["type", "input_image"], ["image_url", Codec.dataUrl(image)]]))
      ]]
    ])]

const described = (key: string) => ({ description, label }: Question.Option<string>): Wire.Value =>
  Wire.obj(Wire.present([[key, label], ["description", description ?? undefined]]))

const encodeQuestion = (id: string, q: Question.Any): Wire.Value =>
  Question.match<Wire.Value>(q, {
    boolean: ({ criteria, instructions }) =>
      criteria === undefined
        ? Wire.obj([["type", "predicate"], ["name", id], ["instructions", instructions]])
        : Codec.unencodable(ID, `criteria on predicate "${id}"`),
    choice: ({ instructions, options }) =>
      Wire.obj([["type", "choice"], ["name", id], ["instructions", instructions], ["choices", options.map(described("value"))]]),
    score: ({ instructions, levels }) =>
      Wire.obj([["type", "score"], ["name", id], ["instructions", instructions], ["levels", levels.map(described("label"))]]),
    other: ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
  })

const decodeEnvelope = Codec.envelopeDecoder(ID, Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  answers: Schema.Array(Schema.Unknown),
  usage: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
}))

/** `[{ value, probability }]` as entries. */
const probabilitiesOf = (u: unknown, outcomeOf: (value: string) => string = (value) => value) =>
  Array.isArray(u)
    ? u.map((x) =>
      isJsonObject(x)
        ? [outcomeOf(String(x["value"])), typeof x["probability"] === "number" ? x["probability"] : Number.NaN] as const
        : ["<malformed>", Number.NaN] as const
    )
    : undefined

const decodeAnswer = (q: Question.Any, a: JsonObject): Codec.DecodedAnswer => {
  const native = Codec.nativeOf(a)
  if (a["type"] === "refusal") return Codec.DecodedAnswer.Refused({ reason: null, native })
  const expected = q.kind === "boolean" ? "predicate" : q.kind
  if (a["type"] !== expected) return Codec.malformed(`expected a ${expected} answer, got ${String(a["type"])}`, native)
  return Question.match(q, {
    boolean: () => Codec.probabilityOfTrue(a["probability"], "probability", native),
    choice: () => Codec.chosenLabel(a["choice"], probabilitiesOf(a["probabilities"]), native),
    score: ({ levels }) =>
      Codec.DecodedAnswer.Candidate({
        candidate: {
          probabilities: probabilitiesOf(a["probabilities"], Codec.levelLabel(levels)),
          nativeScore: Codec.finiteOrUndefined(a["score"])
        },
        native
      }),
    other: ({ kind }) => Codec.malformed(`no decoder for ${kind}`, native)
  })
}

/** An answer in its question's position; a name, when given, must agree. */
const decodeAt = (raw: ReadonlyArray<JsonObject>): Parameters<typeof Codec.answersOf>[1] => ({ id, question }, index) =>
  Option.map(Arr.get(raw, index), (a) => {
    const name = a["name"] ?? id
    return name === id
      ? decodeAnswer(question, a)
      : Codec.malformed(`answer ${index} is named "${String(name)}", expected "${id}"`, Codec.nativeOf(a))
  })

/** The first answer carrying the question's name. */
const decodeNamed = (raw: ReadonlyArray<JsonObject>): Parameters<typeof Codec.answersOf>[1] => {
  const byName = new Map(Arr.reverse(raw).map((a) => [a["name"], a] as const))
  return ({ id, question }) => Option.map(Option.fromUndefinedOr(byName.get(id)), (a) => decodeAnswer(question, a))
}

const preflight = ({ state }: Codec.CallSpec): ReadonlyArray<Codec.Problem> => {
  if (typeof state === "string") return []
  if (!isInputJsonData(state)) {
    return [{
      problem: "OpenAI input_json accepts only a JSON object or an array of objects",
      hint: "Wrap primitive or non-object array input in an object, or send string input"
    }]
  }
  const size = Wire.byteLength(Wire.stringify(state))
  return size > maxInputJsonBytes
    ? [{
      problem: `OpenAI input_json is ${size} bytes, exceeding the ${maxInputJsonBytes}-byte limit`,
      hint: "Reduce the JSON payload size or send text input"
    }]
    : []
}

/**
 * The OpenAI Decisions codec, version 2.
 *
 * @since 0.1.0
 */
export const codec: Codec.Codec = {
  id: ID,
  version: "2",
  preflight,
  images: {
    preflight: (images) =>
      images.length > maxImages
        ? [{ problem: `OpenAI Decisions accepts at most ${maxImages} images per request`, hint: "Send fewer images" }]
        : []
  },
  encode: (spec) => Wire.obj([
    ["model", spec.model],
    ["input", encodeInput(spec)],
    ["questions", spec.questions.map(({ id, question }) => encodeQuestion(id, question))]
  ]),
  decode: (spec, body) =>
    Result.map(decodeEnvelope(body), ({ answers, model, usage }) => {
      const raw = answers.map((a) => (isJsonObject(a) ? a : {}))
      return {
        reportedModel: model ?? null,
        answers: Codec.answersOf(spec, raw.length === spec.questions.length ? decodeAt(raw) : decodeNamed(raw)),
        usage: Codec.usageOf(usage, Codec.TOKEN_FIELDS)
      }
    })
}
