/**
 * Question tuning: compare a single Noul question against a decomposed multi-Noul
 * version on labeled data using Brier score and accuracy.
 * Original: https://docs.typesafe.ai/cookbooks/question_tuning
 * Run: `just cookbook integrations/question-tuning`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const SingleNoul = Decision.make("refund-single", {
  revision: "1",
  input: Schema.Struct({ caseText: Schema.String }),
  questions: [["eligible", Q.boolean("Is this customer eligible for a refund?")]]
})

const DecomposedNoul = Decision.make("refund-decomposed", {
  revision: "1",
  input: Schema.Struct({ caseText: Schema.String }),
  questions: [
    ["withinWindow", Q.boolean("Was the item purchased within the last 14 days?")],
    ["unused", Q.boolean("Is the item unused and in original packaging?")],
    ["notFinalSale", Q.boolean("Is the item NOT a final-sale or digital gift card item?")]
  ]
})

const LABELED = [
  { caseText: "Bought 5 days ago, unopened box, standard headphones.", label: 1 },
  { caseText: "Bought 3 days ago, digital gift card already redeemed.", label: 0 },
  { caseText: "Bought 25 days ago, unused sweater.", label: 0 }
] as const

const brier = (preds: ReadonlyArray<{ readonly p: number; readonly label: number }>): number =>
  preds.reduce((s, r) => s + (r.p - r.label) ** 2, 0) / preds.length

const program = Effect.gen(function*() {
  const single = yield* Effect.forEach(
    LABELED,
    (row) => Engine.decide(SingleNoul, { caseText: row.caseText }).pipe(
      Effect.map((r) => ({ label: row.label, p: Option.getOrElse(answeredValue(r.answers.eligible), () => 0) }))
    ),
    { concurrency: 3 }
  )
  const decomposed = yield* Effect.forEach(
    LABELED,
    (row) => Engine.decide(DecomposedNoul, { caseText: row.caseText }).pipe(
      Effect.map((r) => {
        const p =
          Option.getOrElse(answeredValue(r.answers.withinWindow), () => 0) *
          Option.getOrElse(answeredValue(r.answers.unused), () => 0) *
          Option.getOrElse(answeredValue(r.answers.notFinalSale), () => 0)
        return { label: row.label, p }
      })
    ),
    { concurrency: 3 }
  )
  return {
    singleBrier: Number(brier(single).toFixed(4)),
    decomposedBrier: Number(brier(decomposed).toFixed(4))
  }
})

const offline = localEngine(({ definition, questionId, input }) => {
  const text = (input as { readonly caseText: string }).caseText.toLowerCase()
  if (definition.name === "refund-single") {
    return text.includes("headphones") ? 0.85 : text.includes("gift card") ? 0.35 : 0.25
  }
  if (questionId === "withinWindow") return text.includes("25 days") ? 0.02 : 0.98
  if (questionId === "unused") return text.includes("redeemed") ? 0.05 : 0.97
  return text.includes("gift card") ? 0.02 : 0.99
})

runCookbook(program, offline)
