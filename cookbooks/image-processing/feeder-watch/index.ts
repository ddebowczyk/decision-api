/**
 * Feeder-cam visit log: five questions per frame (including Q.box) turned into a species visit log.
 * Original: https://docs.typesafe.ai/cookbooks/feeder_watch
 * Run: `just cookbook image-processing/feeder-watch`
 */
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { Provider } from "@decisions/api/providers"
import { ScriptedHttp } from "@decisions/api/testing"
import { answeredValue, runCookbook, sampleImage } from "../../_shared/runtime.ts"

const FeederFrame = Decision.make("feeder-frame", {
  revision: "1",
  input: Schema.Struct({ timestampSec: Schema.Number }),
  questions: [
    ["birdPresent", Q.boolean("Is a bird visible on or next to the feeder?")],
    ["birdBox", Q.box("Bounding box around the primary bird")],
    ["species", Q.choice("Which species is visible?", ["cardinal", "blue_jay", "chickadee", "squirrel", "none"])],
    ["feeding", Q.boolean("Is the bird actively eating seeds?")],
    ["clarity", Q.score("How clear is the bird in this frame?", ["Blurry", "Usable", "Crisp"])]
  ]
})

const program = Effect.gen(function*() {
  const timestamps = [0, 5, 10]
  const frames = yield* Effect.forEach(
    timestamps,
    (timestampSec) =>
      Engine.decide(FeederFrame, { timestampSec }, { images: [sampleImage] }).pipe(
        Effect.map((r) => ({
          timestampSec,
          present: Option.getOrElse(answeredValue(r.answers.birdPresent), () => 0) >= 0.8,
          species: Option.getOrElse(answeredValue(r.answers.species), () => "none"),
          box: Option.getOrUndefined(answeredValue(r.answers.birdBox)),
          feeding: Option.getOrElse(answeredValue(r.answers.feeding), () => 0) >= 0.5,
          clarity: Option.getOrElse(answeredValue(r.answers.clarity), () => 0)
        }))
      ),
    { concurrency: 1 }
  )
  const visits = frames.filter((f) => f.present && f.species !== "none")
  return { totalFrames: frames.length, visits }
})

const offline = Engine.layerFor(Provider.typesafe({ model: "jev-1.14.0", apiKey: Redacted.make("offline"), retry: { times: 0 } })).pipe(
  Layer.provide(ScriptedHttp.layer([
    {
      status: 200,
      body: {
        model: "jev-1.14.0",
        answers: {
          birdPresent: { type: "noul", noul: 0.97 },
          birdBox: { type: "box", box: [0.3, 0.25, 0.55, 0.62] },
          species: { type: "choice", choice: "cardinal", probabilities: { cardinal: 0.94, blue_jay: 0.02, chickadee: 0.02, squirrel: 0.01, none: 0.01 } },
          feeding: { type: "noul", noul: 0.91 },
          clarity: { type: "score", score: 1.8, probabilities: { "0": 0.05, "1": 0.1, "2": 0.85 } }
        }
      }
    },
    {
      status: 200,
      body: {
        model: "jev-1.14.0",
        answers: {
          birdPresent: { type: "noul", noul: 0.04 },
          birdBox: { type: "box", box: [0, 0, 0, 0] },
          species: { type: "choice", choice: "none", probabilities: { cardinal: 0.01, blue_jay: 0.01, chickadee: 0.01, squirrel: 0.01, none: 0.96 } },
          feeding: { type: "noul", noul: 0.01 },
          clarity: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 } }
        }
      }
    },
    {
      status: 200,
      body: {
        model: "jev-1.14.0",
        answers: {
          birdPresent: { type: "noul", noul: 0.95 },
          birdBox: { type: "box", box: [0.4, 0.2, 0.65, 0.58] },
          species: { type: "choice", choice: "blue_jay", probabilities: { cardinal: 0.02, blue_jay: 0.93, chickadee: 0.02, squirrel: 0.02, none: 0.01 } },
          feeding: { type: "noul", noul: 0.88 },
          clarity: { type: "score", score: 1.7, probabilities: { "0": 0.05, "1": 0.2, "2": 0.75 } }
        }
      }
    }
  ]))
)

runCookbook(program, offline, { model: "jev-1.14.0" })
