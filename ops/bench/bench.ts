/**
 * Speed and memory profiling benchmarks for @decisions/api.
 * Run with `just bench [filter]` or `node --expose-gc ops/bench/bench.ts [--json] [filter]`.
 */
import { performance } from "node:perf_hooks"
import { Effect, Layer, Redacted, Result, Schema } from "../../packages/api/node_modules/effect/dist/index.js"
import {
  Decision,
  Deployment,
  Engine,
  GeminiDecisions,
  Identity,
  OpenAiDecisions,
  Planner,
  Q,
  SystemOne,
  Validate,
  Wire
} from "../../packages/api/src/index.ts"
import * as Image from "../../packages/api/src/domain/Image.ts"
import { Provider } from "../../packages/api/src/providers/index.ts"
import { ScriptedHttp } from "../../packages/api/src/testing/index.ts"

interface BenchCase {
  readonly name: string
  readonly iterations: number
  readonly warmup: number
  readonly run: () => void | Promise<unknown>
}

interface BenchResult {
  readonly name: string
  readonly iterations: number
  readonly opsPerSec: number
  readonly meanMs: number
  readonly p50Ms: number
  readonly p95Ms: number
  readonly allocKbPerOp: number
  readonly retainedKb: number
  readonly rssMb: number
}

const gc = (): void => {
  const fn = (globalThis as { readonly gc?: () => void }).gc
  if (typeof fn === "function") {
    fn()
    fn()
  }
}

