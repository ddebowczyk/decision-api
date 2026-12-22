/**
 * Workflow webhook router (n8n quickstart pattern in native Effect TS):
 * classify an inbound webhook message and route it to the owning team.
 * Original: https://docs.typesafe.ai/cookbooks/n8n_quickstart
 * Run: `just cookbook integrations/n8n-quickstart`
 */
import { Effect, Match, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const InboundRoute = Decision.make("webhook-team-router", {
  revision: "1",
  input: Schema.Struct({ channel: Schema.String, body: Schema.String }),
  questions: [
    ["team", Q.choice("Which team should receive this inbound message?", ["sales", "support", "billing"])],
    ["vip", Q.boolean("Does the sender mention an enterprise SLA or executive escalation?")]
  ]
})

const handleWebhook = Effect.fn("N8nQuickstart.handleWebhook")(function*(payload: { readonly channel: string; readonly body: string }) {
  const r = yield* Engine.decide(InboundRoute, payload)
  const team = Option.getOrElse(answeredValue(r.answers.team), () => "support")
  const vip = Option.getOrElse(answeredValue(r.answers.vip), () => 0) >= 0.75
  const queue = Match.value(team).pipe(
    Match.when("sales", () => "#inbound-sales"),
    Match.when("billing", () => "#finance-billing"),
    Match.orElse(() => "#customer-support")
  )
  return { channel: payload.channel, team, queue, priority: vip ? "high" : "normal" }
})

const program = handleWebhook({
  channel: "slack-webhook",
  body: "Our enterprise account needs a custom annual PO invoice before Friday."
})

const offline = localEngine(({ questionId }) =>
  questionId === "team"
    ? FakeEngine.distribution({ sales: 0.08, support: 0.02, billing: 0.9 })
    : 0.89
)

runCookbook(program, offline)
