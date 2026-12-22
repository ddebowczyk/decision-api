/**
 * Banking assistant router: route directly when confident, otherwise ask the customer
 * to pick among the top-K routes Jev rated likeliest.
 * Original: https://docs.typesafe.ai/cookbooks/pydantic_ai_banking_assistant
 * Run: `just cookbook integrations/pydantic-ai-banking-assistant`
 */
import { Effect, Match, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const BankingRoute = Decision.make("banking-assistant-route", {
  revision: "1",
  input: Schema.Struct({ message: Schema.String }),
  questions: [
    ["route", Q.choice("Which banking workflow fits this customer request?", [
      ["card_dispute", "Report unauthorized or duplicate card transaction"],
      ["wire_transfer", "Send domestic or international wire transfer"],
      ["loan_inquiry", "Ask about mortgage, auto, or personal loans"],
      ["card_replacement", "Replace a lost, stolen, or damaged card"]
    ])]
  ]
})

type RouteAnswers = Decision.Answers<typeof BankingRoute>

const SUGGESTIONS = 2

export const routeCustomer = (answers: RouteAnswers, criteria: Discern.ChoiceCriteria) =>
  Match.valueTags(Discern.discernChoiceAnswer(answers.route, criteria), {
    Certain: ({ value }) => ({ mode: "auto-route", route: value } as const),
    Uncertain: ({ answer: { evidence, value } }) => ({
      mode: "clarify-top-2",
      suggestedRoutes: evidence.kind === "finite-distribution"
        ? [...evidence.outcomes].sort((a, b) => evidence.probabilities[b] - evidence.probabilities[a]).slice(0, SUGGESTIONS)
        : [value]
    } as const),
    Unanswered: () => ({ mode: "ask-again" } as const)
  })

const routeMessages = Effect.fn("BankingAssistant.route")(function*(messages: ReadonlyArray<string>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(messages, (message) =>
    Engine.decide(BankingRoute, { message }).pipe(
      Effect.map(({ answers }) => ({
        message,
        ...routeCustomer(answers, criteria),
        confidence: Option.getOrNull(topProbability(answers.route))
      }))
    ), { concurrency: 2 })
})

const program = routeMessages([
  "I lost my debit card on the subway and need a new one shipped.",
  "Someone used my card after I dropped my wallet — help!",
  "[refused] Hello."
])

const offline = localEngine(({ input }) => {
  const msg = (input as { readonly message: string }).message.toLowerCase()
  if (msg.includes("[refused]")) return FakeEngine.refused("content policy")
  return msg.includes("shipped")
    ? FakeEngine.distribution({ card_dispute: 0.02, wire_transfer: 0.01, loan_inquiry: 0.01, card_replacement: 0.96 })
    : FakeEngine.distribution({ card_dispute: 0.51, wire_transfer: 0.01, loan_inquiry: 0.01, card_replacement: 0.47 })
})

runCookbook(program, offline)