const percentile = (sorted: ReadonlyArray<number>, p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0

const measure = async (c: BenchCase): Promise<BenchResult> => {
  for (let i = 0; i < c.warmup; i++) await c.run()
  gc()
  const heapBeforeRetained = process.memoryUsage().heapUsed
  const times = new Float64Array(c.iterations)
  const heapBeforeBatch = process.memoryUsage().heapUsed
  const totalStart = performance.now()
  for (let i = 0; i < c.iterations; i++) {
    const t0 = performance.now()
    await c.run()
    times[i] = performance.now() - t0
  }
  const totalMs = performance.now() - totalStart
  const heapAfterBatch = process.memoryUsage().heapUsed
  gc()
  const heapAfterRetained = process.memoryUsage().heapUsed
  const rssMb = process.memoryUsage().rss / (1024 * 1024)

  const sorted = Array.from(times).sort((a, b) => a - b)
  const meanMs = totalMs / c.iterations
  const allocKbPerOp = Math.max(0, heapAfterBatch - heapBeforeBatch) / 1024 / c.iterations
  const retainedKb = (heapAfterRetained - heapBeforeRetained) / 1024

  return {
    name: c.name,
    iterations: c.iterations,
    opsPerSec: totalMs > 0 ? (c.iterations * 1000) / totalMs : 0,
    meanMs,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    allocKbPerOp,
    retainedKb,
    rssMb
  }
}

// --- Fixtures ---

const Triage = Decision.make("ticket-triage", {
  revision: "1",
  input: Schema.Struct({ subject: Schema.String, body: Schema.String, tier: Schema.String }),
  questions: [
    ["refund", Q.boolean("Is the customer asking for money back?")],
    ["team", Q.choice("Which team?", [["billing", "Payments"], ["technical", "Bugs"], ["sales", "Pricing"]])],
    ["urgency", Q.score("How urgent?", ["routine", "soon", "immediate"])]
  ]
})
const triageInput = {
  subject: "Double charge on invoice #4821",
  body: "I was billed twice for my monthly subscription. Please refund the duplicate charge.",
  tier: "pro"
}
const preparedTriage = Effect.runSync(Decision.prepare(Triage, triageInput))

// 1x1 red PNG (valid canonical base64)
const redPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="
const images16 = Array.from({ length: 16 }, () => ({ format: "png" as const, dataBase64: redPngBase64 }))
const Visual = Decision.make("visual", {
  revision: "1",
  input: Schema.String,
  questions: [["red", Q.boolean("Is the image red?")]]
})
const preparedVisual16 = Effect.runSync(Decision.prepare(Visual, "Inspect all 16 product photos.", { images: images16 }))

// 1,000-question Gemini decision
const questions1000 = Array.from({ length: 1000 }, (_, i) =>
  [`q_${i}`, Q.boolean(`Check policy rule #${i} against the submitted context.`)] as const
)
const Gemini1000 = Decision.make("gemini-1000", {
  revision: "1",
  input: Schema.String,
  questions: questions1000
})
const preparedGemini1000 = Effect.runSync(Decision.prepare(Gemini1000, "Customer submitted a 500-word compliance report."))
const gemini1000Plan = Result.getOrThrow(Planner.plan(preparedGemini1000, Deployment.gemini))
const gemini1000Spec = gemini1000Plan.calls[0]!.spec
const gemini1000Body = {
  answers: Object.fromEntries(questions1000.map(([id]) => [id, { type: "noul", noul: 0.75, confidence: 0.75 }])),
  usage: { total_input_tokens: 18500, total_output_tokens: 0, total_tokens: 18500 }
}

// 400-question OpenAI decision with native input_json
const questions400 = Array.from({ length: 400 }, (_, i) =>
  [`q_${i}`, Q.boolean(`Check condition #${i}.`)] as const
)
const OpenAi400 = Decision.make("openai-400", {
  revision: "1",
  input: Schema.Struct({ subject: Schema.String, body: Schema.String, tier: Schema.String }),
  questions: questions400
})
const preparedOpenAi400 = Effect.runSync(Decision.prepare(OpenAi400, triageInput))
const openai400Plan = Result.getOrThrow(Planner.plan(preparedOpenAi400, Deployment.openai))
const openai400Spec = openai400Plan.calls[0]!.spec
const openai400Body = {
  model: "gpt-6-luna",
  answers: questions400.map(([id]) => ({ type: "predicate", name: id, probability: 0.8 })),
  usage: { input_tokens: 9200, output_tokens: 0, total_tokens: 9200 }
}

// 2,500-choice SubQ Snap decision
const options2500 = Array.from({ length: 2500 }, (_, i) => [`opt_${i}`, `Option description ${i}`] as const)
const Subq2500 = Decision.make("subq-2500", {
  revision: "1",
  input: Schema.String,
  questions: [["pick", Q.choice("Select the matching route", options2500)]]
})
const preparedSubq2500 = Effect.runSync(Decision.prepare(Subq2500, "Route this enterprise webhook payload."))
const subq2500Plan = Result.getOrThrow(Planner.plan(preparedSubq2500, Deployment.subq))
const subq2500Spec = subq2500Plan.calls[0]!.spec
const subq2500Probs = Object.fromEntries(options2500.map(([k], i) => [k, i === 0 ? 0.5002 : 0.4998 / 2499]))
const subq2500Body = {
  model: "subq-snap-1.3",
  answers: { pick: { type: "choice", choice: "opt_0", probabilities: subq2500Probs, confidence: 0.5002 } },
  usage: { input_tokens: 24000, output_tokens: 0 }
}
const subq2500Question = subq2500Spec.questions[0]!.question
const subq2500Candidate = {
  label: "opt_0",
  probabilities: options2500.map(([k], i) => [k, i === 0 ? 0.5002 : 0.4998 / 2499] as const)
}

// ~200 KiB structured JSON state
const largeJsonState = {
  records: Array.from({ length: 1000 }, (_, i) => ({
    id: `rec_${i}`,
    status: i % 2 === 0 ? "active" : "pending",
    note: "x".repeat(140)
  }))
}

// Offline Engine.decide fixtures
const openaiTriageReply = {
  status: 200,
  body: {
    model: "gpt-6-luna",
    answers: [
      { type: "predicate", name: "refund", probability: 0.99 },
      { type: "choice", name: "team", choice: "billing", probabilities: [{ value: "billing", probability: 0.98 }, { value: "technical", probability: 0.01 }, { value: "sales", probability: 0.01 }] },
      { type: "score", name: "urgency", score: 1.0, probabilities: [{ value: 0, probability: 0.1 }, { value: 1, probability: 0.8 }, { value: 2, probability: 0.1 }] }
    ],
    usage: { input_tokens: 120, output_tokens: 0, total_tokens: 120 }
  }
}
const geminiTriageReply = {
  status: 200,
  body: {
    answers: {
      refund: { type: "noul", noul: 0.99, confidence: 0.99 },
      team: { type: "choice", choice: "billing", probabilities: { billing: 0.98, technical: 0.01, sales: 0.01 }, confidence: 0.98 },
      urgency: { type: "score", score: 1.0, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 }, confidence: 0.8 }
    },
    usage: { total_input_tokens: 120, total_output_tokens: 0, total_tokens: 120 }
  }
}
const testKey = Redacted.make("bench-key")
const openaiEngine = Engine.layerFor(Provider.openai({ apiKey: testKey, retry: { times: 0 } }))
const geminiEngine = Engine.layerFor(Provider.gemini({ apiKey: testKey, allow: ["stringify-state"], retry: { times: 0 } }))

