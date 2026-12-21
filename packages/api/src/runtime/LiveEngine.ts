/**
 * The engine that calls a provider: one bounded HTTP attempt per planned call,
 * the only retry loop, and the ledger and metrics of every attempt.
 *
 * @since 0.5.0
 */
import {
  Array as Arr, Cause, Clock, Config, Duration, Effect, Exit, Layer, Metric, Option, Record, Redacted, Ref, Schedule
} from "effect"
import * as AiError from "effect/ai/AiError"
import type { HttpClient } from "effect/http"
import type * as Answer from "../domain/Answer.ts"
import type * as Decision from "../domain/Decision.ts"
import * as Planner from "../planning/Planner.ts"
import type * as Provider from "../providers/core.ts"
import * as Deployment from "../providers/deployment.ts"
import type * as Codec from "../wire/Codec.ts"
import { assembleAnswers } from "./Answers.ts"
import * as Budget from "./Budget.ts"
import { releaseFrames } from "../domain/ErrorFrames.ts"
import { type DecisionResult, Engine, UsageReducer } from "./EngineService.ts"
import * as Ledger from "./Ledger.ts"
import * as Metrics from "./Metrics.ts"
import * as Transport from "./Transport.ts"

interface Reply {
  readonly exchange: Transport.Exchange
  readonly decoded: Codec.Decoded
}

type CallError = AiError.AiError | Budget.BudgetExhausted

const credentialOf = ({ apiKey }: Provider.Provider): Effect.Effect<Redacted.Redacted<string> | undefined, Config.ConfigError> => {
  if (apiKey === undefined || Redacted.isRedacted(apiKey)) return Effect.succeed(apiKey)
  return apiKey
}

/** The deployment with its base URL placeholders filled in. */
const resolveDeployment = Effect.fnUntraced(function*({ deployment, urlParams }: Provider.Provider) {
  const params = yield* Effect.all(Record.map(urlParams, (value) => typeof value === "string" ? Effect.succeed(value) : value))
  const baseUrl = Record.reduce(params, deployment.baseUrl, (url, value, name) => url.replaceAll(`{${name}}`, encodeURIComponent(value)))
  return baseUrl === deployment.baseUrl ? deployment : Deployment.with(deployment, { baseUrl })
})

/** What went wrong in an attempt. A defect has no error of its own; it stays in the cause. */
const failureOf = (deployment: Deployment.Snapshot, cause: Cause.Cause<AiError.AiError>): Pick<Ledger.Entry, "status" | "requestId" | "error"> =>
  Option.match(Cause.findErrorOption(cause), {
    onSome: (error) => ({
      status: Transport.statusOf(error) ?? null,
      requestId: Transport.requestIdOf(error),
      error: { tag: error.reason._tag, message: error.message, retryable: Transport.isRetryable(deployment, error) }
    }),
    onNone: () => ({
      status: null,
      requestId: null,
      error: Cause.hasInterrupts(cause)
        ? { tag: "Interrupted", message: "stopped before the provider answered; it may still have processed the call", retryable: false }
        : null
    })
  })

const countWhenKnown = (counter: typeof Metrics.tokens, attributes: Readonly<Record<string, string>>, count: number | undefined) =>
  count === undefined ? Effect.void : Metric.update(Metric.withAttributes(counter, attributes), count)

/** Log lines and metrics of one finished attempt. */
const observe = Effect.fnUntraced(function*(entry: Ledger.Entry) {
  const attrs = { deployment: entry.deployment }
  yield* Metric.update(Metric.withAttributes(Metrics.calls, { ...attrs, outcome: entry.outcome }), 1)
  yield* Metric.update(Metric.withAttributes(Metrics.latency, attrs), entry.durationMillis)
  yield* countWhenKnown(Metrics.tokens, { ...attrs, kind: "input" }, entry.usage?.inputTokens)
  yield* countWhenKnown(Metrics.tokens, { ...attrs, kind: "output" }, entry.usage?.outputTokens)
  if (entry.outcome === "ok") return yield* Effect.logDebug("decision call ok")
  if (entry.error?.tag === "Interrupted") return yield* Effect.logDebug("decision call interrupted")
  yield* Effect.logWarning("decision call failed", entry.error?.message ?? "defect")
})

