/**
 * Autoresearch feature discovery: evaluate candidate feature questions with Jev
 * across labeled rows to build a dense numeric feature matrix for tabular ML.
 * Original: https://docs.typesafe.ai/cookbooks/autoresearch_feature_discovery
 * Run: `just cookbook techniques/autoresearch-feature-discovery`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const PolitenessFeatures = Decision.make("politeness-features", {
  revision: "1",
  input: Schema.Struct({ request: Schema.String }),
  questions: [
    ["hasPlease", Q.boolean("Does the request include an explicit politeness marker such as please or thank you?")],
    ["hedged", Q.boolean("Does the request soften the ask with hedging (e.g. could you, would you mind)?")],
    ["imperative", Q.boolean("Is the request phrased as a blunt imperative command?")],
    ["explainsWhy", Q.boolean("Does the request give constructive context explaining why the edit helps?")]
  ]
})

const DATASET = [
  { id: "r1", label: "polite", request: "Could you please revert the typo in section 2 when you have a moment? Thanks!" },
  { id: "r2", label: "impolite", request: "Fix your broken citations immediately, this is unreadable." },
  { id: "r3", label: "polite", request: "Would you mind checking the source link? It currently returns 404." }
] as const

const program = Effect.forEach(
  DATASET,
  (row) =>
    Engine.decide(PolitenessFeatures, { request: row.request }).pipe(
      Effect.map((r) => {
        const f = {
          hasPlease: Option.getOrElse(answeredValue(r.answers.hasPlease), () => 0),
          hedged: Option.getOrElse(answeredValue(r.answers.hedged), () => 0),
          imperative: Option.getOrElse(answeredValue(r.answers.imperative), () => 0),
          explainsWhy: Option.getOrElse(answeredValue(r.answers.explainsWhy), () => 0)
        }
        const linearScore = f.hasPlease + f.hedged + 0.5 * f.explainsWhy - f.imperative
        return { id: row.id, label: row.label, predicted: linearScore >= 0.5 ? "polite" : "impolite", features: f }
      })
    ),
  { concurrency: 3 }
)

const offline = localEngine(({ questionId, input }) => {
  const text = (input as { readonly request: string }).request.toLowerCase()
  if (questionId === "hasPlease") return text.includes("please") || text.includes("thanks") ? 0.98 : 0.04
  if (questionId === "hedged") return text.includes("could you") || text.includes("would you mind") ? 0.96 : 0.05
  if (questionId === "imperative") return text.startsWith("fix ") ? 0.95 : 0.06
  return text.includes("404") || text.includes("typo") ? 0.85 : 0.1
})

runCookbook(program, offline)
