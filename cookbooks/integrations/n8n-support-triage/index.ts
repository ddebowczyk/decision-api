/**
 * Five-team support inbox triage with confidence holdback and threshold calibration.
 * Original: https://docs.typesafe.ai/cookbooks/n8n_support_triage
 * Run: `just cookbook integrations/n8n-support-triage`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const SupportInbox = Decision.make("support-inbox-5-teams", {
  revision: "1",
  input: Schema.Struct({ subject: Schema.String, body: Schema.String }),
  questions: [
    ["team", Q.choice("Route this support ticket to one of the five teams.", [
      ["billing", "Invoices, refunds, payment methods"],
      ["technical", "API bugs, outages, SDK errors"],
      ["security", "Vulnerability reports, SSO, compliance"],
      ["account", "Seat changes, email updates, login lockouts"],
      ["sales", "Upgrades, enterprise pricing, demos"]
    ])]
  ]
})

type InboxAnswers = Decision.Answers<typeof SupportInbox>

/** A clear team gets the ticket; anything else waits for a human. */
export const assignTeam = (answers: InboxAnswers, criteria: Discern.ChoiceCriteria) =>
  Option.getOrElse(Discern.certainValue(Discern.discernChoiceAnswer(answers.team, criteria)), () => "human-triage" as const)

interface Ticket {
  readonly id: string
  readonly subject: string
  readonly body: string
}

const triageTickets = Effect.fn("SupportTriage.route")(function*(tickets: ReadonlyArray<Ticket>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(tickets, ({ body, id, subject }) =>
    Engine.decide(SupportInbox, { subject, body }).pipe(
      Effect.map(({ answers }) => ({
        id,
        assignedTo: assignTeam(answers, criteria),
        topTeam: Option.getOrNull(answeredValue(answers.team)),
        confidence: Option.getOrNull(topProbability(answers.team))
      }))
    ), { concurrency: 2 })
})

const program = triageTickets([
  { id: "T-1", subject: "SOC2 report request", body: "Please share your latest SOC2 Type II report and SSO setup docs." },
  { id: "T-2", subject: "Need help with account", body: "Not sure if this is billing or login, something looks off." },
  { id: "T-3", subject: "[refused] Hello", body: "Hello." }
])

const offline = localEngine(({ input }) => {
  const subject = (input as { readonly subject: string }).subject.toLowerCase()
  if (subject.includes("[refused]")) return FakeEngine.refused("content policy")
  return subject.includes("soc2")
    ? FakeEngine.distribution({ billing: 0.01, technical: 0.02, security: 0.95, account: 0.01, sales: 0.01 })
    : FakeEngine.distribution({ billing: 0.44, technical: 0.08, security: 0.02, account: 0.43, sales: 0.03 })
})

runCookbook(program, offline)
