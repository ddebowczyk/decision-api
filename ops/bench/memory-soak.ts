/**
 * Memory soak: a long stream of decisions must not grow the heap, and a plan
 * that asks one question per call must not hold a copy of the state per call.
 * Results and errors that are kept must not keep their input (memory-retention.ts).
 * A control scenario that does accumulate must be seen growing, or the
 * measurement itself is broken. Every scenario must also make the requests and
 * give the answers it is named for. Limits and replies are in memory-limits.json.
 */
import { Effect, Layer, Redacted, References, Result, Schema, Stream } from "../../packages/api/node_modules/effect/dist/index.js"
import { HttpClient, HttpClientResponse } from "../../packages/api/node_modules/effect/dist/http/index.js"
import { Budget, Decision, Deployment, Engine, Fallback, Ledger, Planner, Q } from "../../packages/api/src/index.ts"
import { Provider } from "../../packages/api/src/providers/index.ts"
import { bytesInUse, engine, limits, type Row, traffic } from "./memory-kit.ts"
import { historyRows, retentionRows } from "./memory-retention.ts"

const definition = Decision.make("soak", { revision: "1", input: Schema.String, questions: [["a", Q.boolean("Yes?")]] })
const padding = "x".repeat(limits.stream.stateChars)
const decide = (i: number) => Engine.decide(definition, `item ${i} ${padding}`)

interface Measured {
  /** Bytes in use gained per decision between the first checkpoint and the last. */
  readonly growth: number
  /** Per decision, over the whole run. */
  readonly requests: number
  readonly answered: number
}

const measure = (item: (i: number) => Effect.Effect<Engine.DecisionResult<typeof definition>, unknown, Engine.Engine>, wrap = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<unknown, E, R> => self) =>
  Effect.gen(function*() {
    const { checkpoints, concurrency, decisions, warmup } = limits.stream
    const marks: Array<number> = []
    const every = decisions / checkpoints
    // Runs on past the last checkpoint: a stream that is ending releases its buffers and would hide a small leak.
    const total = warmup + decisions + every
    let answered = 0
    traffic.requests = 0
    yield* wrap(Stream.range(1, total).pipe(
      Stream.mapEffect((i) => Effect.map(Effect.exit(item(i)), (exit) => {
        if (exit._tag === "Success" && exit.value.answers.a.status === "answered") answered++
        return i
      }), { concurrency }),
      Stream.runForEach((i) => i >= warmup && i <= warmup + decisions && (i - warmup) % every === 0 ? Effect.sync(() => marks.push(bytesInUse())) : Effect.void)
    ))
    return { growth: (marks.at(-1)! - marks[0]!) / decisions, requests: traffic.requests / total, answered: answered / total } satisfies Measured
  })

const live = engine(["ok"])
const scenarios: Readonly<Record<string, Effect.Effect<Measured, unknown>>> = {
  "plain": measure(decide).pipe(Effect.provide(live)),
  "budget": measure(decide, Budget.limit({ attempts: Number.MAX_SAFE_INTEGER })).pipe(Effect.provide(live)),
  "retry": measure(decide).pipe(Effect.provide(engine(["busy", "ok"]))),
  "refused": measure(decide).pipe(Effect.provide(engine(["denied"]))),
  "timeout": measure(decide).pipe(Effect.provide(engine(["silent"], { timeout: "2 millis", retry: { times: 0 } }))),
  "fallback": measure((i) => decide(i).pipe(Fallback.run(Fallback.make(engine(["busy"], { retry: { times: 0 } }), live)))).pipe(Effect.provide(live)),
  "ledger-sink": measure(decide, Effect.provideService(Ledger.Ledger, { record: () => Effect.void })).pipe(Effect.provide(live)),
  "ledger-capture": measure(decide, Ledger.capture).pipe(Effect.provide(live))
}

interface Expected {
  readonly requests: number
  readonly answered: number
}

