/**
 * Parallel questions: batch 13 independent regulatory questions into ONE call
 * and inspect the plan via Planner.preview.
 * Original: https://docs.typesafe.ai/cookbooks/parallel_questions
 * Run: `just cookbook techniques/parallel-questions`
 */
import { Effect, Option, Result, Schema } from "effect"
import { Decision, Deployment, Engine, Planner, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const GdprBriefing = Decision.make("gdpr-regulatory-briefing", {
  revision: "1",
  input: Schema.Struct({ article: Schema.String }),
  questions: [
    ["territorialScope", Q.boolean("Does the text state GDPR applies outside the EU when targeting EU residents?")],
    ["rightToErasure", Q.boolean("Does the text mention the right to erasure (right to be forgotten)?")],
    ["breach72h", Q.boolean("Does the text require breach notification within 72 hours?")],
    ["dpoRequired", Q.boolean("Does the text describe when a Data Protection Officer is required?")],
    ["maxFine4Pct", Q.boolean("Does the text state maximum fines up to 4% of global annual turnover?")],
    ["consentExplicit", Q.boolean("Does the text require freely given, specific, informed consent?")],
    ["dataPortability", Q.boolean("Does the text mention data portability?")],
    ["privacyByDesign", Q.boolean("Does the text mention data protection by design and by default?")],
    ["childConsentAge", Q.boolean("Does the text specify a minimum age for child consent?")],
    ["adequacyDecisions", Q.boolean("Does the text discuss cross-border transfers and adequacy decisions?")],
    ["supervisoryAuth", Q.boolean("Does the text describe national supervisory authorities?")],
    ["effective2018", Q.boolean("Does the text state GDPR became enforceable in May 2018?")],
    ["replaces1995", Q.boolean("Does the text note GDPR replaced the 1995 Data Protection Directive?")]
  ]
})

const article =
  "The GDPR became enforceable on 25 May 2018, replacing the 1995 Data Protection Directive. " +
  "It applies to organizations worldwide processing EU residents' data, requires breach notification within 72 hours, " +
  "establishes the right to erasure and data portability, requires privacy by design, and sets fines up to 4% of global turnover."

const program = Effect.gen(function*() {
  const prepared = yield* Decision.prepare(GdprBriefing, { article })
  const batchedPlan = Result.getOrThrow(Planner.plan(prepared, Deployment.typesafe))
  const isolatedPlan = Result.getOrThrow(Planner.plan(prepared, Deployment.perplexity, { allow: ["split-for-isolation"] }))
  const result = yield* Engine.decide(GdprBriefing, { article })

  const summary = Object.fromEntries(
    Object.entries(result.answers).map(([k, a]) => [k, Option.getOrElse(answeredValue(a), () => 0)])
  )
  return {
    batchedCallsOnTypeSafe: batchedPlan.calls.length,
    isolatedCallsOnJointDeployment: isolatedPlan.calls.length,
    questionsAnswered: Object.keys(summary).length,
    summary
  }
})

const offline = localEngine(({ questionId }) =>
  ["territorialScope", "rightToErasure", "breach72h", "maxFine4Pct", "dataPortability", "privacyByDesign", "effective2018", "replaces1995"].includes(questionId)
    ? 0.98
    : 0.12
)

runCookbook(program, offline)
