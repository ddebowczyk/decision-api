# Offline test of the single-call boundary

Can a consumer of the existing API check that a large set of
independent questions fits, inspect the encoded request, and prevent an
unwanted second attempt without modifying the engine?

Yes, for the pinned example below. This tests the real planner,
TypeSafe codec, engine, response validator, attempt ledger and a scripted HTTP
client. The fixture starts at the compiler's output boundary. It models 213
uses of 212 distinct IDs. It exercises neither a policy compiler nor a live
model. No credentials or network access are required.

## Observations

Run on 2026-12-21 at decision-api `9c4ce0b`, `@decisions/api` 0.4.0, Effect
4.1.7 and Node 26.14.0. The TypeSafe deployment snapshot is `2026-11-17`.
Only the recorded HTTP attempts count as sends in this experiment.

| Synthetic case | Planner or guard | Recorded attempts | Observation |
| --- | --- | ---: | --- |
| Compact | One call | 1 | 212 unique Noul keys in the body, 212 answers, 21,283 bytes |
| Longer instructions for the same IDs | Two planned calls | 0 | Declined before execution |
| Oversized shared input | `too-large` | 0 | Even one question cannot fit the estimate |
| Scripted rate limit | One call | 1 | HTTP 429 surfaced, no retry |

The compact request estimate was 7,095 tokens. The
[estimator](../../../packages/api/src/planning/ContextLimits.ts) uses one
token per three UTF-8 bytes, rounded up, for text. The fixture keys have
no semantic value. The numbers establish request shape and control flow.
They say nothing about useful question density, provider acceptance,
billable tokens, latency or accuracy.

## Reproduce

From the repository root with workspace dependencies installed, run the
following in a shell with pipeline failure propagation enabled. The two
JavaScript blocks execute in order. A warning for the scripted 429 is expected.
A failed assertion fails the process.

```sh
set -o pipefail
cd packages/api
doc=../../docs/concepts/2026-12-21-policy-router/06-offline-probe.md
awk '/^```js$/ { emit=1; next } /^```$/ { emit=0 } emit' "$doc" | node --input-type=module
```

### Build a decision and supply the test transport

This uses the default caller IDs so the example can check the body directly.
Use [neutral wire IDs](03-execution.md) for private names. The generated inputs
are fixed test data. A real compiler validates the declarations *before*
deduplicating references.

```js
import assert from "node:assert/strict"
import { Array as A, Effect, Equivalence, Layer, Redacted, Schema } from "effect"
import { Budget, Decision, Engine, Errors, Ledger, Q } from "@decisions/api"
import { Provider } from "@decisions/api/providers"
import { Replies, ScriptedHttp } from "@decisions/api/testing"

const fixture = {
  model: "jev-1.14.0", count: 212, name: "routing.probe", revision: "1",
  input: { question: "Can I resubmit after a timeout?" },
  pattern: "Would this request require guidance on topic ",
  extra: " Consider the documented scope of this topic.",
  mass: 0.9, attempts: 1
}
const ids = A.makeBy(fixture.count, i => "topic_" + i)
const uses = A.append(ids, ids[0])
const keys = A.dedupe(uses)
const sameIds = A.makeEquivalence(Equivalence.strictEqual())
const inputSchema = Schema.Struct({ question: Schema.String })
const bodySchema = Schema.fromJsonString(Schema.Struct({
  model: Schema.Literal(fixture.model),
  state: inputSchema,
  questions: Schema.Record(Schema.String, Schema.Struct({
    type: Schema.Literal("noul"), instructions: Schema.String
  }))
}))
const definition = extra => Decision.make(fixture.name, {
  revision: fixture.revision,
  mode: "independent",
  input: inputSchema,
  questions: A.map(keys, id => [
    id, Q.boolean(fixture.pattern + id + "?" + fixture.extra.repeat(extra))
  ])
})
const transport = (def, status) => {
  const values = Object.fromEntries(A.map(keys, id => [id, fixture.mass]))
  const body = Replies.systemOne(def, values, fixture.model)
  return Engine.layerFor(Provider.typesafe({
    model: fixture.model, apiKey: Redacted.make("offline"), retry: { times: 0 }
  })).pipe(Layer.provideMerge(ScriptedHttp.layer([{ status, body }])))
}
```

### Inspect the plan, execute and check the recorded requests

The assertions are test oracles. Production policy violations belong on the
typed failure channel described in [execution](03-execution.md).

```js
class SplitRequired extends Schema.TaggedError()("SplitRequired", {
  calls: Schema.Number
}) {}
const send = Effect.fn("Probe.send")(function*(def, input) {
  const engine = yield* Engine.Engine
  const prepared = yield* Decision.prepare(def, input)
  const plan = yield* engine.plan(prepared)
  if (plan.calls.length !== 1) {
    return yield* new SplitRequired({ calls: plan.calls.length })
  }
  const [call] = plan.calls
  assert(sameIds(call.questionIds, ids))
  const result = yield* engine.execute(prepared, plan).pipe(
    Budget.limit({ attempts: fixture.attempts })
  )
  assert(sameIds(Object.keys(result.answers), ids))
  assert(A.every(Object.values(result.answers), a => a.status === "answered"))
  return { outcome: "answered", bytes: call.bytes, estimate: call.context.requestEstimate }
})
const trial = Effect.fn("Probe.trial")(function*(test) {
  const def = definition(test.extra)
  const observe = send(def, test.input).pipe(Effect.catchTags({
    SplitRequired: e => Effect.succeed({ outcome: "split", calls: e.calls }),
    PlanError: e => Effect.succeed({ outcome: e.reason }),
    AiError: e => Effect.succeed({ outcome: Errors.classify(e).status })
  }))
  const run = Effect.gen(function*() {
    const [report, entries] = yield* Ledger.capture(observe)
    const requests = yield* (yield* ScriptedHttp.Requests).all
    assert.equal(report.outcome, test.expect)
    assert.equal(requests.length, test.attempts)
    assert.equal(entries.length, requests.length)
    yield* Effect.forEach(requests, Effect.fn("Probe.wire")(function*(request) {
      const body = yield* Schema.decodeUnknownEffect(bodySchema)(request.body, {
        onExcessProperty: "error"
      })
      assert(sameIds(Object.keys(body.questions), ids))
      assert.deepEqual(body.state, test.input)
      if (report.outcome === "answered") {
        assert.equal(new TextEncoder().encode(request.body).length, report.bytes)
      }
    }), { discard: true })
    return { test: test.name, ...report, attempts: requests.length }
  })
  return yield* run.pipe(Effect.provide(transport(def, test.status)))
})
const base = { extra: 0, input: fixture.input, status: 200, attempts: 1 }
const tests = [
  { ...base, name: "compact", expect: "answered" },
  { ...base, name: "verbose", extra: 24, attempts: 0, expect: "split" },
  { ...base, name: "size", input: { question: "x".repeat(100_000) },
    attempts: 0, expect: "too-large" },
  { ...base, name: "limit", status: 429, expect: 429 }
]
Effect.runPromise(Effect.forEach(tests, trial, { concurrency: 2 }).pipe(
  Effect.tap(rows => Effect.sync(() => console.table(rows)))
))
```

To test the engine's budget independently of the no-retry setting, use the
[budget tests](../../../packages/api/test/runtime/Retry.test.ts).
[Evaluation](07-evaluation.md) describes the separate experiment needed to
validate a policy on real inputs.