const stalePlan = (definition: string, deployment: string, requested: Planner.DecisionPlan) =>
  new Planner.PlanError({
    definition,
    deployment,
    reason: "stale-plan",
    message: `${definition}: plan ${requested.fingerprint} was made for ${requested.deployment} or another input`,
    hint: "Plan again with this engine and this prepared input"
  })

/**
 * Exponential and jittered from `retry.base`, capped at `retry.max`; a longer
 * `Retry-After` wins. A delay that would pass the deadline stops with
 * `BudgetExhausted`.
 */
const retrySchedule = (retry: Provider.Retry, budget: Budget.Service) =>
  Schedule.exponential(retry.base).pipe(
    Schedule.jittered,
    Schedule.modifyDelay(({ duration, input }: Schedule.Metadata<Duration.Duration, CallError>) =>
      Effect.gen(function*() {
        const after = input._tag === "AiError" ? input.retryAfter ?? Duration.zero : Duration.zero
        const delay = Duration.max(Duration.min(duration, retry.max), after)
        const delayMillis = Duration.toMillis(delay)
        const remaining = yield* budget.remainingMillis
        if (remaining !== undefined && delayMillis > remaining) {
          return yield* new Budget.BudgetExhausted({
            kind: "deadline",
            message: `next retry in ${delayMillis} ms would pass the deadline (${Math.max(0, remaining)} ms left)`,
            hint: "Raise Budget.limit({ within }), or accept the provider failure in lastError",
            lastError: input
          })
        }
        yield* Effect.logDebug("decision call retry scheduled").pipe(Effect.annotateLogs({ delayMillis }))
        return delay
      })
    )
  )

/**
 * Build the engine service for a provider. Reads the provider's credential
 * and URL parameters from `Config` once.
 *
 * @since 0.1.0
 */
