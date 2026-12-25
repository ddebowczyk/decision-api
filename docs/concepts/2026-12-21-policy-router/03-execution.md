# Router runtime and Effect contracts

The proposed `@decisions/router` package depends on `@decisions/api` and
Effect. The dependency points one way. The initial implementation can use
public API entry points. Keep provider support, token estimation, HTTP,
validation, retries and metering in the existing library.

## Ownership and seams

| Owner | Owns | Can change independently |
| --- | --- | --- |
| Application | Identity, entitlements, catalog, state projection, approved runtime profile, actual actions | Which topics a user can see and what to do with a result |
| Policy compiler | Strict source schema, linking, slot assignment, binding and diagnostics | Policy representation and normalization |
| Router scheduler | Which questions are ready and whether a deployment plan satisfies the contract | Eager, staged and budget-aware execution |
| Decision API | Typed questions, prepared input, provider capabilities, physical plan, transport and answer evidence | Wire formats, model catalogs and codecs |
| Resolver | Local predicates, uncertainty, arbitration and explanation | Selection rules and calibration |
| Evaluation tooling | Fixtures, compatibility checks, trace comparison and measured promotion criteria | Datasets, metrics and release thresholds |

These are responsibilities. Two pure modules and a small effectful composition
can implement the first router. No separate process, service endpoint, queue
or persistent store is required.

## Suggested signatures

The names below are proposed TypeScript signatures. Domain types stand for
immutable values decoded from schemas. `BoundPolicy` carries a service-free
input codec and the authorized projection.

```ts
import type { Array, Effect, Result } from "effect"
import type { Engine } from "@decisions/api"

declare const compilePolicy: (
  policy: RoutingPolicy
) => Result.Result<CompiledPolicy, Array.NonEmptyReadonlyArray<PolicyIssue>>

declare const bindPolicy: (
  policy: CompiledPolicy,
  snapshot: AuthorizedSnapshot
) => Result.Result<BoundPolicy, BindingError>

declare const resolveRoute: (
  policy: BoundPolicy,
  observations: ObservationTable
) => RoutingOutcome

declare const route: (
  policy: BoundPolicy,
  limits: InvocationLimits
) => Effect.Effect<RoutingOutcome, RoutingFailure, Engine.Engine>
```

An application can compose `compilePolicy` once at activation, then bind and
route per request. Pass data explicitly. Use `Context.Service` and `Layer` for
capabilities such as a catalog reader, with the host supplying the platform.
A static catalog is a value. A remote catalog needs a capability. Keep I/O
outside compilation and resolution.

Use `Schema.Struct` and tagged unions with strict decoding. Accumulate author
diagnostics with source pointers. Use branded IDs for question, node and
target references. Dynamic JSON cannot promise compile-time literal unions
of target names. Match targets against the host registry at bind time.

Wrap the effectful entry point in `Effect.fn("Router.route")`. Use
`Effect.fromResult` at the boundary, `Effect.gen` for value dependencies,
`Match` for exhaustive outcomes and `Effect.catchTags` for expected failures.
[Decision.make](../../../packages/api/src/domain/Decision.ts) can throw a
`DefinitionError` on invalid definitions. Validate dynamic data first and
isolate the constructor with `Effect.try` at the adapter boundary. Map that
known error to a coded diagnostic. Preserve unexpected defects as defects.

## One logical decision, one physical call, at most one attempt

The host supplies a pinned provider profile and delivery constraints. Policy
data can request stricter limits but cannot relax host restrictions.

1. **Check admission** against authorization, projection, residency, egress,
   model and spend before sending. A local decision or an eligible replay
   needs zero calls. A model-backed `single` decision requires all questions
   to be constructible now under one disclosure policy.
2. **Prepare the decision** with `Decision.make` in `independent` mode, then
   `Decision.prepare` on the projected state. Exclude answers from prior
   branches unless explicitly part of the new input. Use `wireIds: "neutral"`
   to substitute positional wire IDs when internal names are sensitive.
   This leaves prompts, labels and state visible to the provider.
