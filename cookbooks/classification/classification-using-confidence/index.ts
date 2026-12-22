/**
 * Back off from fine-grained industry group to parent division when confidence is low.
 * Original: https://docs.typesafe.ai/cookbooks/classification_using_confidence
 * Run: `just cookbook classification/classification-using-confidence`
 */
import { Effect, Match, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const PARENT_DIVISION: Readonly<Record<string, string>> = {
  semiconductors: "Technology",
  cloud_software: "Technology",
  biotech: "Healthcare",
  medical_devices: "Healthcare",
  retail_banking: "Financials"
}

const IndustryDecision = Decision.make("sec-industry", {
  revision: "1",
  input: Schema.Struct({ filingExcerpt: Schema.String }),
  questions: [
    ["industry", Q.choice("Which industry group best describes this SEC filing?", [
      ["semiconductors", "Chip design, wafer fabrication, lithography"],
      ["cloud_software", "SaaS, cloud infrastructure, developer platforms"],
      ["biotech", "Biologics, gene therapy, clinical drug trials"],
      ["medical_devices", "Surgical instruments, diagnostics hardware"],
      ["retail_banking", "Consumer deposits, mortgages, branch banking"]
    ])]
  ]
})

type IndustryAnswers = Decision.Answers<typeof IndustryDecision>

export const reportIndustry = (answers: IndustryAnswers, criteria: Discern.ChoiceCriteria) =>
  Match.valueTags(Discern.discernChoiceAnswer(answers.industry, criteria), {
    Certain: ({ value }) => ({ _tag: "Fine", value } as const),
    Uncertain: ({ answer, reason }) => ({ _tag: "Parent", label: answer.value, reason: reason._tag } as const),
    Unanswered: ({ answer }) => ({ _tag: "Unclassified", status: answer.status } as const)
  })

const describeReport = (report: ReturnType<typeof reportIndustry>) =>
  Match.valueTags(report, {
    Fine: ({ value }) => ({ fine: value, reported: value, backedOff: false }),
    Parent: ({ label }) => ({ fine: label, reported: `${PARENT_DIVISION[label] ?? "Unknown"} (parent division)`, backedOff: true }),
    Unclassified: ({ status }) => ({ fine: null, reported: `Unclassified (${status})`, backedOff: false })
  })

const classifyFilings = Effect.fn("ConfidenceClassification.classify")(function*(filingExcerpts: ReadonlyArray<string>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(filingExcerpts, (filingExcerpt) =>
    Engine.decide(IndustryDecision, { filingExcerpt }).pipe(
      Effect.map(({ answers }) => ({
        filingExcerpt,
        ...describeReport(reportIndustry(answers, criteria)),
        confidence: Option.getOrNull(topProbability(answers.industry))
      }))
    ), { concurrency: 2 })
})

const program = classifyFilings([
  "We design and manufacture EUV lithography systems and 3nm silicon wafers.",
  "We build AI software tools used inside hospital diagnostic imaging machines.",
  "[refused] We make things."
])

const offline = localEngine(({ input }) => {
  const text = (input as { readonly filingExcerpt: string }).filingExcerpt.toLowerCase()
  if (text.includes("[refused]")) return FakeEngine.refused("content policy")
  return text.includes("wafers")
    ? FakeEngine.distribution({ semiconductors: 0.96, cloud_software: 0.02, biotech: 0.01, medical_devices: 0.005, retail_banking: 0.005 })
    : FakeEngine.distribution({ semiconductors: 0.04, cloud_software: 0.44, biotech: 0.06, medical_devices: 0.45, retail_banking: 0.01 })
})

runCookbook(program, offline)
