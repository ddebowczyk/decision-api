/**
 * Typed signature-style decision pipeline (DSPy quickstart pattern in native Effect TS).
 * Original: https://docs.typesafe.ai/cookbooks/dspy_quickstart
 * Run: `just cookbook integrations/dspy-quickstart`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"

const ReviewSignature = Decision.make("product-review-signature", {
  revision: "1",
  input: Schema.Struct({ review: Schema.String }),
  questions: [
    ["recommend", Q.boolean("Would the reviewer recommend this product to others?")],
    ["aspect", Q.choice("Which product aspect is the main focus of the review?", ["battery", "shipping", "build_quality", "price"])],
    ["rating", Q.score("Overall satisfaction level", ["Very negative", "Mixed", "Very positive"])]
  ]
})

const program = Effect.gen(function*() {
  const r = yield* Engine.decide(ReviewSignature, {
    review: "Battery easily lasts 3 days on a single charge. Best travel earbuds I have owned."
  })
  return {
    recommend: Option.getOrElse(answeredValue(r.answers.recommend), () => 0),
    aspect: Option.getOrUndefined(answeredValue(r.answers.aspect)),
    aspectConfidence: Option.getOrElse(topProbability(r.answers.aspect), () => 0),
    rating: Option.getOrElse(answeredValue(r.answers.rating), () => 1)
  }
})

const offline = localEngine(({ questionId }) => {
  if (questionId === "recommend") return 0.98
  if (questionId === "aspect") return FakeEngine.distribution({ battery: 0.94, shipping: 0.01, build_quality: 0.03, price: 0.02 })
  return "Very positive"
})

runCookbook(program, offline)