/** Retries come in turn from one shared list, so the ratios hold on average. */
const did = (measured: Measured, expected: Expected): boolean =>
  Math.abs(measured.requests - expected.requests) < 0.01 && Math.abs(measured.answered - expected.answered) < 0.01

const row = (kind: string, name: string, expected: Expected, limit: string, within: (growth: number) => boolean) =>
  Effect.map(scenarios[name]!, (measured): Row => ({
    name: `${kind}:${name} bytes/decision`,
    measured: measured.growth,
    limit: did(measured, expected) ? limit : `did ${measured.requests.toFixed(2)} requests, ${measured.answered.toFixed(2)} answers per decision`,
    ok: did(measured, expected) && within(measured.growth)
  }))

const streamRow = ([name, expected]: readonly [string, Expected]) => {
  const max = limits.stream.maxGrowthBytesPerDecision
  return row("stream", name, expected, `<= ${max}`, (growth) => growth <= max)
}

const { minGrowthBytesPerDecision: min, scenario: control } = limits.control
const controlRow = row("control", control, limits.control, `>= ${min}`, (growth) => growth >= min)

/** Bytes in use per byte of state: held by a finished plan, and at worst while its calls are sent. */
const planRows = Effect.gen(function*() {
  const { maxHeldPerStateByte, maxPeakPerStateByte, questions, stateBytes } = limits.plan
  const wide = Decision.make("wide", { revision: "1", input: Schema.String, questions: Array.from({ length: questions }, (_, i) => [`q${i}`, Q.boolean(`Is ${i} so?`)] as const) })
  const joint = Deployment.with(Deployment.typesafe, {
    grouping: "joint",
    limits: { ...Deployment.typesafe.limits, bodyBytes: "unknown", stateChars: "unknown", requestTokens: "unknown", questionTokens: "unknown" }
  })
  let peak = 0
  let sent = 0
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      if (sent++ % 10 === 0) peak = Math.max(peak, bytesInUse())
      return HttpClientResponse.fromWeb(request, new Response(JSON.stringify(limits.replies.ok.body)))
    }))
  const layer = Engine.layerFor(Provider.fromDeployment(joint, { apiKey: Redacted.make("synthetic"), allow: ["split-for-isolation"], concurrency: 2 })).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client))
  )
  const prepared = yield* Decision.prepare(wide, "lorem ip ".repeat(Math.ceil(stateBytes / 9)))
  const base = bytesInUse()
  const plan = Result.getOrThrow(Planner.plan(prepared, joint, { allow: ["split-for-isolation"] }))
  const held = (bytesInUse() - base) / stateBytes
  const calls = plan.calls.length
  yield* Engine.decide(wide, prepared.input as string).pipe(Effect.provide(layer))
  if (sent !== questions) throw new Error(`memory-soak: ${sent} requests for ${questions} questions`)
  const atPeak = (peak - base) / stateBytes
  return [
    { name: `plan:${calls} calls held/state byte`, measured: held, limit: `<= ${maxHeldPerStateByte}`, ok: held <= maxHeldPerStateByte },
    { name: `execute:${calls} calls peak/state byte`, measured: atPeak, limit: `<= ${maxPeakPerStateByte}`, ok: atPeak <= maxPeakPerStateByte }
  ] satisfies ReadonlyArray<Row>
})

const rows = await Effect.runPromise(Effect.gen(function*() {
  const streams = yield* Effect.forEach(Object.entries<Expected>(limits.stream.scenarios), streamRow)
  return [...streams, yield* controlRow, ...(yield* planRows), ...(yield* retentionRows), ...(yield* historyRows)]
}).pipe(Effect.provideService(References.MinimumLogLevel, "None")))
const ok = rows.every((row) => row.ok)
if (process.argv.includes("--json")) console.log(JSON.stringify({ ok, rows }, null, 2))
else for (const row of rows) console.log(`${row.name.padEnd(42)} ${row.measured.toFixed(2).padStart(9)}  ${row.limit.padEnd(8)} ${row.ok ? "PASS" : "FAIL"}`)
if (!ok) process.exitCode = 1
