import { assert, describe, it } from "@effect/vitest"
import { Array as Arr, Result, Schema } from "effect"
import { type Codec, Deployment, Planner, Q, Wire } from "../../src/index.ts"
import * as Image from "../../src/domain/Image.ts"
import { callSizes } from "../../src/planning/CallSizes.ts"
import * as ContextLimits from "../../src/planning/ContextLimits.ts"
import runtime from "../../src/catalog/runtime.json" with { type: "json" }
import { redImage } from "../fixtures/visual.ts"

const unlimited = { value: Number.MAX_SAFE_INTEGER, evidence: "exact" } as const
const size = (codec: Codec.Codec, spec: Codec.CallSpec) => Wire.byteLength(Wire.stringify(codec.encode(spec)))
const tokens = (bytes: number) => Math.ceil(bytes / runtime.sizing.bytesPerToken)

const Drawn = Schema.Struct({
  kind: Schema.Literals(["boolean", "choice", "score"]),
  text: Schema.String,
  labels: Schema.Array(Schema.String)
})

/** RESPAN carries boolean questions only. */
const toQuestion = (codec: string, { kind, labels, text }: typeof Drawn.Type) => {
  const outcomes = Arr.dedupe(["first", "second", ...labels])
  if (kind === "boolean" || codec === "respan") return Q.boolean(text)
  return kind === "choice" ? Q.choice(text, outcomes) : Q.score(text, outcomes)
}

describe("call sizes", () => {
  const image = Result.getOrThrow(Image.prepare(redImage))
  for (const d of Arr.dedupeWith(Deployment.all, (a, b) => a.codec === b.codec)) {
    const codec = Planner.codecFor(d)
    const deployment = Deployment.with(d, { limits: { ...d.limits, requestTokens: unlimited, questionTokens: unlimited } })
    it.prop(`${d.codec}: equal the size of the encoded call`, [Schema.String, Schema.Array(Drawn), Schema.Boolean], ([state, drawn, withImage]) => {
      const questions = [{ id: "always", question: Q.boolean("Yes?") }, ...drawn.map((q, i) => ({ id: `q${i}"é`, question: toQuestion(d.codec, q) }))]
      const text = { model: d.defaultModel, state }
      const base = withImage && codec.images !== undefined ? { ...text, images: [image] } : text
      const sizes = callSizes(codec, base)
      for (const asked of [questions, ...questions.map((q) => [q])]) assert.strictEqual(sizes.body(asked), size(codec, { ...base, questions: asked }))

      const media = "images" in base ? codec.images?.estimateTokens?.([image]) ?? 0 : 0
      const check = ContextLimits.check(deployment, sizes, questions)
      assert.strictEqual(check.requestEstimate, tokens(size(codec, { ...text, questions })) + media)
      assert.strictEqual(check.questionEstimate, Math.max(...questions.map((q) => tokens(size(codec, { ...text, questions: [q] })))) + media)
    })
  }

  it("one call per question encodes the state once to measure every call", () => {
    const codec = Planner.codecFor(Deployment.perplexity)
    let encoded = 0
    const counting: Codec.Codec = { ...codec, encode: (spec) => { if (spec.state !== "") encoded++; return codec.encode(spec) } }
    const sizes = callSizes(counting, { model: "m", state: "a long state" })
    for (let i = 0; i < 50; i++) sizes.body([{ id: `q${i}`, question: Q.boolean("Yes?") }])
    assert.strictEqual(encoded, 1)
  })
})