export const make = Effect.fnUntraced(function*(provider: Provider.Provider) {
  const http = yield* Effect.context<HttpClient.HttpClient>()
  const apiKey = yield* credentialOf(provider)
  const deployment = yield* resolveDeployment(provider)
  const key = Deployment.key(deployment)
  const codec = Planner.codecFor(deployment)

  /** What each plan of this engine was made from, so that running it need not plan again. */
  const madeFrom = new WeakMap<Planner.DecisionPlan, Decision.Prepared>()

  const plan = (prepared: Decision.Prepared) =>
    Effect.fromResult(Planner.plan(prepared, deployment, {
      model: provider.model,
      allow: provider.allow,
      capabilities: [provider.capabilities],
      wireIds: provider.wireIds
    })).pipe(Effect.tap((made) => Effect.sync(() => madeFrom.set(made, prepared))), releaseFrames)

  const send = Effect.fnUntraced(function*(call: Planner.Call) {
    const exchange = yield* Transport.send(deployment, call, { apiKey, headers: provider.headers, timeout: provider.timeout })
    const decoded = yield* Effect.fromResult(codec.decode(call.spec, exchange.body)).pipe(
      Effect.mapError(({ message }) =>
        AiError.make({ module: deployment.provider, method: "decide", reason: new AiError.InvalidOutputError({ description: message }) }))
    )
    return { exchange, decoded } satisfies Reply
  }, Effect.provide(http))

  /** One attempt of one call. However it ends, interruption included, it is recorded. */
  const attempt = (p: Planner.DecisionPlan, call: Planner.Call, n: number) =>
    Effect.gen(function*() {
      const ledger = yield* Ledger.Ledger
      yield* (yield* Budget.Budget).reserveAttempt
      const started = yield* Clock.currentTimeMillis
      const record = Effect.fnUntraced(function*(exit: Exit.Exit<Reply, AiError.AiError>) {
        const entry: Ledger.Entry = {
          callId: call.callId,
          attempt: n,
          deployment: key,
          model: p.model,
          fingerprint: p.fingerprint,
          questionIds: call.questionIds,
          durationMillis: (yield* Clock.currentTimeMillis) - started,
          ...Exit.match(exit, {
            onSuccess: ({ decoded, exchange }) =>
              ({ outcome: "ok", status: exchange.status, requestId: exchange.requestId, error: null, usage: decoded.usage }) as const,
            onFailure: (cause) => ({ outcome: "failed", ...failureOf(deployment, cause), usage: null }) as const
          })
        }
        yield* ledger.record(entry)
        yield* observe(entry)
      })
      const { decoded } = yield* send(call).pipe(Effect.onExit(record))
      return { call, decoded, attempt: n }
    }).pipe(
      Effect.annotateLogs({ attempt: n }),
      Effect.withSpan("Engine.call", { attributes: { "decision.call": call.callId, "decision.attempt": n, "decision.deployment": key } })
    )

  /** The only retry loop: failures the deployment documents as transient, up to `retry.times`. */
  const withRetry = (p: Planner.DecisionPlan) => (call: Planner.Call) =>
    Effect.gen(function*() {
      const budget = yield* Budget.Budget
      const attempts = yield* Ref.make(0)
      return yield* Ref.updateAndGet(attempts, (n) => n + 1).pipe(
        Effect.flatMap((n) => attempt(p, call, n)),
        Effect.retry({
          schedule: retrySchedule(provider.retry, budget),
          times: provider.retry.times,
          while: (e: CallError) => e._tag === "AiError" && Transport.isRetryable(deployment, e)
        })
      )
    }).pipe(Effect.annotateLogs({ callId: call.callId }))

  const execute = <D extends Decision.Any>(prepared: Decision.Prepared<D>, requested: Planner.DecisionPlan) =>
    Effect.gen(function*() {
      const definition = prepared.definition.name
      const p = madeFrom.get(requested) === prepared ? requested : yield* plan(prepared).pipe(
        Effect.filterOrFail(
          (expected) => requested.deployment === key && requested.fingerprint === expected.fingerprint,
          () => stalePlan(definition, key, requested)
        ),
        Effect.mapError(() => stalePlan(definition, key, requested))
      )
      yield* Effect.annotateCurrentSpan("decision.calls", p.calls.length)
      const [results, attempts] = yield* Ledger.capture(
        Effect.forEach(p.calls, withRetry(p), { concurrency: provider.concurrency })
      )
      const answers = assembleAnswers(prepared.definition, p, deployment, results)
      const byStatus = Arr.groupBy(Object.values<Answer.Any>(answers), (a) => a.status)
      yield* Effect.forEach(Object.entries(byStatus), ([status, settled]) =>
        Metric.update(Metric.withAttributes(Metrics.answers, { deployment: key, status }), settled.length), { discard: true })
      yield* Effect.logDebug("decision executed")
      return {
        _tag: "DecisionResult",
        definition,
        fingerprint: p.fingerprint,
        deployment: key,
        model: p.model,
        answers,
        usage: UsageReducer.combineAll(results.map((r) => r.decoded.usage)),
        attempts
      } satisfies DecisionResult<D>
    }).pipe(
      Effect.annotateLogs({ decision: prepared.definition.name, deployment: key }),
      Effect.withSpan("Engine.execute", {
        attributes: { "decision.name": prepared.definition.name, "decision.deployment": key }
      }),
      releaseFrames
    )

  return Engine.of({ provider, plan, execute })
})

/**
 * A layer for one provider. Each call returns a new layer object, so a
 * fallback chain can provide several engines without one shadowing another.
 *
 * @example
 * const TypeSafe = Engine.layerFor(Provider.typesafe())
 *
 * @since 0.1.0
 */
export const layerFor = (provider: Provider.Provider): Layer.Layer<Engine, Config.ConfigError, HttpClient.HttpClient> =>
  Layer.effect(Engine, make(provider))

/**
 * `layerFor` with a provider that is itself built in Effect, such as
 * `Provider.fromConfig` or a deployment read with `Deployment.load`.
 *
 * @example
 * const Primary = Engine.layerConfig(Provider.fromConfig(Deployment.typesafe))
 *
 * @since 0.5.0
 */
export const layerConfig = <E, R>(
  provider: Effect.Effect<Provider.Provider, E, R>
): Layer.Layer<Engine, E | Config.ConfigError, R | HttpClient.HttpClient> => Layer.effect(Engine, Effect.flatMap(provider, make))
