/**
 * OCR confidence and bounding boxes: locate an OCR value on an invoice photo,
 * score against both the full page and cropped box, and flag low scores for review.
 * Original: https://docs.typesafe.ai/cookbooks/ocr_confidence_bounding_boxes
 * Run: `just cookbook image-processing/ocr-confidence-bounding-boxes`
 */
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { Provider } from "@decisions/api/providers"
import { ScriptedHttp } from "@decisions/api/testing"
import { answeredValue, runCookbook, sampleImage } from "../../_shared/runtime.ts"

const VerifyOcrPage = Decision.make("ocr-verify-page", {
  revision: "1",
  input: Schema.Struct({ field: Schema.String, ocrValue: Schema.String }),
  questions: [
    ["valueBox", Q.box("Bounding box around the printed value for this field")],
    ["pageMatch", Q.boolean("Does the printed text on the full invoice page exactly match ocrValue?")]
  ]
})

const VerifyOcrCrop = Decision.make("ocr-verify-crop", {
  revision: "1",
  input: Schema.Struct({ field: Schema.String, ocrValue: Schema.String }),
  questions: [
    ["cropMatch", Q.boolean("Does the cropped region exactly read as ocrValue with no digit ambiguity?")]
  ]
})

const program = Effect.gen(function*() {
  const claim = { field: "invoice_total", ocrValue: "$1,482.50" }
  const page = yield* Engine.decide(VerifyOcrPage, claim, { images: [sampleImage] })
  const box = Option.getOrUndefined(answeredValue(page.answers.valueBox))
  const pageScore = Option.getOrElse(answeredValue(page.answers.pageMatch), () => 0)

  // In production, crop the original image to `box` before calling VerifyOcrCrop
  const crop = yield* Engine.decide(VerifyOcrCrop, claim, { images: [sampleImage] })
  const cropScore = Option.getOrElse(answeredValue(crop.answers.cropMatch), () => 0)

  return {
    ...claim,
    box,
    pageScore,
    cropScore,
    status: pageScore >= 0.85 && cropScore >= 0.85 ? "verified" : "flag-for-review"
  }
})

const offline = Engine.layerFor(Provider.typesafe({ model: "jev-1.14.0", apiKey: Redacted.make("offline"), retry: { times: 0 } })).pipe(
  Layer.provide(ScriptedHttp.layer([
    {
      status: 200,
      body: {
        model: "jev-1.14.0",
        answers: {
          valueBox: { type: "box", box: [0.68, 0.78, 0.91, 0.84] },
          pageMatch: { type: "noul", noul: 0.93 }
        }
      }
    },
    {
      status: 200,
      body: { model: "jev-1.14.0", answers: { cropMatch: { type: "noul", noul: 0.42 } } }
    }
  ]))
)

runCookbook(program, offline, { model: "jev-1.14.0" })
