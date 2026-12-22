/**
 * Verify an LLM's answer against its source paragraphs with three Noul checks.
 * Original: https://docs.typesafe.ai/cookbooks/verify_llm_outputs
 * Run: `just cookbook llms-and-agents/verify-llm-outputs`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const VerifyAnswer = Decision.make("verify-llm-outputs", {
  revision: "1",
  input: Schema.Struct({
    sourceParagraphs: Schema.Array(Schema.String),
    answer: Schema.String
  }),
  questions: [
    ["grounded", Q.boolean("Is every factual claim in the answer directly supported by the source paragraphs?")],
    ["noContradiction", Q.boolean("Is the answer free of any statement that contradicts the source paragraphs?")],
    ["complete", Q.boolean("Does the answer include all essential caveats or conditions stated in the sources?")]
  ]
})

const verify = Effect.fn("VerifyLlmOutputs.check")(function*(sourceParagraphs: ReadonlyArray<string>, answer: string) {
  const r = yield* Engine.decide(VerifyAnswer, { sourceParagraphs, answer })
  const grounded = Option.getOrElse(answeredValue(r.answers.grounded), () => 0)
  const noContradiction = Option.getOrElse(answeredValue(r.answers.noContradiction), () => 0)
  const complete = Option.getOrElse(answeredValue(r.answers.complete), () => 0)
  const pass = grounded >= 0.8 && noContradiction >= 0.85 && complete >= 0.7
  return { answer, route: pass ? "deliver" : "human-review", scores: { grounded, noContradiction, complete } }
})

const sources = [
  "Refunds are issued within 14 days of purchase for unused items in original packaging.",
  "Digital gift cards and final-sale items are non-refundable."
]

const program = Effect.forEach(
  [
    "Unused items in original packaging can be refunded within 14 days, excluding gift cards and final-sale items.",
    "All items including gift cards can be refunded anytime within 30 days."
  ],
  (answer) => verify(sources, answer),
  { concurrency: 2 }
)

const offline = localEngine(({ questionId, input }) => {
  const answer = (input as { readonly answer: string }).answer
  const accurate = answer.includes("14 days")
  if (questionId === "grounded") return accurate ? 0.96 : 0.08
  if (questionId === "noContradiction") return accurate ? 0.99 : 0.04
  return accurate ? 0.92 : 0.15
})

runCookbook(program, offline)
