/**
 * What survives a decision. A kept result or error may cost memory of its own,
 * but not in proportion to the input behind it; and recording one more attempt
 * must cost the same however many were recorded before.
 */
import { Cause, Clock, Effect, Exit, Option, Schema } from "../../packages/api/node_modules/effect/dist/index.js"
import { Budget, Decision, Deployment, Engine, Fallback, Ledger, Planner, Q, Transport } from "../../packages/api/src/index.ts"
import { bytesInUse, client, engine, limits, type Row } from "./memory-kit.ts"

const { decisions, maxHeldPerStateByte, outcomes, settleMillis, stateChars, tooLargeStateChars } = limits.retention

const definition = Decision.make("kept", { revision: "1", input: Schema.Json, questions: [["a", Q.boolean("Yes?")]] })
const typed = Decision.make("typed", {
  revision: "1",
  input: Schema.Struct({ text: Schema.String, n: Schema.Number }),
  questions: [["a", Q.boolean("Yes?")]]
})
const once = { retry: { times: 0 } }

/** The planner without an engine, as a caller may use it. */
const planDirectly = (text: string) => Effect.gen(function*() {
  const prepared = yield* Decision.prepare(definition, { text })
  const plan = yield* Effect.fromResult(Planner.plan(prepared, Deployment.typesafe))
  return { _tag: "Planned", calls: plan.calls }
})

type Decide = Effect.Effect<{ readonly _tag: string }, { readonly _tag: string }>
/** Called from a function that closes over the input, as callers do: a trace that holds its call site then holds the input. */
const inCaller = <A, E, R>(call: () => Effect.Effect<A, E, R>) => Effect.gen(function*() { return yield* call() })
const decide = (text: string) => Effect.gen(function*() { return yield* Engine.decide(definition, { text }) })

const cases: Readonly<Record<string, (text: string) => Decide>> = {
  "ok": (text) => decide(text).pipe(Effect.provide(live.ok)),
  "denied": (text) => decide(text).pipe(Effect.provide(live.denied)),
  "junk": (text) => decide(text).pipe(Effect.provide(live.junk)),
  "silent": (text) => decide(text).pipe(Effect.provide(live.silent)),
  "deadline": (text) => decide(text).pipe(Budget.limit({ within: "1 second" }), Effect.provide(live.slowRetry)),
  "timer": (text) => decide(text).pipe(Budget.limit({ within: "2 millis" }), Effect.provide(live.hangs)),
  "fallback": (text) => inCaller(() => Fallback.run(chain)(Engine.decide(definition, { text }))),
  "incomplete": (text) => Effect.gen(function*() { return yield* Engine.decideAll(definition, { text }) }).pipe(Effect.as({ _tag: "Complete" }), Effect.provide(live.unanswered)),
  "wrong-type": (text) => inCaller(() => Engine.decide(typed, { text, n: "x" } as never)).pipe(Effect.provide(live.ok)),
  "bad-image": (text) =>
    inCaller(() => Engine.decide(definition, "", { images: [{ format: "png", dataBase64: text }] })).pipe(Effect.provide(live.ok)),
  "direct-plan": (text) => inCaller(() => planDirectly(text)),
  "direct-send": (text) => inCaller(() => planDirectly(text).pipe(
    Effect.flatMap(({ calls }) => text.length > 0 ? Transport.send(Deployment.typesafe, calls[0]!, { apiKey: undefined }) : Effect.die("no text"))
  )).pipe(Effect.as({ _tag: "Sent" }), Effect.provide(client(["denied"]))),
  "too-large": (text) => decide(text).pipe(Effect.provide(live.ok)),
  "bad-input": (text) => inCaller(() => Engine.decide(definition, { text, bad: Number.NaN })).pipe(Effect.provide(live.ok))
}
const live = {
  ok: engine(["ok"]),
  denied: engine(["denied"], once),
  junk: engine(["junk"], once),
  silent: engine(["silent"], { ...once, timeout: "2 millis" }),
  hangs: engine(["silent"], once),
  unanswered: engine(["unanswered"], once),
  slowRetry: engine(["busy"], { retry: { times: 3, base: "1 hour", max: "1 hour" } })
}

