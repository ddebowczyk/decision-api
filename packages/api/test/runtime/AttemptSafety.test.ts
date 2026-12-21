import { assert, describe, it } from "@effect/vitest"
import { Duration, Effect, Fiber, Layer, Redacted, Result, Schema, Tracer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { Budget, Decision, Deployment, Engine, Ledger, Planner, Q, Transport } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { FakeEngine, ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"

const SECRET = "sk-test-secret"
const key = Redacted.make(SECRET)
const call = Result.getOrThrow(Planner.plan(Effect.runSync(Decision.prepare(Triage, triageInput)), Deployment.typesafe)).calls[0]!

/** A client whose response headers arrive but whose body behaves as `start` says. */
const streamingBody = (status: number, start: (c: ReadableStreamDefaultController) => void) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => HttpClientResponse.fromWeb(request, new Response(new ReadableStream({ start }), { status })))
    )
  )

const sendFailure = (http: Layer.Layer<HttpClient.HttpClient>) =>
  Transport.send(Deployment.typesafe, call, { apiKey: key, timeout: Duration.seconds(5) }).pipe(Effect.provide(http), Effect.flip)

describe("one attempt", () => {
  it.effect("the timeout also covers a body that never finishes", () =>
    Effect.gen(function*() {
      const fiber = yield* sendFailure(streamingBody(200, () => {})).pipe(Effect.forkChild)
      yield* TestClock.adjust("5 seconds")
      assert.isDefined(fiber.pollUnsafe())
      const e = yield* Fiber.join(fiber)
      assert.strictEqual(e.reason._tag, "NetworkError")
      assert.isTrue(Transport.isRetryable(Deployment.typesafe, e))
    }), 2_000)

  it.effect("a connection lost while reading a 200 body is a retryable NetworkError, not bad output", () =>
    Effect.gen(function*() {
      const e = yield* sendFailure(streamingBody(200, (c) => c.error(new Error("socket closed"))))
      assert.strictEqual(e.reason._tag, "NetworkError")
      assert.isTrue(Transport.isRetryable(Deployment.typesafe, e))
    }))

  it.effect("a connection lost while reading an error body keeps the status", () =>
    Effect.gen(function*() {
      const e = yield* sendFailure(streamingBody(401, (c) => c.error(new Error("socket closed"))))
      assert.strictEqual(e.reason._tag, "AuthenticationError")
      assert.strictEqual(Transport.statusOf(e), 401)
    }))

  it.effect("a key sent in a provider-specific header never reaches a trace span", () =>
    Effect.gen(function*() {
      const spans: Array<Tracer.NativeSpan> = []
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options)
          spans.push(span)
          return span
        }
      })
      yield* Transport.send(Deployment.gemini, call, { apiKey: key }).pipe(
        Effect.provide(ScriptedHttp.layer([{ status: 200, body: {} }])),
        // Header capture is opt-in; an application that turns it on must not leak the key.
        Effect.provideService(HttpClient.TracerHeaderFilter, () => true),
        Effect.withTracer(tracer)
      )
      const attributes = spans.flatMap((s) => [...s.attributes.entries()])
      assert.isTrue(attributes.some(([k]) => k.includes("x-goog-api-key")), "the header is traced")
      assert.notInclude(JSON.stringify(attributes), SECRET)
    }))

  it.effect("an attempt cut off by the deadline is still in the ledger", () =>
    Effect.gen(function*() {
      const fiber = yield* Ledger.captureExit(Engine.decide(Triage, triageInput).pipe(Budget.limit({ within: "2 seconds" }))).pipe(
        Effect.provide(Engine.layerFor(Provider.typesafe({ apiKey: key })).pipe(Layer.provide(ScriptedHttp.layer([{ hang: true }])))),
        Effect.forkChild
      )
      yield* TestClock.adjust("2 seconds")
      const { entries } = yield* Fiber.join(fiber)
      assert.deepStrictEqual(entries.map((e) => [e.attempt, e.outcome, e.error?.tag, e.durationMillis]), [[1, "failed", "Interrupted", 2000]])
    }))
})

describe("answers and preparation", () => {
  it.effect("an id that names an Object.prototype member is an ordinary key", () =>
    Effect.gen(function*() {
      const d = Decision.make("proto", { revision: "1", input: Schema.String, questions: [["__proto__", Q.boolean("Yes?")]] })
      const r = yield* Engine.decide(d, "x")
      assert.deepStrictEqual(Object.keys(r.answers), ["__proto__"])
    }).pipe(Effect.provide(FakeEngine.layer(() => 0.9))))

  it.effect("the same id and an option of that name survive a provider call", () =>
    Effect.gen(function*() {
      const d = Decision.make("proto", { revision: "1", input: Schema.String, questions: [["__proto__", Q.choice("Which?", ["__proto__", "other"])]] })
      const r = yield* Engine.decide(d, "x")
      assert.deepStrictEqual(Object.values(r.answers).map((a) => a.status === "answered" ? a.value : a), ["__proto__"])
    }).pipe(
      Effect.provide(Engine.layerFor(Provider.typesafe({ apiKey: key })).pipe(Layer.provide(ScriptedHttp.layer([{
        status: 200,
        body: '{"answers":{"__proto__":{"type":"choice","choice":"__proto__","probabilities":{"__proto__":0.9,"other":0.1}}}}'
      }]))))
    ))

  it.effect("a definition that cannot be hashed is not reported as an image problem", () =>
    Effect.gen(function*() {
      const d = Decision.make("nan", { revision: "1", input: Schema.String, questions: [["a", Q.boolean({ weight: Number.NaN })]] })
      const e = yield* Effect.flip(Decision.prepare(d, "x"))
      assert.strictEqual(e._tag, "PreparationError")
      assert.notMatch(e.message, /image/)
    }))
})

describe("an input that its owner changes during a decision", () => {
  const Open = Decision.make("open", { revision: "1", input: Schema.Json, questions: [["a", Q.boolean("A?")], ["b", Q.boolean("B?")]] })
  const reply = { status: 200, body: { answers: {} } }
  const fast = { apiKey: key, retry: { base: "1 millis", max: "1 millis" }, concurrency: 1 } as const

  for (
    const [what, provider, first] of [
      ["a retry", Provider.typesafe(fast), { status: 429 }],
      ["split calls", Provider.perplexity({ ...fast, allow: ["split-for-isolation"] }), reply]
    ] as const
  ) {
    it.live(`${what}: every request carries the state that was planned`, () => {
      const messages = ["one"]
      const change = () => {
        messages.push("LATER")
        return first
      }
      return Effect.gen(function*() {
        yield* Effect.exit(Engine.decide(Open, { messages }))
        const bodies = (yield* ScriptedHttp.Requests.use((r) => r.all)).map(({ body }) => body ?? "")
        assert.strictEqual(bodies.length, 2)
        for (const body of bodies) {
          assert.include(body, "one")
          assert.notInclude(body, "LATER")
        }
      }).pipe(Effect.provide(Engine.layerFor(provider).pipe(Layer.provideMerge(ScriptedHttp.layer([change, reply])))))
    })
  }

  it.effect("may be wrapped in a proxy, as state libraries do", () =>
    Effect.gen(function*() {
      const plain = { m: ["one"], "10": 1, "2": null }
      const proxied = new Proxy({ ...plain, m: new Proxy(plain.m, {}) }, {})
      const [a, b] = yield* Effect.all([Decision.prepare(Open, plain), Decision.prepare(Open, proxied)])
      assert.strictEqual(a.inputId, b.inputId)
      assert.deepStrictEqual(b.input, plain)
    }))
})
