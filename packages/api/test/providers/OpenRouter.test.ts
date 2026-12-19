import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

describe("OpenRouter provider", () => {
  const key = Redacted.make("test-or-key")

  it("declares default and pinned router models in builtIn capabilities", () => {
    for (const model of ["typesafe/jev-1.13", "inception/mercury-decide", "liquid/d1", "microsoft/microsoft-decision-1"]) {
      assert.isDefined(Capabilities.get(Capabilities.builtIn, "openrouter", model), model)
    }
    assert.strictEqual(Deployment.openrouter.path, "/v1/systemone")
  })

  it.effect("sends System One payload to https://openrouter.ai/api/v1/systemone", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://openrouter.ai/api/v1/systemone")
      assert.strictEqual(req!.headers["authorization"], "<redacted>")
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "typesafe/jev-1.13")
      assert.deepStrictEqual(sent.state, triageInput)
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.refund.origin.resolvedModel, "typesafe/jev-1.13-20260917")
      assert.strictEqual(r.usage?.inputTokens, 275)
      assert.strictEqual(r.usage?.outputTokens, 20)
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.openrouter({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: {
              id: "gen-dec-1",
              model: "typesafe/jev-1.13-20260917",
              provider: "TypeSafe",
              answers: {
                refund: { type: "noul", noul: 0.98 },
                team: { type: "choice", choice: "billing", probabilities: { billing: 0.99, technical: 0.005, sales: 0.005 } },
                urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 } }
              },
              usage: { input_tokens: 275, output_tokens: 20, cost: 0.00003 }
            }
          }]))
        )
      )
    ))
})
