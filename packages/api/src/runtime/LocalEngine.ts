/**
 * The engine that answers offline from a function, with the real planner and
 * validator.
 *
 * @since 0.5.0
 */
import { Effect, Layer, Match, Predicate } from "effect"
import type * as AiError from "effect/ai/AiError"
import type * as Answer from "../domain/Answer.ts"
import type * as Decision from "../domain/Decision.ts"
import { releaseFrames } from "../domain/ErrorFrames.ts"
import * as Question from "../domain/Question.ts"
import type * as Validate from "../domain/Validate.ts"
import * as Planner from "../planning/Planner.ts"
import * as Provider from "../providers/core.ts"
import * as Deployment from "../providers/deployments.ts"
import * as Codec from "../wire/Codec.ts"
import type { Json } from "../wire/Json.ts"
import { settle } from "./Answers.ts"
import type * as Budget from "./Budget.ts"
import { type DecisionResult, Engine, type Service } from "./EngineService.ts"
import * as Ledger from "./Ledger.ts"

/**
 * What an offline engine answers for one question:
 * - a number: P(true) for a boolean;
 * - a string: a choice label (label-only evidence) or a score level (all
 *   mass on that level);
 * - `Distribution`: probabilities by outcome label, with the provider's own
 *   `confidence` if any;
 * - `Refused` or `Invalid`: a refusal or a per-question error;
 * - `undefined`: no answer (a per-question error, "no answer in the response").
 *
 * Every answer still goes through `Validate.answer`, as a provider's would.
 *
 * @since 0.2.0
 */
export type Canned =
  | number
  | string
  | {
    readonly _tag: "Distribution"
    readonly probabilities: Readonly<Record<string, number>>
    readonly confidence?: number | undefined
  }
  | { readonly _tag: "Refused"; readonly reason: string | null }
  | { readonly _tag: "Invalid"; readonly problem: string }

/**
 * What an offline engine is asked, once per question.
 *
 * @since 0.2.0
 */
export interface Ask {
  readonly definition: Decision.Any
  readonly questionId: string
  /** The question as posed: kind, instructions and outcomes in order. */
  readonly question: Question.Any
  /** The encoded input (JSON), as a provider would receive it. */
  readonly input: Json
}

/** @since 0.2.0 */
export interface LocalOptions {
  /** Deployment id, or a full snapshot. Default `"local"`. */
  readonly deployment?: string | Deployment.Snapshot | undefined
  /** Snapshot version when `deployment` is an id. Default `"local"`. */
  readonly version?: string | undefined
  /** Provider name on every origin. Default: the deployment id. */
  readonly provider?: string | undefined
  /** Model reported as requested and resolved. Default: the snapshot's default model. */
  readonly model?: string | undefined
  readonly answer: (ask: Ask) => Canned | undefined
  /** Usage the call reports, fixed or from the encoded input. Default unknown. */
  readonly usage?: DecisionResult["usage"] | ((input: Json) => DecisionResult["usage"]) | undefined
  /** Fail every call with this error, after recording the attempt. */
  readonly fail?: AiError.AiError | Budget.BudgetExhausted | undefined
}

/** An independent deployment that accepts everything structured and sends nothing. @internal */
export const offlineSnapshot = (id: string, version: string, model: string, source = "@decisions/api Engine.local"): Deployment.Snapshot =>
  Deployment.with(Deployment.typesafe, {
    id,
    version,
    provider: id,
    baseUrl: `${id}://`,
    defaultModel: model,
    aliases: {},
    retryableStatuses: [],
    verification: "unknown",
    sources: [source]
  })

const candidateFor = (q: Question.Any, c: number | string): Validate.Candidate => {
  if (typeof c === "number") return { probabilities: [["true", c], ["false", 1 - c]] }
  return q.kind === "score" ? { probabilities: Question.outcomes(q).map((o) => [o, o === c ? 1 : 0] as const) } : { label: c }
}

/** A canned answer in the form a codec decodes a provider's answer to. */
const decodedFrom = (q: Question.Any, c: Canned): Codec.DecodedAnswer => {
  const native = Codec.noNative
  if (typeof c !== "object") return Codec.DecodedAnswer.Candidate({ candidate: candidateFor(q, c), native })
  return Match.valueTags(c, {
    Distribution: ({ confidence, probabilities }) =>
      Codec.DecodedAnswer.Candidate({ candidate: { probabilities: Object.entries(probabilities) }, native: { ...native, confidence } }),
    Refused: ({ reason }) => Codec.DecodedAnswer.Refused({ reason, native }),
    Invalid: ({ problem }) => Codec.malformed(problem)
  })
}

