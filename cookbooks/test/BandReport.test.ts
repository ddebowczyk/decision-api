/** Threshold calibration counts only decided answers and never selects a band that misses the target. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { type BandReport, reportBand, selectBand } from "../techniques/threshold-calibration/bandReport.ts"
import cases from "./band-report-cases.json" with { type: "json" }

const Ask = Decision.make("ask", { revision: "1", input: Schema.Finite, questions: [["yes", Q.boolean("Yes?")]] })

const observe = ({ expected, probability }: { readonly expected: boolean; readonly probability: number | null }) =>
  Engine.decide(Ask, probability ?? 0).pipe(
    Effect.map(({ answers }) => ({ answer: answers.yes, expected })),
    Effect.provide(FakeEngine.layer({ yes: probability ?? FakeEngine.refused() }))
  )

for (const { band, expected, name, observations } of cases.reports) {
  test(name, async () => {
    const criteria = await Effect.runPromise(Effect.fromResult(Discern.decodeProbabilityBand(band)))
    const observed = await Effect.runPromise(Effect.forEach(observations, observe))
    assert.deepEqual(reportBand(observed, criteria), { ...expected, accuracy: Option.fromNullOr(expected.accuracy) })
  })
}

for (const { expected, name, reports, targetAccuracy } of cases.selections) {
  test(name, () => {
    const candidates = reports.map(({ accuracy, candidate, coverage }) => {
      const report: BandReport = { decided: 0, falseAlarms: 0, missed: 0, coverage, accuracy: Option.fromNullOr(accuracy) }
      return { candidate, report }
    })
    assert.deepEqual(Option.map(selectBand(candidates, targetAccuracy), ({ candidate }) => candidate), Option.fromNullOr(expected))
  })
}
