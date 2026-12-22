/**
 * Structured multi-field decision agent (Pydantic AI quickstart pattern via Effect AI Bridge).
 * Original: https://docs.typesafe.ai/cookbooks/pydantic_ai_quickstart
 * Run: `just cookbook integrations/pydantic-ai-quickstart`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"

const TicketOutput = Decision.make("structured-ticket-agent", {
  revision: "1",
  input: Schema.Struct({ message: Schema.String }),
  questions: [
    ["urgent", Q.boolean("Does this ticket require immediate on-call response?")],
    ["department", Q.choice("Which team owns this ticket?", ["billing", "engineering", "account"])],
    ["sentiment", Q.score("Customer sentiment", ["Angry", "Neutral", "Happy"])]
  ]
})

const program = Effect.gen(function*() {
  const r = yield* Engine.decide(TicketOutput, { message: "Production API returns 503 for every EU user right now!" })
  return {
    urgent: Option.getOrElse(answeredValue(r.answers.urgent), () => 0),
    department: Option.getOrUndefined(answeredValue(r.answers.department)),
    departmentConfidence: Option.getOrElse(topProbability(r.answers.department), () => 0),
    sentiment: Option.getOrElse(answeredValue(r.answers.sentiment), () => 1)
  }
})

const offline = localEngine(({ questionId }) => {
  if (questionId === "urgent") return 0.99
  if (questionId === "department") return FakeEngine.distribution({ billing: 0.01, engineering: 0.98, account: 0.01 })
  return "Angry"
})

runCookbook(program, offline)
