/**
 * Date extraction from closed-set parts (absolute or relative) resolved in pure code.
 * Original: https://docs.typesafe.ai/cookbooks/date_extraction_cookbook
 * Run: `just cookbook extraction/date-extraction`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const MONTHS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "none"] as const
const DAYS = ["01", "05", "10", "15", "20", "25", "28", "30", "none"] as const

const DateParts = Decision.make("date-parts", {
  revision: "1",
  input: Schema.Struct({ text: Schema.String, referenceDate: Schema.String }),
  questions: [
    ["kind", Q.choice("Is the date absolute, relative to referenceDate, or absent?", ["absolute", "relative_days", "absent"])],
    ["month", Q.choice("If absolute, which month (01-12)?", MONTHS)],
    ["day", Q.choice("If absolute, which day?", DAYS)],
    ["offsetDays", Q.choice("If relative, how many days from referenceDate?", ["0", "1", "3", "7", "14", "none"])]
  ]
})

const extractDate = Effect.fn("DateExtraction.extract")(function*(text: string, referenceDate: string, criteria: Discern.ChoiceCriteria) {
  const r = yield* Engine.decide(DateParts, { text, referenceDate })
  const confidence = Option.getOrNull(topProbability(r.answers.kind))
  const kind = Discern.certainValue(Discern.discernChoiceAnswer(r.answers.kind, criteria))
  if (Option.isNone(kind) || kind.value === "absent") return { text, resolved: null, confidence }
  if (kind.value === "relative_days") {
    const offset = Number(Option.getOrElse(answeredValue(r.answers.offsetDays), () => "0"))
    const base = new Date(`${referenceDate}T00:00:00Z`)
    base.setUTCDate(base.getUTCDate() + (Number.isFinite(offset) ? offset : 0))
    return { text, resolved: base.toISOString().slice(0, 10), confidence }
  }
  const month = Option.getOrElse(answeredValue(r.answers.month), () => "none")
  const day = Option.getOrElse(answeredValue(r.answers.day), () => "none")
  const year = referenceDate.slice(0, 4)
  return { text, resolved: month !== "none" && day !== "none" ? `${year}-${month}-${day}` : null, confidence }
})

const extractDates = Effect.fn("DateExtraction.extractAll")(function*(texts: ReadonlyArray<string>, referenceDate: string) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(texts, (text) => extractDate(text, referenceDate, criteria), { concurrency: 2 })
})

const program = extractDates([
  "Let's ship the release on October 15.",
  "Follow up with the customer in 7 days.",
  "[unclear] October or so."
], "2026-10-01")

const offline = localEngine(({ questionId, input }) => {
  const text = (input as { readonly text: string }).text.toLowerCase()
  const isAbs = text.includes("october")
  if (questionId === "kind" && text.includes("[unclear]")) return FakeEngine.distribution({ absolute: 0.6, relative_days: 0.1, absent: 0.3 })
  if (questionId === "kind") return isAbs ? FakeEngine.distribution({ absolute: 0.97, relative_days: 0.02, absent: 0.01 }) : FakeEngine.distribution({ absolute: 0.02, relative_days: 0.96, absent: 0.02 })
  if (questionId === "month") return isAbs ? "10" : "none"
  if (questionId === "day") return isAbs ? "15" : "none"
  return isAbs ? "none" : "7"
})

runCookbook(program, offline)
