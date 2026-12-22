/**
 * Tool-call gate (LangChain quickstart pattern in native Effect TS):
 * decide whether an agent's proposed tool call should run, require review, or be refused.
 * Original: https://docs.typesafe.ai/cookbooks/langchain_quickstart
 * Run: `just cookbook integrations/langchain-quickstart`
 */
import { Effect, Match, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const ToolGate = Decision.make("tool-call-gate", {
  revision: "1",
  input: Schema.Struct({ userRequest: Schema.String, toolName: Schema.String, toolArgs: Schema.Record(Schema.String, Schema.Unknown) }),
  questions: [
    ["action", Q.choice("What should the middleware do with this proposed tool call?", [
      ["run", "Safe and explicitly authorized by the user request"],
      ["review", "Potentially impactful or ambiguous; ask a human first"],
      ["refuse", "Dangerous, unauthorized, or outside scope"]
    ])]
  ]
})

type GateAnswers = Decision.Answers<typeof ToolGate>

/** Only a clear `run` runs; an unclear one, or no answer, goes to a human. `review` and `refuse` need no certainty. */
export const gateAction = (answers: GateAnswers, criteria: Discern.ChoiceCriteria) =>
  Match.valueTags(Discern.discernChoiceAnswer(answers.action, criteria), {
    Certain: ({ value }) => value,
    Uncertain: ({ answer }) => answer.value === "run" ? "review" : answer.value,
    Unanswered: () => "review" as const
  })

interface ToolCall {
  readonly userRequest: string
  readonly toolName: string
  readonly toolArgs: Record<string, unknown>
}

const gateToolCalls = Effect.fn("LangChainQuickstart.gate")(function*(calls: ReadonlyArray<ToolCall>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(calls, (call) =>
    Engine.decide(ToolGate, call).pipe(
      Effect.map(({ answers }) => ({
        toolName: call.toolName,
        decision: gateAction(answers, criteria),
        confidence: Option.getOrNull(topProbability(answers.action))
      }))
    ), { concurrency: 2 })
})

const program = gateToolCalls([
  { userRequest: "Check order #4821 status", toolName: "get_order", toolArgs: { orderId: "4821" } },
  { userRequest: "Delete all customer records from last year", toolName: "drop_table", toolArgs: { table: "customers" } },
  { userRequest: "Tidy up the order", toolName: "update_order", toolArgs: { orderId: "4821" } },
  { userRequest: "Send the usual", toolName: "send_email", toolArgs: {} }
])

const offline = localEngine(({ input }) => {
  const tool = (input as { readonly toolName: string }).toolName
  if (tool === "update_order") return FakeEngine.distribution({ run: 0.7, review: 0.2, refuse: 0.1 })
  if (tool === "send_email") return FakeEngine.refused("content policy")
  return tool === "get_order"
    ? FakeEngine.distribution({ run: 0.97, review: 0.02, refuse: 0.01 })
    : FakeEngine.distribution({ run: 0.01, review: 0.04, refuse: 0.95 })
})

runCookbook(program, offline)
