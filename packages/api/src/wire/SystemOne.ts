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
import { Match, Result } from "effect"
import * as Codec from "./Codec.ts"
import { isJsonObject, type JsonObject } from "./Json.ts"
import type * as Question from "../domain/Question.ts"
import * as Wire from "./Wire.ts"

const encodeQuestion = (q: Question.Any): Wire.Value =>
  Match.value(q.kind).pipe(
    Match.when("box", () => Wire.obj([["type", "box"], ["instructions", q.instructions]])),
    Match.when("boolean", () => {
      const c = (q as Question.BooleanQuestion).criteria
      const criteria = c === undefined
        ? []
        : [
          ...(c.true !== undefined ? [["true", c.true] as const] : []),
          ...(c.false !== undefined ? [["false", c.false] as const] : [])
        ]
      return Wire.obj([
        ["type", "noul"],
        ["instructions", q.instructions],
        ...(criteria.length > 0 ? [["criteria", Wire.obj(criteria)] as const] : [])
      ])
    }),
    Match.when("choice", () =>
      Wire.obj([
        ["type", "choice"],
        ["instructions", q.instructions],
        ["criteria", Wire.obj((q as Question.ChoiceQuestion<string>).options.map((o) => [o.label, o.description]))]
      ])
    ),
    Match.when("score", () =>
      Wire.obj([
        ["type", "score"],
        ["instructions", q.instructions],
        ["criteria", (q as Question.ScoreQuestion<string>).levels.map((l) => l.description ?? l.label)]
      ])
    ),
    Match.orElse(() => {
      throw new TypeError(`SystemOne: no encoder for ${q.kind}; the planner should have rejected it`)
    })
  )

const nativeOf = (a: JsonObject): { readonly confidence: number | undefined; readonly fields: JsonObject } => ({
  confidence: Codec.finiteOrUndefined(a["confidence"]),
  fields: a
})

const numericEntries = (u: unknown): ReadonlyArray<readonly [string, number]> | undefined => {
  if (!isJsonObject(u)) return undefined
  const out: Array<readonly [string, number]> = []
  for (const k in u) {
    if (!Object.hasOwn(u, k)) continue
    const v = u[k]
    out.push([k, typeof v === "number" ? v : Number.NaN])
  }
  return out
}

const scoreEntries = (u: unknown, levels: ReadonlyArray<Question.Option<string>>): ReadonlyArray<readonly [string, number]> | undefined => {
  if (!isJsonObject(u)) return undefined
  const out: Array<readonly [string, number]> = []
  for (const k in u) {
    if (!Object.hasOwn(u, k)) continue
    const v = u[k]
    out.push([levels[Number(k)]?.label ?? `#${k}`, typeof v === "number" ? v : Number.NaN])
  }
  return out
}

const decodeAnswer = (q: Question.Any, raw: unknown): Codec.DecodedAnswer => {
  if (!isJsonObject(raw)) return { _tag: "Malformed", problem: "answer is not an object", native: { confidence: undefined, fields: {} } }
  const native = nativeOf(raw)
  const expected = q.kind === "boolean" ? "noul" : q.kind
  if (raw["type"] !== undefined && raw["type"] !== expected) {
    return { _tag: "Malformed", problem: `expected a ${expected} answer, got ${String(raw["type"])}`, native }
  }
  return Match.value(q.kind).pipe(
    Match.when("box", (): Codec.DecodedAnswer => ({ _tag: "Candidate", candidate: { box: raw["box"] }, native })),
    Match.when("boolean", (): Codec.DecodedAnswer => {
      const p = raw["noul"]
      return typeof p !== "number"
        ? { _tag: "Malformed", problem: "noul is not a number", native }
        : { _tag: "Candidate", candidate: { probabilities: [["true", p], ["false", 1 - p]] }, native }
    }),
    Match.when("choice", (): Codec.DecodedAnswer => {
      const label = raw["choice"]
      return label !== undefined && typeof label !== "string"
        ? { _tag: "Malformed", problem: "choice is not a string", native }
        : { _tag: "Candidate", candidate: { label, probabilities: numericEntries(raw["probabilities"]) }, native }
    }),
    Match.orElse((): Codec.DecodedAnswer => {
      const levels = (q as Question.ScoreQuestion<string>).levels
      const probabilities = scoreEntries(raw["probabilities"], levels)
      // Fastino's `score` is the integer argmax; its weighted value is `expected_level`.
      const nativeScore = Codec.finiteOrUndefined(raw["expected_level"]) ?? Codec.finiteOrUndefined(raw["score"])
      return { _tag: "Candidate", candidate: { probabilities, nativeScore }, native }
    })
  )
}

const usageOf = (u: { readonly [k: string]: unknown } | undefined): Codec.Usage => {
  if (u === undefined) return Codec.unknownUsage
  const input = Codec.finiteOrUndefined(u["input_tokens"])
  const output = Codec.finiteOrUndefined(u["output_tokens"])
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: Codec.finiteOrUndefined(u["total_tokens"]) ?? (input !== undefined && output !== undefined ? input + output : undefined),
    fields: u as JsonObject
  }
}

/**
 * The System One codec, version 1.
 *
 * @since 0.1.0
 */
export const encode = (spec: Codec.CallSpec, extra: ReadonlyArray<readonly [string, Wire.Value]> = []): Wire.Value =>
    Wire.obj([
      ["model", spec.model],
      ["state", spec.state],
      ["questions", Wire.obj(spec.questions.map(({ id, question }) => [id, encodeQuestion(question)]))],
      ...extra
    ])

export const codec: Codec.Codec = {
  id: "system-one",
  version: "1",
  encode,
  decode: (spec, body) => {
    if (!isJsonObject(body)) return Result.fail(new Codec.CodecError({ codec: "system-one", message: "expected response object" }))
    const rawAnswers = body["answers"]
    if (!isJsonObject(rawAnswers)) return Result.fail(new Codec.CodecError({ codec: "system-one", message: "expected answers object" }))
    const rawModel = body["model"]
    if (rawModel !== undefined && typeof rawModel !== "string") {
      return Result.fail(new Codec.CodecError({ codec: "system-one", message: "expected model to be a string" }))
    }
    const rawUsage = body["usage"]
    if (rawUsage !== undefined && !isJsonObject(rawUsage)) {
      return Result.fail(new Codec.CodecError({ codec: "system-one", message: "expected usage to be an object" }))
    }
    const answers = new Map<string, Codec.DecodedAnswer>()
    for (const { id, question } of spec.questions) {
      if (Object.hasOwn(rawAnswers, id)) answers.set(id, decodeAnswer(question, rawAnswers[id]))
    }
    return Result.succeed({
      reportedModel: rawModel ?? null,
      answers,
      usage: usageOf(rawUsage)
    })
  }
}
