/**
 * §9 scaling and soak benchmark: compares a small and 10x input size for each
 * hot path and fails if per-item latency grows super-linearly or post-GC
 * retained heap exceeds the data-driven thresholds in soak-thresholds.json.
 */
import { readFileSync } from "node:fs"
import { performance } from "node:perf_hooks"
import { Effect, Result, Schema } from "../../packages/api/node_modules/effect/dist/index.js"
import { Decision, Deployment, Planner, Q, SystemOne, Validate } from "../../packages/api/src/index.ts"

interface PairConfig {
  readonly name: string
  readonly small: number
  readonly large: number
  readonly iterations: number
  readonly warmup: number
}

interface Thresholds {
  readonly maxPerItemRatio: number
  readonly maxRetainedKb: number
  readonly pairs: ReadonlyArray<PairConfig>
}

interface Measurement {
  readonly usPerItem: number
  readonly retainedKb: number
}

const thresholds: Thresholds = JSON.parse(
  readFileSync(new URL("./soak-thresholds.json", import.meta.url), "utf8")
)

const gc = (): void => {
  const fn = (globalThis as { readonly gc?: () => void }).gc
  if (typeof fn === "function") {
    fn()
    fn()
  }
}

const runMeasured = (items: number, iterations: number, warmup: number, fn: () => void): Measurement => {
  for (let i = 0; i < warmup; i++) fn()
  gc()
  const heapBefore = process.memoryUsage().heapUsed
  const t0 = performance.now()
  for (let i = 0; i < iterations; i++) fn()
  const totalMs = performance.now() - t0
  gc()
  const heapAfter = process.memoryUsage().heapUsed
  return {
    usPerItem: (totalMs * 1000) / (iterations * items),
    retainedKb: (heapAfter - heapBefore) / 1024
  }
}

const buildWorkload = (name: string, size: number): (() => void) => {
  switch (name) {
    case "plan:gemini-questions": {
      const qs = Array.from({ length: size }, (_, i) => [`q_${i}`, Q.boolean(`Check policy rule #${i}.`)] as const)
      const def = Decision.make(`gemini-${size}`, { revision: "1", input: Schema.String, questions: qs })
      const prepared = Effect.runSync(Decision.prepare(def, "Compliance report payload."))
      return () => { Planner.plan(prepared, Deployment.gemini) }
    }
    case "plan:openai-questions": {
      const qs = Array.from({ length: size }, (_, i) => [`q_${i}`, Q.boolean(`Check condition #${i}.`)] as const)
      const def = Decision.make(`openai-${size}`, {
        revision: "1",
        input: Schema.Struct({ subject: Schema.String, body: Schema.String }),
        questions: qs
      })
      const prepared = Effect.runSync(Decision.prepare(def, { subject: "Billing", body: "Duplicate charge." }))
      return () => { Planner.plan(prepared, Deployment.openai) }
    }
    case "decode:systemone-choices": {
      const opts = Array.from({ length: size }, (_, i) => [`opt_${i}`, `Route ${i}`] as const)
      const def = Decision.make(`subq-${size}`, { revision: "1", input: Schema.String, questions: [["pick", Q.choice("Pick", opts)]] })
      const prepared = Effect.runSync(Decision.prepare(def, "Route webhook."))
      const spec = Result.getOrThrow(Planner.plan(prepared, Deployment.subq)).calls[0]!.spec
      const probs = Object.fromEntries(opts.map(([k], i) => [k, i === 0 ? 0.5002 : 0.4998 / (size - 1)]))
      const body = { model: "subq-snap-1.3", answers: { pick: { type: "choice", choice: "opt_0", probabilities: probs } } }
      return () => { SystemOne.codec.decode(spec, body) }
    }
    case "validate:choices": {
      const opts = Array.from({ length: size }, (_, i) => [`opt_${i}`, `Route ${i}`] as const)
      const q = Q.choice("Pick", opts)
      const candidate = {
        label: "opt_0",
        probabilities: opts.map(([k], i) => [k, i === 0 ? 0.5002 : 0.4998 / (size - 1)] as const)
      }
      return () => { Validate.answer(q, candidate, 1e-3) }
    }
    default:
      throw new Error(`Unknown soak workload: ${name}`)
  }
}

const asJson = process.argv.includes("--json")
const rows = thresholds.pairs.map((pair) => {
  const smallRun = buildWorkload(pair.name, pair.small)
  const largeRun = buildWorkload(pair.name, pair.large)
  const s = runMeasured(pair.small, pair.iterations, pair.warmup, smallRun)
  const l = runMeasured(pair.large, pair.iterations, pair.warmup, largeRun)
  const ratio = s.usPerItem > 0 ? l.usPerItem / s.usPerItem : 1
  const failures: Array<string> = []
  if (ratio > thresholds.maxPerItemRatio) {
    failures.push(`per-item ratio ${ratio.toFixed(2)}x > ${thresholds.maxPerItemRatio}x`)
  }
  if (l.retainedKb > thresholds.maxRetainedKb) {
    failures.push(`retained heap ${l.retainedKb.toFixed(1)} KB > ${thresholds.maxRetainedKb} KB`)
  }
  return {
    name: pair.name,
    small: pair.small,
    large: pair.large,
    smallUsPerItem: s.usPerItem,
    largeUsPerItem: l.usPerItem,
    ratio,
    largeRetainedKb: l.retainedKb,
    ok: failures.length === 0,
    failures
  }
})

const failed = rows.filter((r) => !r.ok)
if (asJson) {
  console.log(JSON.stringify({ thresholds: { maxPerItemRatio: thresholds.maxPerItemRatio, maxRetainedKb: thresholds.maxRetainedKb }, ok: failed.length === 0, rows }, null, 2))
} else {
  console.log(`${"workload".padEnd(28)} ${"small µs/i".padStart(11)} ${"large µs/i".padStart(11)} ${"ratio".padStart(8)} ${"retained KB".padStart(12)}  status`)
  console.log("-".repeat(82))
  for (const r of rows) {
    const status = r.ok ? "PASS" : `FAIL (${r.failures.join("; ")})`
    console.log(
      `${r.name.padEnd(28)} ${r.smallUsPerItem.toFixed(3).padStart(11)} ${r.largeUsPerItem.toFixed(3).padStart(11)} ${(r.ratio.toFixed(2) + "x").padStart(8)} ${r.largeRetainedKb.toFixed(1).padStart(12)}  ${status}`
    )
  }
}

if (failed.length > 0) process.exit(1)
