/**
 * Infinite cardinality choice: three-stage funnel (short Noul -> long Noul -> top-K Choice).
 * Original: https://docs.typesafe.ai/cookbooks/infinite_cardinality_choice
 * Run: `just cookbook search-and-matching/infinite-cardinality-choice`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"

const CATALOG = [
  { id: "arrival", shortPlot: "Linguist communicates with heptapod aliens.", longPlot: "Dr. Louise Banks decodes nonlinear alien language that lets her experience time out of order." },
  { id: "interstellar", shortPlot: "Astronauts travel through a wormhole to find a habitable planet.", longPlot: "Cooper leaves Earth through a wormhole near Saturn and communicates via gravity inside a tesseract." },
  { id: "contact", shortPlot: "SETI astronomer receives a radio signal from Vega.", longPlot: "Ellie Arroway decodes blueprints for a transport machine hidden inside an alien radio transmission." },
  { id: "ex-machina", shortPlot: "Programmer evaluates a humanoid AI in a remote house.", longPlot: "Caleb administers a Turing test to Ava inside Nathan's isolated mountain research compound." }
] as const

const ShortMatch = Decision.make("film-short-match", {
  revision: "1",
  input: Schema.Struct({ description: Schema.String, shortPlot: Schema.String }),
  questions: [["match", Q.boolean("Could this film be the one the user is half-remembering?")]]
})

const LongMatch = Decision.make("film-long-match", {
  revision: "1",
  input: Schema.Struct({ description: Schema.String, longPlot: Schema.String }),
  questions: [["match", Q.boolean("Does this detailed plot match the user's description?")]]
})

const findFilm = Effect.fn("InfiniteCardinality.findFilm")(function*(description: string) {
  // Stage 1: cheap short-plot Noul funnel
  const stage1 = yield* Effect.forEach(
    CATALOG,
    (f) => Engine.decide(ShortMatch, { description, shortPlot: f.shortPlot }).pipe(
      Effect.map((r) => ({ ...f, s1: Option.getOrElse(answeredValue(r.answers.match), () => 0) }))
    ),
    { concurrency: 4 }
  )
  const topShort = [...stage1].sort((a, b) => b.s1 - a.s1).slice(0, 3)

  // Stage 2: detailed long-plot Noul funnel
  const stage2 = yield* Effect.forEach(
    topShort,
    (f) => Engine.decide(LongMatch, { description, longPlot: f.longPlot }).pipe(
      Effect.map((r) => ({ ...f, s2: Option.getOrElse(answeredValue(r.answers.match), () => 0) }))
    ),
    { concurrency: 3 }
  )
  const finalists = [...stage2].sort((a, b) => b.s2 - a.s2).slice(0, 2)

  // Stage 3: head-to-head Choice over finalists
  const FinalPick = Decision.make("film-final-choice", {
    revision: "1",
    input: Schema.Struct({ description: Schema.String }),
    questions: [["film", Q.choice("Which finalist film is the user describing?", finalists.map((f) => [f.id, f.longPlot] as const) as unknown as readonly [readonly [string, string], ...readonly [string, string][]])]]
  })
  const final = yield* Engine.decide(FinalPick, { description })
  return {
    picked: Option.getOrUndefined(answeredValue(final.answers.film)),
    confidence: Option.getOrElse(topProbability(final.answers.film), () => 0),
    finalists: finalists.map((f) => ({ id: f.id, s1: f.s1, s2: f.s2 }))
  }
})

const program = findFilm("A linguist learns an alien written language and starts seeing memories of the future.")

const offline = localEngine(({ definition, input }) => {
  if (definition.name === "film-short-match") {
    const plot = (input as { readonly shortPlot: string }).shortPlot.toLowerCase()
    return plot.includes("linguist") ? 0.94 : plot.includes("radio") ? 0.45 : plot.includes("wormhole") ? 0.3 : 0.05
  }
  if (definition.name === "film-long-match") {
    const plot = (input as { readonly longPlot: string }).longPlot.toLowerCase()
    return plot.includes("nonlinear") ? 0.98 : 0.22
  }
  return FakeEngine.distribution({ arrival: 0.97, contact: 0.03 })
})

runCookbook(program, offline)