const chain = Fallback.make(live.denied, live.junk)

/** Array buffers are freed only after the event loop turns. */
const settledBytes = Effect.andThen(Effect.sleep(settleMillis), Effect.sync(bytesInUse))

/** Text that takes its full size: V8 keeps a repeated or joined string as a few shared pieces until it is copied. */
const textOf = (i: number, chars: number): string => JSON.parse(JSON.stringify(`${i}${"y".repeat(chars)}${i}`))

/** The tag of a result or of its error. Whole exits are kept: a cause also holds the call sites a failure passed through. */
const tagOf = Exit.match({
  onFailure: (cause: Cause.Cause<{ readonly _tag: string }>) => Option.match(Cause.findErrorOption(cause), { onNone: () => "defect", onSome: ({ _tag }) => _tag }),
  onSuccess: ({ _tag }: { readonly _tag: string }) => _tag
})

const heldPerDecision = (name: string, chars: number) =>
  Effect.gen(function*() {
    const kept: Array<Exit.Exit<{ readonly _tag: string }, { readonly _tag: string }>> = []
    const base = yield* settledBytes
    yield* Effect.forEach(Array.from({ length: decisions }), (_, i) =>
      cases[name]!(textOf(i, chars)).pipe(
        Effect.exit,
        Effect.map((exit) => { kept.push(exit) })
      ), { discard: true })
    const held = ((yield* settledBytes) - base) / decisions
    return { held, tags: new Set(kept.map(tagOf)) }
  })

const retentionRow = ([name, tag]: readonly [string, string]) =>
  Effect.gen(function*() {
    const [small, large] = outcomes[name] === "PlanError" ? tooLargeStateChars : stateChars
    yield* heldPerDecision(name, small)
    const a = yield* heldPerDecision(name, small)
    const b = yield* heldPerDecision(name, large)
    const perStateByte = (b.held - a.held) / (large - small)
    const expected = b.tags.size === 1 && b.tags.has(tag)
    return {
      name: `kept:${name} held/state byte`,
      measured: perStateByte,
      limit: expected ? `<= ${maxHeldPerStateByte}` : `gave ${[...b.tags].join(", ")}, not ${tag}`,
      ok: expected && perStateByte <= maxHeldPerStateByte
    } satisfies Row
  })

export const retentionRows = Effect.forEach(Object.entries<string>(outcomes), retentionRow)

const recordMany = (entries: number) =>
  Effect.gen(function*() {
    const ledger = yield* Ledger.Ledger
    const entry = { attempt: 1 } as Ledger.Entry
    yield* Effect.forEach(Array.from({ length: entries }), () => ledger.record(entry), { discard: true })
  })

export const historyRows = Effect.gen(function*() {
  const { entries: [small, large], maxBytesPerEntry, maxTimeRatio } = limits.history
  const nanosPerEntry = (entries: number) =>
    Effect.gen(function*() {
      const started = yield* Clock.currentTimeNanos
      const [, recorded] = yield* Ledger.capture(recordMany(entries))
      if (recorded.length !== entries) throw new Error(`memory-retention: ${recorded.length} of ${entries} entries`)
      return Number((yield* Clock.currentTimeNanos) - started) / entries
    })
  yield* nanosPerEntry(large)
  const ratio = (yield* nanosPerEntry(large)) / (yield* nanosPerEntry(small))
  const base = yield* settledBytes
  const [, recorded] = yield* Ledger.capture(recordMany(large))
  const bytes = ((yield* settledBytes) - base) / recorded.length
  return [
    { name: `history:time ratio at ${large / small}x entries`, measured: ratio, limit: `<= ${maxTimeRatio}`, ok: ratio <= maxTimeRatio },
    { name: "history:overhead bytes/entry", measured: bytes, limit: `<= ${maxBytesPerEntry}`, ok: bytes <= maxBytesPerEntry }
  ] satisfies ReadonlyArray<Row>
})