const cases: ReadonlyArray<BenchCase> = [
  { name: "plan:triage-typesafe", iterations: 500, warmup: 50, run: () => { Planner.plan(preparedTriage, Deployment.typesafe) } },
  { name: "plan:triage-openai-json", iterations: 500, warmup: 50, run: () => { Planner.plan(preparedTriage, Deployment.openai) } },
  { name: "plan:triage-gemini", iterations: 500, warmup: 50, run: () => { Planner.plan(preparedTriage, Deployment.gemini, { allow: ["stringify-state"] }) } },
  { name: "plan:gemini-1000q", iterations: 30, warmup: 5, run: () => { Planner.plan(preparedGemini1000, Deployment.gemini) } },
  { name: "plan:openai-400q", iterations: 50, warmup: 5, run: () => { Planner.plan(preparedOpenAi400, Deployment.openai) } },
  { name: "plan:subq-2500-choices", iterations: 30, warmup: 5, run: () => { Planner.plan(preparedSubq2500, Deployment.subq) } },
  { name: "plan:openai-16-images", iterations: 200, warmup: 20, run: () => { Planner.plan(preparedVisual16, Deployment.openai) } },
  { name: "plan:gemini-16-images", iterations: 200, warmup: 20, run: () => { Planner.plan(preparedVisual16, Deployment.gemini) } },
  { name: "codec:gemini-1000q-encode", iterations: 100, warmup: 10, run: () => { Wire.stringify(GeminiDecisions.codec.encode(gemini1000Spec)) } },
  { name: "codec:gemini-1000q-decode", iterations: 100, warmup: 10, run: () => { GeminiDecisions.codec.decode(gemini1000Spec, gemini1000Body) } },
  { name: "codec:openai-400q-encode", iterations: 150, warmup: 15, run: () => { Wire.stringify(OpenAiDecisions.codec.encode(openai400Spec)) } },
  { name: "codec:openai-400q-decode", iterations: 150, warmup: 15, run: () => { OpenAiDecisions.codec.decode(openai400Spec, openai400Body) } },
  { name: "codec:systemone-2500-choices-encode", iterations: 50, warmup: 5, run: () => { Wire.stringify(SystemOne.codec.encode(subq2500Spec)) } },
  { name: "codec:systemone-2500-choices-decode", iterations: 50, warmup: 5, run: () => { SystemOne.codec.decode(subq2500Spec, subq2500Body) } },
  { name: "validate:2500-choices", iterations: 200, warmup: 20, run: () => { Validate.answer(subq2500Question, subq2500Candidate, 1e-3) } },
  { name: "image:prepare-png", iterations: 1000, warmup: 100, run: () => { Image.prepare({ format: "png", dataBase64: redPngBase64 }) } },
  { name: "wire:stringify-200kb-json", iterations: 100, warmup: 10, run: () => { Wire.stringify(largeJsonState) } },
  { name: "identity:sha256-200kb-json", iterations: 50, warmup: 5, run: () => { Identity.sha256(Wire.canonical(largeJsonState)) } },
  {
    name: "engine:triage-openai-offline",
    iterations: 100,
    warmup: 10,
    run: () =>
      Effect.runPromise(
        Engine.decide(Triage, triageInput).pipe(
          Effect.provide(openaiEngine.pipe(Layer.provide(ScriptedHttp.layer([openaiTriageReply]))))
        )
      )
  },
  {
    name: "engine:triage-gemini-offline",
    iterations: 100,
    warmup: 10,
    run: () =>
      Effect.runPromise(
        Engine.decide(Triage, triageInput).pipe(
          Effect.provide(geminiEngine.pipe(Layer.provide(ScriptedHttp.layer([geminiTriageReply]))))
        )
      )
  }
]

const args = process.argv.slice(2)
const asJson = args.includes("--json")
const filter = args.find((a) => !a.startsWith("--"))
const selected = filter === undefined ? cases : cases.filter((c) => c.name.includes(filter))

const results: Array<BenchResult> = []
for (const c of selected) results.push(await measure(c))

if (asJson) {
  console.log(JSON.stringify({ node: process.version, gcExposed: typeof (globalThis as { gc?: unknown }).gc === "function", results }, null, 2))
} else {
  const pad = (s: string, n: number) => s.padEnd(n)
  const num = (v: number, digits: number, n: number) => v.toFixed(digits).padStart(n)
  console.log(`${pad("benchmark", 36)} ${"ops/s".padStart(9)} ${"mean ms".padStart(9)} ${"p95 ms".padStart(9)} ${"alloc KB/op".padStart(12)} ${"retained KB".padStart(12)} ${"RSS MB".padStart(8)}`)
  console.log("-".repeat(100))
  for (const r of results) {
    console.log(
      `${pad(r.name, 36)} ${num(r.opsPerSec, 1, 9)} ${num(r.meanMs, 3, 9)} ${num(r.p95Ms, 3, 9)} ${num(r.allocKbPerOp, 1, 12)} ${num(r.retainedKb, 1, 12)} ${num(r.rssMb, 1, 8)}`
    )
  }
}
