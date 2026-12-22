/**
 * Pre-parsed value extraction: regex finds candidate spans, Jev Choice selects the right one.
 * Original: https://docs.typesafe.ai/cookbooks/pre_parsed_value_extraction_cookbook
 * Run: `just cookbook extraction/pre-parsed-value-extraction`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, runCookbook, topProbability } from "../../_shared/runtime.ts"

const extractBillingEmail = Effect.fn("PreParsedValue.extractBillingEmail")(function*(document: string) {
  const candidates = [...document.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map((m) => m[0])
  const [first, ...rest] = candidates
  if (first === undefined) return { billingEmail: null as string | null, confidence: 1 }

  const options: readonly [string, string, ...string[]] = [first, "none", ...rest]
  const PickEmail = Decision.make("pick-billing-email", {
    revision: "1",
    input: Schema.Struct({ document: Schema.String }),
    questions: [["email", Q.choice("Which candidate email is the billing contact?", options)]]
  })

  const r = yield* Engine.decide(PickEmail, { document })
  const chosen = Option.getOrElse(answeredValue(r.answers.email), () => "none")
  const confidence = Option.getOrElse(topProbability(r.answers.email), () => 0)
  return { billingEmail: chosen === "none" ? null : chosen.toLowerCase(), confidence }
})

const program = extractBillingEmail(
  "For technical issues email support@acme.io. Send all invoices to Billing@Acme.io or cc legal@acme.io."
)

const offline = FakeEngine.layer({
  email: FakeEngine.distribution({ "support@acme.io": 0.02, "Billing@Acme.io": 0.96, "legal@acme.io": 0.01, none: 0.01 })
})

runCookbook(program, offline)
