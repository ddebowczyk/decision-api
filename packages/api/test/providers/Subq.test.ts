import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

describe("Subquadratic SubQ Snap provider", () => {
  const key = Redacted.make("test-subq-key")

  it("declares subq-snap-1.3 and subq-snap-latest with 384K context and 2500 choices", () => {
    const decl = Capabilities.get(Capabilities.builtIn, "subq", "subq-snap-1.3")
    assert.isDefined(decl)
    assert.isDefined(Capabilities.get(Capabilities.builtIn, "subq", "subq-snap-latest"))
    assert.deepStrictEqual(Deployment.subq.limits.questionsPerCall, { value: 256, evidence: "exact" })
    assert.deepStrictEqual(Deployment.subq.limits.requestTokens, { value: 393_216, evidence: "exact" })
  })

  it.effect("sends System One payload to https://api.subq.ai/v1/systemone", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://api.subq.ai/v1/systemone")
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "subq-snap-1.3")
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.team.status, "answered")
      assert.strictEqual(r.answers.urgency.status, "answered")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.subq({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: {
              model: "subq-snap-1.3",
              answers: {
                refund: { type: "noul", noul: 0.99 },
                team: { type: "choice", choice: "billing", probabilities: { billing: 0.97, technical: 0.02, sales: 0.01 }, confidence: 0.97 },
                urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 }, confidence: 0.8 }
              },
              usage: { input_tokens: 210, output_tokens: 0 }
            }
          }]))
        )
      )
    ))
})
