import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"
import { redImage, Visual } from "../fixtures/visual.ts"

describe("Liquid AI d1 provider", () => {
  const key = Redacted.make("test-liquid-key")

  it("declares d1 and d1-ultra with image support", () => {
    for (const model of ["d1", "d1-ultra"]) {
      const decl = Capabilities.get(Capabilities.builtIn, "liquid", model)
      assert.isDefined(decl, model)
      assert.strictEqual(decl?.features["images"]?.support, "supported")
      assert.strictEqual(decl?.features["images"]?.adapterSupport, "supported")
    }
    assert.strictEqual(Deployment.liquid.path, "/decisions/v1/systemone")
  })

  it.effect("sends System One payload with optional top-level images array", () =>
    Effect.gen(function*() {
      const r1 = yield* Engine.decide(Triage, triageInput)
      assert.strictEqual(r1.answers.refund.status, "answered")
      const r2 = yield* Engine.decide(Visual, "Inspect board", { images: [redImage] })
      assert.strictEqual(r2.answers.red.status, "answered")
      const [req1, req2] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req1!.url, "https://api.liquid.ai/decisions/v1/systemone")
      assert.strictEqual(JSON.parse(req1!.body!).model, "d1-ultra")
      assert.deepStrictEqual(JSON.parse(req2!.body!).images, [`data:image/png;base64,${redImage.dataBase64}`])
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.liquid({ apiKey: key, model: "d1-ultra", retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([
            {
              status: 200,
              body: {
                model: "d1-ultra",
                answers: {
                  refund: { type: "noul", noul: 0.99 },
                  team: { type: "choice", choice: "billing", probabilities: { billing: 0.98, technical: 0.01, sales: 0.01 } },
                  urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 } }
                },
                usage: { input_tokens: 180, output_tokens: 0 }
              }
            },
            {
              status: 200,
              body: { model: "d1-ultra", answers: { red: { type: "noul", noul: 0.99 } } }
            }
          ]))
        )
      )
    ))
})
