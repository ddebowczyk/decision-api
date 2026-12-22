/**
 * Review a code change by its API impact and its regression risk, asked in one request.
 * Inspired by the change review example of https://github.com/doeixd/discern
 * Run: `just cookbook llms-and-agents/change-review`
 */
import { Array, Effect, Option, Result, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { answeredValue, runCookbook } from "../../_shared/runtime.ts"
import { sampleEngine } from "../../_shared/samples.ts"
import rawCriteria from "./criteria.json" with { type: "json" }
import samples from "./samples.json" with { type: "json" }

const Change = Schema.Struct({ summary: Schema.String, diff: Schema.String })

const ChangeReview = Decision.make("change-review", {
  revision: "1",
  input: Change,
  questions: [
    ["impact", Q.choice("What is the public API impact of this change?", [
      ["none", "No public API impact"],
      ["additive", "Adds API without changing existing behavior"],
      ["behavioral", "Changes the behavior of existing API"],
      ["breaking", "Existing callers can break"]
    ])],
    ["regression", Q.boolean("Is this change likely to cause a regression?")]
  ]
})

type Verdict = "block" | "migration-required" | "second-reviewer" | "ship" | "human-review"

interface Criteria {
  readonly impact: Discern.ChoiceCriteria
  readonly regression: Discern.ProbabilityBand
}

/** Nothing ships on a doubt: either answer being unclear or missing sends the change to a person. */
export const reviewVerdict = (answers: Decision.Answers<typeof ChangeReview>, criteria: Criteria): Verdict =>
  Option.all({
    impact: Discern.certainValue(Discern.discernChoiceAnswer(answers.impact, criteria.impact)),
    risky: Discern.certainValue(Discern.discernBooleanAnswer(answers.regression, criteria.regression))
  }).pipe(
    Option.map(({ impact, risky }): Verdict => {
      if (impact === "breaking") return risky ? "block" : "migration-required"
      return risky ? "second-reviewer" : "ship"
    }),
    Option.getOrElse((): Verdict => "human-review")
  )

const reviewChanges = Effect.fn("ChangeReview.review")(function*(changes: ReadonlyArray<typeof Change.Type>) {
  const criteria: Criteria = yield* Effect.fromResult(Result.all({
    impact: Discern.decodeChoiceCriteria(rawCriteria.impact),
    regression: Discern.decodeProbabilityBand(rawCriteria.regression)
  }))
  return yield* Effect.forEach(changes, (change) =>
    Engine.decide(ChangeReview, change).pipe(
      Effect.map(({ answers }) => ({
        summary: change.summary,
        verdict: reviewVerdict(answers, criteria),
        impact: Option.getOrNull(answeredValue(answers.impact)),
        regression: Option.getOrNull(answeredValue(answers.regression))
      }))
    ), { concurrency: 3 })
})

runCookbook(reviewChanges(Array.map(samples, ({ input }) => input)), sampleEngine(samples))
