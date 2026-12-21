/**
 * The Classifier.dev wire format (`POST /v1/classify`, dimensions mode, tier
 * `fast`): one text item and up to 20 dimensions, each a single-label choice
 * answered independently with a score per label.
 *
 * Dimension names are positional (`q0`, `q1`, … in call order), so question
 * ids need not fit the 64-character name rule; the id is named in the
 * dimension's instructions. Booleans are the labels `yes` / `no`, scores
 * `level <i>: <level>`, options `<id>` or `<id>: <description>`. These label
 * conventions follow the polyglot driver; the API itself only sees choices.
 * `share_data: false` is always sent (the API retains requests for training
 * by default). No `Idempotency-Key` is sent: a repeated key is a 409, not a
 * replay, so retries would fail.
 *
 * Sources: https://classifier.dev/openapi.json (`ClassifyRequest`,
 * `ClassifyResponse`, `DimensionResult`), https://classifier.dev/developers
 *
 * @since 0.1.0
 */
import { Array as Arr, Option, Result, Schema } from "effect"
import limits from "../../catalog/wire/classifier-dev.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type Json } from "../../wire/Json.ts"
import * as Question from "../../domain/Question.ts"
import * as Wire from "../../wire/Wire.ts"

const ID = "classifier-dev"
const { maxInstructionChars, maxItemChars, maxLabelChars, sentences } = limits

const text = (d: Json): string => (typeof d === "string" ? d : Wire.stringify(d))
const labelled = (head: string, d: Question.Description | null | undefined) => (d === null || d === undefined ? head : `${head}: ${text(d)}`)

type Labels = ReadonlyArray<readonly [label: string, outcome: string]>

/** The labels sent for a question, paired with the outcome each one stands for. */
const labelsOf = (q: Question.Any): Labels =>
  Question.match<Labels>(q, {
    boolean: ({ criteria }) => [[labelled(limits.labels.true, criteria?.true), "true"], [labelled(limits.labels.false, criteria?.false), "false"]],
    choice: ({ options }) => options.map((o) => [labelled(o.label, o.description), o.label] as const),
    score: ({ levels }) => levels.map((l, i) => [`level ${i}: ${text(l.description ?? l.label)}`, l.label] as const),
    other: ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
  })

const instructionsOf = (id: string, q: Question.Any): string => {
  const sentence = Question.match(q, {
    boolean: () => sentences.boolean,
    choice: () => sentences.choice,
    score: () => sentences.score,
    other: () => ""
  })
  return [`Question ${JSON.stringify(id)}.`, sentence, text(q.instructions)].filter((s) => s.length > 0).join(" ")
}

const questionProblems = ({ id, question }: Codec.CallSpec["questions"][number]): ReadonlyArray<Codec.Problem> => {
  const labels = labelsOf(question).map(([label]) => label)
  const long = labels.filter((label) => label.length > maxLabelChars)
  return [
    ...(new Set(labels).size === labels.length ? [] : [{
      problem: `question "${id}": rendered labels are not distinct (${labels.join(" | ")})`,
      hint: "Rename options so that \"id: description\" labels differ"
    }]),
    ...(long.length === 0 ? [] : [{
      problem: `question "${id}": ${long.length} label(s) over ${maxLabelChars} characters`,
      hint: "Shorten option descriptions; they are part of the label"
    }]),
    ...(instructionsOf(id, question).length <= maxInstructionChars ? [] : [{
      problem: `question "${id}": instructions over ${maxInstructionChars} characters`,
      hint: "Shorten the question's instructions"
    }])
  ]
}

const preflight = ({ questions, state }: Codec.CallSpec): ReadonlyArray<Codec.Problem> => [
  ...(typeof state === "string" && (state.length === 0 || state.length > maxItemChars)
    ? [{
      problem: `input is ${state.length} characters; Classifier.dev takes 1 to ${maxItemChars} (longer is paid long context)`,
      hint: "Shorten the input, or use a deployment with a larger context"
    }]
    : []),
  ...questions.flatMap(questionProblems)
]

const decodeEnvelope = Codec.envelopeDecoder(ID, Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  results: Schema.Array(Schema.Unknown),
  usage: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
}))

const decodeDimension = (q: Question.Any, raw: unknown): Codec.DecodedAnswer => {
  if (!isJsonObject(raw)) return Codec.malformed("dimension result is not an object")
  const native = Codec.nativeOf(raw)
  const { label, scores } = raw
  if (!isJsonObject(scores)) return Codec.malformed("no scores (unscored)", native)
  const outcomes = new Map(labelsOf(q))
  const [probabilities, unknown] = Arr.partition(Object.entries(scores), ([l, p]) =>
    Result.fromOption(Option.fromUndefinedOr(outcomes.get(l)), () => l).pipe(
      Result.map((outcome) => [outcome, typeof p === "number" ? p : Number.NaN] as const)
    ))
  if (unknown.length > 0) return Codec.malformed(`unknown label(s) ${unknown.join(", ")}`, native)
  return Codec.DecodedAnswer.Candidate({
    candidate: q.kind === "choice"
      ? { label: typeof label === "string" ? outcomes.get(label) : undefined, probabilities }
      : { probabilities },
    native
  })
}

/** Dimension names are positional; see the module comment. */
const dimension = (index: number): string => `q${index}`

/**
 * The Classifier.dev dimensions codec, version 1.
 *
 * @since 0.1.0
 */
export const codec: Codec.Codec = {
  id: ID,
  version: "1",
  preflight,
  encode: (spec) =>
    Wire.obj([
      ["items", [text(spec.state)]],
      ["tier", limits.tier],
      ["model", spec.model],
      ["dimensions", Wire.obj(spec.questions.map(({ id, question }, i) => [
        dimension(i),
        Wire.obj([["labels", labelsOf(question).map(([label]) => label)], ["instructions", instructionsOf(id, question)]])
      ]))],
      ["share_data", false]
    ]),
  decode: (spec, body) =>
    Result.flatMap(decodeEnvelope(body), ({ model, results: rows, usage }) => {
      const dimensions = rows.length === 1 && isJsonObject(rows[0]) ? rows[0]["dimensions"] : undefined
      return isJsonObject(dimensions)
        ? Result.succeed({
          reportedModel: model ?? null,
          answers: Codec.answersOf(spec, ({ question }, i) =>
            Option.map(Codec.field(dimensions, dimension(i)), (raw) => decodeDimension(question, raw))),
          usage: Codec.usageOf(usage, Codec.TOKEN_FIELDS)
        })
        : Result.fail(new Codec.CodecError({ codec: ID, message: `expected one result row with dimensions, got ${rows.length} rows` }))
    })
}
