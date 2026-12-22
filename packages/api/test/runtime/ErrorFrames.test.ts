/**
 * An error whose stack was never read holds its call frames, and through them
 * the input (see `src/domain/ErrorFrames.ts`). `just ops bench memory` measures
 * the memory; these tests check that every way to fail releases the frames.
 */
import { assert, describe, it } from "@effect/vitest"
import { Cause, Context, Effect, Fiber, Layer, Redacted, Schema } from "effect"
import * as UpDecision from "effect/ai/Decision"
import * as DecisionModel from "effect/ai/DecisionModel"
import { TestClock } from "effect/testing"
import { Bridge, Budget, Decision, Deployment, Engine, Planner, Q, Transport } from "../../src/index.ts"
import * as Discern from "../../src/discern/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"

const Asked = Decision.make("asked", { revision: "1", input: Schema.String, questions: [["a", Q.boolean("Yes?")]] })
const Boxed = Decision.make("boxed", { revision: "1", input: Schema.String, questions: [["a", Q.boolean("Yes?")]], mode: "joint" })
const live = (replies: ReadonlyArray<ScriptedHttp.Reply>, options = {}) =>
  Engine.layerFor(Provider.typesafe({ apiKey: Redacted.make("synthetic"), retry: { times: 0 }, ...options })).pipe(Layer.provide(ScriptedHttp.layer(replies)))

/** Names of the errors whose stack `read` was the first to ask for: V8 calls `prepareStackTrace` on the first read only. */
const writtenBy = (read: () => void): ReadonlyArray<string> => {
  const found: Array<string> = []
  const own = Object.getOwnPropertyDescriptor(Error, "prepareStackTrace")
  Error.prepareStackTrace = (e) => { found.push(e.name); return String(e) }
  try {
    read()
  } finally {
    if (own === undefined) delete (Error as { prepareStackTrace?: unknown }).prepareStackTrace
    else Object.defineProperty(Error, "prepareStackTrace", own)
  }
  return found
}

const Upstream = UpDecision.make({ input: Schema.String, decisions: { a: UpDecision.probability({ instructions: "A?" }) } })
const unreleased = (error: unknown) => writtenBy(() => {
  for (let e: any = error; e instanceof Error; e = (e as any).reason ?? (e as any).lastError ?? e.cause) void e.stack
})

/** The same for the span call sites Effect links to a failure. */
const unreleasedCallSites = (cause: Cause.Cause<unknown>) => writtenBy(() => {
  for (const reason of cause.reasons) {
    for (let at = Context.getOrUndefined(Cause.reasonAnnotations(reason), Cause.StackTrace); at !== undefined; at = at.parent) at.stack()
  }
})

const denied = [{ status: 400, body: { error: "no" } }]
const failures: Readonly<Record<string, Effect.Effect<unknown, unknown>>> = {
  "a provider failure": Engine.decide(Asked, "x").pipe(Effect.provide(live(denied))),
  "Planner.plan called directly": Decision.prepare(Asked, "y".repeat(400_000)).pipe(
    Effect.flatMap((prepared) => Effect.fromResult(Planner.plan(prepared, Deployment.typesafe)))
  ),
  "Transport.send called directly": Decision.prepare(Asked, "x").pipe(
    Effect.flatMap((prepared) => Effect.fromResult(Planner.plan(prepared, Deployment.typesafe))),
    Effect.flatMap(({ calls }) => Transport.send(Deployment.typesafe, calls[0]!, { apiKey: undefined, timeout: "5 seconds" })),
    Effect.provide(ScriptedHttp.layer(denied))
  ),
  "a reply that does not decode": Engine.decide(Asked, "x").pipe(Effect.provide(live([{ status: 200, body: { answers: 1 } }]))),
  "an attempt budget": Engine.decide(Asked, "x").pipe(Budget.limit({ attempts: 0 }), Effect.provide(live(denied))),
  "a retry past the deadline": Engine.decide(Asked, "x").pipe(
    Budget.limit({ within: "1 second" }),
    Effect.provide(live([{ status: 429, body: {} }], { retry: { times: 1, base: "1 hour", max: "1 hour" } }))
  ),
  "a plan refusal": Engine.plan(Boxed, "y".repeat(400_000)).pipe(Effect.provide(live(denied))),
  "a local plan refusal": Engine.plan(Asked, "y".repeat(400_000)).pipe(Effect.provide(Engine.local({ answer: () => 1 }))),
  "an input that does not encode": Decision.prepare(Asked, 1 as never),
  "an unreadable image": Decision.prepare(Asked, "x", { images: [{ format: "png", dataBase64: "!" }] }),
  "a plan refusal behind the Bridge": DecisionModel.decide(Upstream, { input: "y".repeat(400_000) }).pipe(
    Effect.provide(Bridge.layerDecisionModel.pipe(Layer.provide(live(denied))))
  ),
  "malformed discern criteria": Effect.suspend(() => Effect.fromResult(Discern.decodeChoiceCriteria({ minProbability: 80 }))),
  "an incomplete answer": Engine.decideAll(Asked, "x").pipe(Effect.provide(Engine.local({ answer: () => undefined })))
}

describe("errors do not hold the input", () => {
  it("the check sees an error whose stack was never read", () => assert.isNotEmpty(unreleased(new Error("fresh"))))

  it.effect("the check sees a call site that was never read", () =>
    Effect.gen(function*() {
      const cause = yield* Effect.fail("no").pipe(Effect.withSpan("fresh"), Effect.sandbox, Effect.flip)
      assert.isNotEmpty(unreleasedCallSites(cause))
    }))

  it.effect.each(Object.entries(failures))("%s", ([, failing]) =>
    Effect.gen(function*() {
      const cause = yield* Effect.flip(Effect.sandbox(failing))
      const error = Cause.squash(cause)
      assert.instanceOf(error, Error)
      assert.deepStrictEqual(unreleased(error), [])
      assert.deepStrictEqual(unreleasedCallSites(cause), [])
    }))

  it.effect("a deadline that interrupts the call", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.never.pipe(Budget.limit({ within: "1 second" }), Effect.flip, Effect.forkChild)
      yield* TestClock.adjust("1 second")
      assert.deepStrictEqual(unreleased(yield* Fiber.join(fiber)), [])
    }))
})
