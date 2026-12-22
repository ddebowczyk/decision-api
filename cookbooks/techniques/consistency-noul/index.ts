/**
 * Self-consistency for Noul questions: ask a claim question and its logical negation
 * concurrently to check P(yes) + P(negated) ≈ 1 without ground-truth labels.
 * Original: https://docs.typesafe.ai/cookbooks/consistency_noul_cookbook
 * Run: `just cookbook techniques/consistency-noul`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const ClaimCheck = Decision.make("claim-consistency", {
  revision: "1",
  input: Schema.Struct({ claim: Schema.String }),
  questions: [
    ["covered", Q.boolean("Is this water-damage claim covered under the standard homeowner policy?")],
    ["excluded", Q.boolean("Is this water-damage claim excluded under the standard homeowner policy?")]
  ]
})

const program = Effect.forEach(
  [
    "Burst kitchen pipe flooded hardwood floors while homeowner was at work.",
    "Slow foundation seepage over three winters caused basement mold."
  ],
  (claim) =>
    Engine.decide(ClaimCheck, { claim }).pipe(
      Effect.map((r) => {
        const covered = Option.getOrElse(answeredValue(r.answers.covered), () => 0)
        const excluded = Option.getOrElse(answeredValue(r.answers.excluded), () => 0)
        const complementarityGap = Math.abs(covered + excluded - 1)
        return { claim, covered, excluded, complementarityGap, consistent: complementarityGap <= 0.1 }
      })
    ),
  { concurrency: 2 }
)

const offline = localEngine(({ questionId, input }) => {
  const claim = (input as { readonly claim: string }).claim.toLowerCase()
  const isBurst = claim.includes("burst")
  return questionId === "covered" ? (isBurst ? 0.92 : 0.11) : (isBurst ? 0.09 : 0.88)
})

runCookbook(program, offline)
