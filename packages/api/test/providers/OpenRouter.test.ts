import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

describe("OpenRouter provider", () => {
  const key = Redacted.make("test-or-key")
  /** The gateway reports a dated build of the model it was asked for. */
  const resolved = `${Deployment.openrouter.defaultModel}-20261216`

  it("declares default and pinned router models in builtIn capabilities", () => {
    for (const model of Deployment.models(Deployment.openrouter)) {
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
      assert.strictEqual(sent.model, Deployment.openrouter.defaultModel)
      assert.deepStrictEqual(sent.state, triageInput)
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.refund.origin.resolvedModel, resolved)
      assert.strictEqual(r.usage?.inputTokens, 275)
      assert.strictEqual(r.usage?.outputTokens, 20)
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.openrouter({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: {
              id: "gen-dec-1",
              model: resolved,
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
