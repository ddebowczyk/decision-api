/**
 * Line-by-line semantic search: one Choice over line IDs + one Noul checking answerability.
 * Original: https://docs.typesafe.ai/cookbooks/semantic_find
 * Run: `just cookbook search-and-matching/semantic-find`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"

const LINES = [
  ["L1", "You must be at least 13 years old to create an account."],
  ["L2", "You retain ownership of all code and content you upload."],
  ["L3", "We may suspend accounts that violate our Acceptable Use Policy."],
  ["L4", "You can cancel your paid plan at any time from Billing Settings."]
] as const

const SemanticFind = Decision.make("semantic-find", {
  revision: "1",
  input: Schema.Struct({ query: Schema.String, document: Schema.Array(Schema.String) }),
  questions: [
    ["answerable", Q.boolean("Does the document contain an answer to the query?")],
    ["bestLine", Q.choice("Which line best answers the query?", LINES)]
  ]
})

const searchLines = Effect.fn("SemanticFind.search")(function*(query: string) {
  const r = yield* Engine.decide(SemanticFind, { query, document: LINES.map(([id, text]) => `${id}: ${text}`) })
  const answerable = Option.getOrElse(answeredValue(r.answers.answerable), () => 0)
  const bestLine = Option.getOrUndefined(answeredValue(r.answers.bestLine))
  return {
    query,
    answerable,
    match: answerable >= 0.6 && bestLine !== undefined
      ? { lineId: bestLine, text: LINES.find(([id]) => id === bestLine)?.[1], confidence: Option.getOrElse(topProbability(r.answers.bestLine), () => 0) }
      : null
  }
})

const program = Effect.forEach(
  ["Do I keep copyright over repositories I push?", "What is the SLA uptime credit percentage?"],
  searchLines,
  { concurrency: 2 }
)

const offline = localEngine(({ questionId, input }) => {
  const query = (input as { readonly query: string }).query.toLowerCase()
  const hit = query.includes("copyright")
  if (questionId === "answerable") return hit ? 0.97 : 0.05
  return hit
    ? FakeEngine.distribution({ L1: 0.01, L2: 0.96, L3: 0.02, L4: 0.01 })
    : FakeEngine.distribution({ L1: 0.25, L2: 0.25, L3: 0.25, L4: 0.25 })
})

runCookbook(program, offline)
