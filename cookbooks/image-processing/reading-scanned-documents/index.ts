/**
 * Reading a scanned vaccination record: Noul + Box to locate each vaccine on the scan,
 * Choice to read dose year (with "unreadable"), and a text-only request to check trip coverage.
 * Original: https://docs.typesafe.ai/cookbooks/reading_scanned_documents
 * Run: `just cookbook image-processing/reading-scanned-documents`
 */
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { Provider } from "@decisions/api/providers"
import { ScriptedHttp } from "@decisions/api/testing"
import { answeredValue, runCookbook, sampleImage } from "../../_shared/runtime.ts"

const ScanVaccine = Decision.make("scan-vaccine-record", {
  revision: "1",
  input: Schema.String,
  questions: [
    ["hasYellowFever", Q.boolean("Does this vaccination card list a Yellow Fever dose?")],
    ["yellowFeverBox", Q.box("Bounding box around the Yellow Fever entry row")],
    ["doseYear", Q.choice("What year was the Yellow Fever dose administered?", ["2020", "2022", "2024", "2026", "unreadable"])]
  ]
})

const CoverageCheck = Decision.make("trip-coverage-check", {
  revision: "1",
  input: Schema.Struct({ vaccine: Schema.String, doseYear: Schema.String, tripYear: Schema.Number }),
  questions: [
    ["coversTrip", Q.boolean("Does a single dose administered in doseYear remain valid for travel in tripYear?")]
  ]
})

const program = Effect.gen(function*() {
  const scan = yield* Engine.decide(ScanVaccine, "Scanned WHO Yellow Card", { images: [sampleImage] })
  const present = Option.getOrElse(answeredValue(scan.answers.hasYellowFever), () => 0) >= 0.8
  const box = Option.getOrUndefined(answeredValue(scan.answers.yellowFeverBox))
  const doseYear = Option.getOrElse(answeredValue(scan.answers.doseYear), () => "unreadable")

  if (!present || doseYear === "unreadable") {
    return { present, box, doseYear, coversTrip: false, action: "manual-review" }
  }
  const coverage = yield* Engine.decide(CoverageCheck, { vaccine: "Yellow Fever", doseYear, tripYear: 2026 })
  const coversProb = Option.getOrElse(answeredValue(coverage.answers.coversTrip), () => 0)
  return { present, box, doseYear, coversTrip: coversProb >= 0.85, coversProb, action: coversProb >= 0.85 ? "cleared" : "booster-needed" }
})

const offline = Engine.layerFor(Provider.typesafe({ model: "jev-1.14.0", apiKey: Redacted.make("offline"), retry: { times: 0 } })).pipe(
  Layer.provide(ScriptedHttp.layer([
    {
      status: 200,
      body: {
        model: "jev-1.14.0",
        answers: {
          hasYellowFever: { type: "noul", noul: 0.98 },
          yellowFeverBox: { type: "box", box: [0.12, 0.24, 0.88, 0.36] },
          doseYear: { type: "choice", choice: "2022", probabilities: { "2020": 0.01, "2022": 0.96, "2024": 0.01, "2026": 0.01, unreadable: 0.01 } }
        }
      }
    },
    {
      status: 200,
      body: { model: "jev-1.14.0", answers: { coversTrip: { type: "noul", noul: 0.99 } } }
    }
  ]))
)

runCookbook(program, offline, { model: "jev-1.14.0" })
