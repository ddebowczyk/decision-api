import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { Decision, Engine, Q } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { redImage, Visual } from "../fixtures/visual.ts"
import { has } from "./support.ts"

const Locate = Decision.make("locate", { revision: "1", input: Schema.String, questions: [["square", Q.box("Locate the red area.")]] })

describe.runIf(has("TYPESAFE_API_KEY"))("Jev images live", () => {
  it.effect("answers a bounded question about a synthetic PNG", () =>
    Effect.gen(function*() {
      const result = yield* Engine.decide(Visual, "Inspect the image.", { images: [redImage] })
      const answer = result.answers.red
      assert.strictEqual(answer.status, "answered")
      if (answer.status === "answered") assert.isAbove(answer.value, 0.5)
    }).pipe(Effect.provide(Engine.layerFor(Provider.typesafe()).pipe(Layer.provide(FetchHttpClient.layer)))))

  it.effect("locates a box in a synthetic PNG", () =>
    Effect.gen(function*() {
      const { square } = (yield* Engine.decide(Locate, "Inspect the image.", { images: [redImage] })).answers
      assert.strictEqual(square.status, "answered", JSON.stringify(square))
    }).pipe(Effect.provide(Engine.layerFor(Provider.typesafe()).pipe(Layer.provide(FetchHttpClient.layer)))))
})
