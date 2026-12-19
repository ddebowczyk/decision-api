import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"
import { redImage, Visual } from "../fixtures/visual.ts"

describe("Inception Mercury Decide provider", () => {
  const key = Redacted.make("test-inception-key")

  it("declares mercury-decide with image support and documented bounds", () => {
    const decl = Capabilities.get(Capabilities.builtIn, "inception", "mercury-decide")
    assert.isDefined(decl)
    assert.strictEqual(decl?.features["images"]?.support, "supported")
    assert.strictEqual(decl?.features["images"]?.adapterSupport, "supported")
    assert.strictEqual(Deployment.inception.path, "/v1/decisions")
  })

  it.effect("sends System One payload to https://api.inceptionlabs.ai/v1/decisions", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://api.inceptionlabs.ai/v1/decisions")
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "mercury-decide")
      assert.deepStrictEqual(sent.state, triageInput)
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.team.status, "answered")
      assert.strictEqual(r.answers.urgency.status, "answered")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.inception({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: {
              model: "mercury-decide",
              answers: {
                refund: { type: "noul", noul: 0.97 },
                team: { type: "choice", choice: "billing", probabilities: { billing: 0.98, technical: 0.01, sales: 0.01 }, confidence: 0.98 },
                urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 }, confidence: 0.8 }
              },
              usage: { input_tokens: 48, output_tokens: 1 }
            }
          }]))
        )
      )
    ))

  it.effect("encodes inline images as image_url parts inside state and rejects >16 images", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Visual, "Checkout screenshot", { images: [redImage] })
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      const sent = JSON.parse(req!.body!)
      assert.deepStrictEqual(sent.state, [
        { type: "text", text: "Checkout screenshot" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${redImage.dataBase64}` } }
      ])
      assert.strictEqual(r.answers.red.status, "answered")

      const tooMany = yield* Effect.result(
        Engine.decide(Visual, "too many", { images: Array.from({ length: 17 }, () => redImage) })
      )
      assert.isTrue(tooMany._tag === "Failure" && tooMany.failure._tag === "PlanError" && tooMany.failure.reason === "provider-constraint")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.inception({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: { model: "mercury-decide", answers: { red: { type: "noul", noul: 0.99 } } }
          }]))
        )
      )
    ))
})
