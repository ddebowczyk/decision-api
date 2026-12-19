import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

describe("Microsoft Foundry Decision provider", () => {
  const key = Redacted.make("test-azure-token")

  it("declares microsoft-decision-1 and microsoft-decision-1.1 in builtIn capabilities", () => {
    for (const model of ["microsoft-decision-1", "microsoft-decision-1.1"]) {
      assert.isDefined(Capabilities.get(Capabilities.builtIn, "microsoft", model), model)
    }
    assert.strictEqual(Deployment.microsoft.path, "/providers/microsoft/v1/systemone")
  })

  it.effect("interpolates Foundry resource and sends System One payload", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://my-foundry.services.ai.azure.com/providers/microsoft/v1/systemone")
      assert.strictEqual(req!.headers["authorization"], "<redacted>")
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "microsoft-decision-1.1")
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.refund.origin.resolvedModel, "microsoft-decision-1.1")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.microsoft({
          apiKey: key,
          urlParams: { resource: "my-foundry" },
          retry: { times: 0 }
        })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: {
              model: "microsoft-decision-1.1",
              answers: {
                refund: { type: "noul", noul: 0.99 },
                team: { type: "choice", choice: "billing", probabilities: { billing: 0.96, technical: 0.03, sales: 0.01 }, confidence: 0.96 },
                urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 }, confidence: 0.8 }
              },
              usage: { input_tokens: 190, output_tokens: 0 }
            }
          }]))
        )
      )
    ))
})
