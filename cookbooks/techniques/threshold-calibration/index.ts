/**
 * Choose a probability band from labelled examples: ask once per example, then
 * compare every candidate band on the same answers.
 * Inspired by the threshold sweeps of https://github.com/doeixd/discern
 * Run: `just cookbook techniques/threshold-calibration`
 */
import { Array, Effect, Number, Option, Record, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { runCookbook } from "../../_shared/runtime.ts"
import { sampleEngine } from "../../_shared/samples.ts"
import { reportBand, selectBand } from "./bandReport.ts"
import calibration from "./calibration.json" with { type: "json" }
import examples from "./examples.json" with { type: "json" }

const PageOnCall = Decision.make("page-on-call", {
  revision: "1",
  input: Schema.String,
  questions: [["urgent", Q.boolean("Does this support ticket need the on-call engineer right now?")]]
})

interface Example {
  readonly input: string
  readonly expected: boolean
}

const calibrate = Effect.fn("ThresholdCalibration.calibrate")(function*(labelled: ReadonlyArray<Example>) {
  const bands = yield* Effect.all(Record.map(calibration.candidates, (raw) => Effect.fromResult(Discern.decodeProbabilityBand(raw))))
  const observations = yield* Effect.forEach(labelled, ({ expected, input }) =>
    Effect.map(Engine.decide(PageOnCall, input), ({ answers }) => ({ answer: answers.urgent, expected })), { concurrency: 4 })
  const candidates = Array.map(Record.toEntries(bands), ([candidate, band]) => ({ candidate, report: reportBand(observations, band) }))
  const selected = selectBand(candidates, calibration.targetAccuracy)
  return Array.map(candidates, ({ candidate, report }) => ({
    candidate,
    decided: report.decided,
    coverage: Number.round(report.coverage, calibration.printedDecimals),
    accuracy: Option.getOrNull(Option.map(report.accuracy, (accuracy) => Number.round(accuracy, calibration.printedDecimals))),
    falseAlarms: report.falseAlarms,
    missed: report.missed,
    selected: Option.exists(selected, (best) => best.candidate === candidate)
  }))
})

runCookbook(calibrate(examples), sampleEngine(examples))
