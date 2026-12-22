/**
 * Parallel beam search over Jev Choice probabilities across a product taxonomy.
 * Original: https://docs.typesafe.ai/cookbooks/hierarchical_classification
 * Run: `just cookbook classification/hierarchical-classification`
 */
import { Effect, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { localEngine, runCookbook } from "../../_shared/runtime.ts"

const TAXONOMY: Readonly<Record<string, ReadonlyArray<string>>> = {
  root: ["electronics", "home_kitchen", "apparel"],
  electronics: ["audio", "computing", "cameras"],
  home_kitchen: ["coffee", "cookware", "lighting"],
  apparel: ["footwear", "outerwear"],
  audio: ["headphones", "speakers", "microphones"],
  computing: ["laptops", "keyboards", "monitors"]
}

const classifyLevel = Effect.fn("Hierarchical.classifyLevel")(function*(doc: string, node: string, options: ReadonlyArray<string>) {
  const def = Decision.make(`level-${node}`, {
    revision: "1",
    input: Schema.Struct({ document: Schema.String }),
    questions: [["category", Q.choice(`Choose the best sub-category under ${node}`, options as readonly [string, ...string[]])]]
  })
  const r = yield* Engine.decide(def, { document: doc })
  if (r.answers.category.status !== "answered" || r.answers.category.evidence.kind !== "finite-distribution") {
    return [] as ReadonlyArray<{ readonly node: string; readonly prob: number }>
  }
  const probs = r.answers.category.evidence.probabilities
  return options.map((opt) => ({ node: opt, prob: probs[opt] ?? 0 }))
})

const beamSearch = Effect.fn("Hierarchical.beamSearch")(function*(doc: string, beamWidth: number) {
  let beam: ReadonlyArray<{ readonly path: ReadonlyArray<string>; readonly score: number }> = [{ path: ["root"], score: 1 }]

  while (beam.some((b) => (TAXONOMY[b.path[b.path.length - 1]!]?.length ?? 0) > 0)) {
    const expanded = yield* Effect.forEach(
      beam,
      (candidate) => {
        const leaf = candidate.path[candidate.path.length - 1]!
        const children = TAXONOMY[leaf]
        if (children === undefined || children.length === 0) return Effect.succeed([candidate])
        return classifyLevel(doc, leaf, children).pipe(
          Effect.map((scored) => scored.map(({ node, prob }) => ({ path: [...candidate.path, node], score: candidate.score * prob })))
        )
      },
      { concurrency: beamWidth }
    )
    beam = expanded
      .flat()
      .sort((a, b) => b.score - a.score)
      .slice(0, beamWidth)
  }

  return beam
})

const program = beamSearch("Active noise-cancelling over-ear Bluetooth headphones with 40-hour battery.", 2)

const offline = localEngine(({ definition }) => {
  if (definition.name === "level-root") return FakeEngine.distribution({ electronics: 0.94, home_kitchen: 0.04, apparel: 0.02 })
  if (definition.name === "level-electronics") return FakeEngine.distribution({ audio: 0.91, computing: 0.07, cameras: 0.02 })
  if (definition.name === "level-audio") return FakeEngine.distribution({ headphones: 0.96, speakers: 0.03, microphones: 0.01 })
  if (definition.name === "level-computing") return FakeEngine.distribution({ laptops: 0.3, keyboards: 0.3, monitors: 0.4 })
  return FakeEngine.distribution({ coffee: 0.34, cookware: 0.33, lighting: 0.33 })
})

runCookbook(program, offline)
