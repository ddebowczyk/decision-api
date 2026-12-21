/**
 * The System One wire format (TypeSafe, Basal, Perplexity): shared `state`,
 * questions keyed by name, answers keyed by the same names.
 *
 * Choice criteria are written in option order, even for integer-like labels.
 * Score criteria are the level descriptions, lowest first; answers key their
 * probabilities by level index.
 *
 * @since 0.1.0
 */
import { Option, Result } from "effect"
import * as Codec from "./Codec.ts"
import { isJsonObject } from "./Json.ts"
import * as Question from "../domain/Question.ts"
import * as Wire from "./Wire.ts"

const ID = "system-one"

const criteriaOf = ({ criteria }: Question.BooleanQuestion): ReadonlyArray<readonly [string, Wire.Value]> => {
  const entries = Wire.present([["true", criteria?.true], ["false", criteria?.false]])
  return entries.length > 0 ? [["criteria", Wire.obj(entries)]] : []
}

const encodeQuestion = (q: Question.Any): Wire.Value =>
  Question.match<Wire.Value>(q, {
    box: ({ instructions }) => Wire.obj([["type", "box"], ["instructions", instructions]]),
    boolean: (b) => Wire.obj([["type", "noul"], ["instructions", b.instructions], ...criteriaOf(b)]),
    choice: ({ instructions, options }) =>
      Wire.obj([["type", "choice"], ["instructions", instructions], ["criteria", Wire.obj(options.map((o) => [o.label, o.description]))]]),
    score: ({ instructions, levels }) =>
      Wire.obj([["type", "score"], ["instructions", instructions], ["criteria", levels.map((l) => l.description ?? l.label)]]),
    other: ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
  })

/**
 * One keyed System One answer (`noul`, `choice`, `score` or `box`).
 * @internal
 */
export const decodeAnswer = (q: Question.Any, raw: unknown): Codec.DecodedAnswer => {
  if (!isJsonObject(raw)) return Codec.malformed("answer is not an object")
  const native = Codec.nativeOf(raw)
  const expected = q.kind === "boolean" ? "noul" : q.kind
  if (raw["type"] !== undefined && raw["type"] !== expected) {
    return Codec.malformed(`expected a ${expected} answer, got ${String(raw["type"])}`, native)
  }
  return Question.match(q, {
    box: () => Codec.DecodedAnswer.Candidate({ candidate: { box: raw["box"] }, native }),
    boolean: () => Codec.probabilityOfTrue(raw["noul"], "noul", native),
    choice: () => Codec.chosenLabel(raw["choice"], Codec.probabilityEntries(raw["probabilities"]), native),
    score: ({ levels }) =>
      Codec.DecodedAnswer.Candidate({
        candidate: {
          probabilities: Codec.probabilityEntries(raw["probabilities"], Codec.levelLabel(levels)),
          // Fastino's `score` is the integer argmax; its weighted value is `expected_level`.
          nativeScore: Codec.finiteOrUndefined(raw["expected_level"]) ?? Codec.finiteOrUndefined(raw["score"])
        },
        native
      }),
    other: ({ kind }) => Codec.malformed(`no decoder for ${kind}`, native)
  })
}

/** Reported counts; the total is the sum when only the parts are given. */
const usageOf = (fields: { readonly [k: string]: unknown } | undefined): Codec.Usage => {
  const usage = Codec.usageOf(fields, Codec.TOKEN_FIELDS)
  const { inputTokens, outputTokens, totalTokens } = usage
  return totalTokens === undefined && inputTokens !== undefined && outputTokens !== undefined
    ? { ...usage, totalTokens: inputTokens + outputTokens }
    : usage
}

const fail = (message: string) => Result.fail(new Codec.CodecError({ codec: ID, message }))

/**
 * A System One body, with `extra` top-level fields after the shared ones.
 *
 * @since 0.1.0
 */
export const encode = (spec: Omit<Codec.CallSpec, "state"> & { readonly state: Wire.Value }, extra: ReadonlyArray<readonly [string, Wire.Value]> = []): Wire.Value =>
  Wire.obj([
    ["model", spec.model],
    ["state", spec.state],
    ["questions", Wire.obj(spec.questions.map(({ id, question }) => [id, encodeQuestion(question)]))],
    ...extra
  ])

/** A System One body with a top-level `images` list of data URLs. @internal */
export const encodeWithImages = (spec: Codec.CallSpec): Wire.Value =>
  encode(spec, spec.images?.length ? [["images", spec.images.map(Codec.dataUrl)]] : [])

/**
 * The System One codec, version 1.
 *
 * @since 0.1.0
 */
export const codec: Codec.Codec = {
  id: ID,
  version: "1",
  encode,
  decode: (spec, body) => {
    if (!isJsonObject(body)) return fail("expected response object")
    const { answers, model, usage } = body
    if (!isJsonObject(answers)) return fail("expected answers object")
    if (model !== undefined && typeof model !== "string") return fail("expected model to be a string")
    if (usage !== undefined && !isJsonObject(usage)) return fail("expected usage to be an object")
    return Result.succeed({
      reportedModel: model ?? null,
      answers: Codec.answersOf(spec, ({ id, question }) => Option.map(Codec.field(answers, id), (raw) => decodeAnswer(question, raw))),
      usage: usageOf(usage)
    })
  }
}