3. **Plan with `engine.plan(prepared)`** on the same configured engine
   that will execute. For keyless inspection use `Planner.plan` with the same
   snapshot, exact capability declaration, model, lowerings and ID policy.
   The execution plan remains authoritative.
4. **Require one call** with the complete ordered list of unique
   bound question IDs. Check allowed transformations, bytes, estimated
   context and any stricter application ceiling. Reject an unknown grouping,
   an unresolved dependency, a split plan, a missing ID or an unapproved
   lowering before transport. Report what did not fit. Do not silently drop
   branches, truncate context or switch providers.
5. **Execute the checked plan.** Pass the same preparation and plan to
   `engine.execute`. Set provider `retry.times` to zero, omit fallback and
   apply `Budget.limit({ attempts: 1, within: deadline })` with a configured
   duration. Capture attempts on both tracks via `Ledger.captureExit` and
   propagate failure, interruption and defects. Count attempted calls, even
   when a response was lost.
6. **Resolve the route** from per-question status and evidence returned by
   [the engine](../../../packages/api/src/runtime/Engine.ts). An unused
   malformed child need not invalidate a valid sibling. Recheck access
   before acting on the selected target.

The engine replans and checks the deployment and fingerprint. Treat the
provider configuration and catalog as immutable for this invocation. The
fingerprint alone cannot enforce the number of sends. When an HTTP layer or
gateway retries or follows redirects independently, an engine attempt can
cause additional network requests. Disable these behaviors for a strict
deployment and verify the actual egress boundary. The guarantee here ends at
the configured client. There is no exactly-once billing guarantee.

An invocation ID belongs to the host. A retried HTTP request, a resumed
session or a second agent turn can invoke the router again. Bind that ID to
the scope and input, reject mismatched reuse and retain an unknown spend
outcome after an ambiguous failure. `Budget.limit` bounds attempts and time.
The application owns any currency cap and reservation.

## Schedules worth comparing

| Mode | Dispatch | Benefit | Cost or limitation |
| --- | --- | --- | --- |
| `single` | All permitted independent slots in one call, or decline | One request on the critical path | Speculative work on branches later ignored |
| Partitioned | Same fixed slots, several size-bounded calls | Large catalogs with the same inputs | Shared state repeated, grouped failures and higher spend |
| Staged | Ask each active frontier, reuse prior observations | Fewer unused tests, can consume new information | Serial latency and earlier branch mistakes |
| Beam | Keep a bounded set of plausible paths at each depth | Recover from an uncertain early choice | Additional work and a separate ranking policy |

Only `single` is proposed for the first implementation. Partitioning a fixed
set can preserve the local result for identical observations. A staged plan
can also preserve it if it requests every observation that can still affect
the outcome. Beam pruning is approximate. Specify its own evaluation target.

For example, consider the [shipment policy](01-worked-policy.md). A simple
staged evaluator asks `shipment` first. On a hit it needs `repeat`, `trace`
and `uncertain` to settle the next sibling group. If `retry` wins, its child
already has the `uncertain` answer. That path needs two calls even though
there are three levels. A root miss saves three questions. The single-call
version always asks four and saves one round trip on the matched path.

For later schedules, group ready questions by authorized input, projection,
model profile and disclosure restrictions. Execute under a shared attempt
budget with bounded concurrency. Cancel unneeded work. A request to change
strategy requires explicit policy permission and should appear in the trace.

## Existing constraints

- [Grouping](../../../packages/api/src/planning/Planner.ts) distinguishes
  independent questions from questions that may see each other. `joint`
  changes semantics. A joint-only deployment can isolate independent
  questions by splitting them when explicitly allowed. That fails the strict
  multi-question contract.
- [Batching](../../../packages/api/src/planning/BatchCalls.ts) may split a
  large independent set. An oversized shared state can fail even with a
  single question. Check the
  [snapshot](../../../packages/api/src/providers/typesafe/deployment.ts)
  and its warnings instead of encoding a universal question count.
- [The offline probe](06-offline-probe.md) demonstrates the check using the
  existing API. A future planner option such as `maxCalls` could centralize
  the physical limit. Whether it belongs there is a review question.