const snapshotFor = ({ deployment = "local", model, version = "local" }: LocalOptions): Deployment.Snapshot => {
  if (typeof deployment === "string") return offlineSnapshot(deployment, version, model ?? "local")
  return model === undefined ? deployment : Deployment.with(deployment, { defaultModel: model })
}

const errorEntry = (error: AiError.AiError | Budget.BudgetExhausted): Ledger.Entry["error"] =>
  Match.valueTags(error, {
    AiError: (e) => ({ tag: e.reason._tag, message: e.message, retryable: e.isRetryable }),
    BudgetExhausted: (e) => ({ tag: e._tag, message: e.message, retryable: false })
  })

const unknownCounts: DecisionResult["usage"] = { inputTokens: undefined, outputTokens: undefined }

/**
 * An engine that answers offline from a function, with the real planner and
 * validator, its own deployment name and model, and nothing sent. For
 * simulations, demos and replays that must run without keys; tests can use
 * `FakeEngine` from `@decisions/api/testing`, which is built on it.
 *
 * @example
 * Engine.local({ deployment: "simulated", model: "simulated-0.1", answer: ({ question }) => question.kind === "boolean" ? 0.2 : undefined })
 *
 * @since 0.2.0
 */
export const makeLocal = (options: LocalOptions): Service => {
  const snapshot = snapshotFor(options)
  const provider = Provider.make(snapshot, { allow: ["stringify-state", "stringify-description", "split-for-isolation"] })
  const { fail } = options

  const plan = (prepared: Decision.Prepared) =>
    Effect.fromResult(Planner.plan(prepared, snapshot, { model: provider.model, allow: provider.allow })).pipe(releaseFrames)

  const usageOf = (input: Json): DecisionResult["usage"] =>
    Predicate.isFunction(options.usage) ? options.usage(input) : options.usage ?? unknownCounts

  const execute = <D extends Decision.Any>(prepared: Decision.Prepared<D>, p: Planner.DecisionPlan) =>
    Effect.gen(function*() {
      const { definition, input } = prepared
      const callId = p.calls[0]!.callId
      const usage = usageOf(input)
      const entry: Ledger.Entry = {
        callId,
        attempt: 1,
        deployment: p.deployment,
        model: p.model,
        fingerprint: p.fingerprint,
        questionIds: p.calls.flatMap((c) => c.questionIds),
        outcome: fail === undefined ? "ok" : "failed",
        status: null,
        requestId: null,
        durationMillis: 0,
        error: fail === undefined ? null : errorEntry(fail),
        usage: fail === undefined && options.usage !== undefined ? { ...usage, totalTokens: undefined, fields: {} } : null
      }
      yield* (yield* Ledger.Ledger).record(entry)
      if (fail !== undefined) return yield* Effect.fail(fail)
      const answerTo = (questionId: string, question: Question.Any): Answer.Any => {
        const canned = options.answer({ definition, questionId, question, input })
        return settle(question, canned === undefined ? undefined : decodedFrom(question, canned), {
          questionId,
          callId,
          attempt: 1,
          provider: options.provider ?? snapshot.provider,
          deployment: p.deployment,
          requestedModel: p.model,
          resolvedModel: options.model ?? null,
          lowerings: []
        }, snapshot.tolerance)
      }
      return {
        _tag: "DecisionResult",
        definition: definition.name,
        fingerprint: p.fingerprint,
        deployment: p.deployment,
        model: p.model,
        answers: Object.fromEntries(definition.questions.map(([id, q]) => [id, answerTo(id, q)])) as Decision.Answers<D>,
        usage,
        attempts: [entry]
      } satisfies DecisionResult<D>
    })
  return Engine.of({ provider, plan, execute })
}

/**
 * {@link makeLocal} as a layer.
 *
 * @since 0.2.0
 */
export const local = (options: LocalOptions): Layer.Layer<Engine> => Layer.succeed(Engine, makeLocal(options))
