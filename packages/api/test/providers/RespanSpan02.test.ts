import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

describe("Respan Span-02 provider", () => {
  const key = Redacted.make("test-respan-key")

  it("declares span-02 in builtIn capabilities separately from span-01", () => {
    const decl = Capabilities.get(Capabilities.builtIn, "respan", "span-02")
    assert.isDefined(decl)
    assert.deepStrictEqual(decl?.capabilities.primitives.map((p) => p.kind).sort(), ["boolean", "choice", "score"])
    assert.strictEqual(Deployment.respanSpan02.path, "/api/v1/decisions")
  })

  it.effect("routes Provider.respan({ model: 'span-02' }) to /api/v1/decisions with System One body", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://api.respan.ai/api/v1/decisions")
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "span-02")
      assert.deepStrictEqual(sent.state, triageInput)
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.team.status, "answered")
      assert.strictEqual(r.answers.urgency.status, "answered")
      assert.strictEqual(r.attempts[0]!.requestId, "respan-log-42")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.respan({ apiKey: key, model: "span-02", retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            headers: { "x-respan-log-id": "respan-log-42" },
            body: {
              model: "span-02",
              answers: {
                refund: { type: "noul", noul: 0.999 },
                team: { type: "choice", choice: "billing", probabilities: { billing: 0.98, technical: 0.01, sales: 0.01 }, confidence: 0.97 },
                urgency: { type: "score", score: 1.99, probabilities: { "0": 0.001, "1": 0.009, "2": 0.99 }, confidence: 0.98 }
              },
              usage: { input_tokens: 580, output_tokens: 1 }
            }
          }]))
        )
      )
    ))
})
