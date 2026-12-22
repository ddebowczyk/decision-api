/**
 * Structured data extraction cascade: cheap extraction checked per field by Jev,
 * escalating to a reasoning model only when a field check fails.
 * Original: https://docs.typesafe.ai/cookbooks/sde_cascade
 * Run: `just cookbook extraction/sde-cascade`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const FieldVerify = Decision.make("sde-field-verify", {
  revision: "1",
  input: Schema.Struct({
    document: Schema.String,
    extracted: Schema.Struct({ vendor: Schema.String, totalUsd: Schema.Number, dueDate: Schema.String })
  }),
  questions: [
    ["vendorOk", Q.boolean("Does extracted.vendor exactly match the vendor named in the document?")],
    ["totalOk", Q.boolean("Does extracted.totalUsd exactly match the final total due in the document?")],
    ["dueDateOk", Q.boolean("Does extracted.dueDate match the payment due date in the document?")]
  ]
})

const runCascade = Effect.fn("SdeCascade.extract")(function*(
  document: string,
  cheapExtract: { readonly vendor: string; readonly totalUsd: number; readonly dueDate: string }
) {
  const r = yield* Engine.decide(FieldVerify, { document, extracted: cheapExtract })
  const checks = {
    vendorOk: Option.getOrElse(answeredValue(r.answers.vendorOk), () => 0),
    totalOk: Option.getOrElse(answeredValue(r.answers.totalOk), () => 0),
    dueDateOk: Option.getOrElse(answeredValue(r.answers.dueDateOk), () => 0)
  }
  const flagged = Object.entries(checks).filter(([, p]) => p < 0.85).map(([k]) => k)
  return {
    decision: flagged.length === 0 ? "accept-cheap" : "escalate-reasoning-model",
    flagged,
    checks
  }
})

const program = Effect.all([
  runCascade(
    "Invoice from Acme Cloud Inc. Total due: $1,250.00. Due date: 2026-11-30.",
    { vendor: "Acme Cloud Inc.", totalUsd: 1250, dueDate: "2026-11-30" }
  ),
  runCascade(
    "Invoice from Northwind Labs. Subtotal $400, Tax $40, Total due: $440.00. Due: 2026-12-15.",
    { vendor: "Northwind Labs", totalUsd: 400, dueDate: "2026-12-15" }
  )
], { concurrency: 2 })

const offline = localEngine(({ questionId, input }) => {
  const { extracted } = input as { readonly extracted: { readonly totalUsd: number } }
  if (questionId === "totalOk" && extracted.totalUsd === 400) return 0.08
  return 0.97
})

runCookbook(program, offline)
