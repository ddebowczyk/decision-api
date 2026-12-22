/**
 * One shape for every failure, with what to do about it. Meant for logs,
 * agents and error pages.
 *
 * @since 0.1.0
 */
import { Option, Predicate, Record } from "effect"
import * as AiError from "effect/ai/AiError"
import aiHints from "../catalog/error-hints.json" with { type: "json" }
import * as Transport from "./Transport.ts"

/** @since 0.1.0 */
export interface Explanation {
  readonly tag: string
  readonly message: string
  readonly hint: string
  /** Whether trying the same thing again can help. */
  readonly retryable: boolean
}

const hints: Readonly<Record<string, string>> = aiHints

/** How to act on each `AiError` reason; the texts are in `catalog/error-hints.json`. */
const hintFor = (reason: string): string => Option.getOrElse(Record.get(hints, reason), () => "See the provider message")

const textField = (error: unknown, key: "_tag" | "message" | "hint" | "kind"): string | undefined => {
  const value = Predicate.hasProperty(error, key) ? error[key] : undefined
  return typeof value === "string" ? value : undefined
}

const BUG = "Unexpected failure; this is likely a bug"

/**
 * Explain any failure from this library or a provider.
 *
 * @example
 * Effect.catch(program, (e) => Effect.logError(Errors.explain(e)))
 *
 * @since 0.1.0
 */
export const explain = (error: unknown): Explanation => {
  if (AiError.isAiError(error)) {
    const { _tag } = error.reason
    return { tag: `AiError.${_tag}`, message: error.message, hint: hintFor(_tag), retryable: error.isRetryable }
  }
  const tag = textField(error, "_tag")
  const message = textField(error, "message") ?? String(error)
  if (tag !== undefined) return { tag, message, hint: textField(error, "hint") ?? "See the message", retryable: false }
  return { tag: error instanceof Error ? error.name : "Unknown", message, hint: BUG, retryable: false }
}

/**
 * What a failed decision call means for the caller:
 * - `unavailable`: a retryable provider failure (network, timeout, rate
 *   limit, 5xx, unusable response) that survived the engine's own retries.
 *   Try again later or fall back; nothing was decided.
 * - `exhausted`: `Budget.limit` ran out (`budget` says attempts or deadline).
 *   The caller's own bound, not the provider's verdict; never retried here.
 * - `rejected`: the request itself is wrong (a non-retryable provider
 *   failure such as a 4xx, a plan or preparation error). Retrying the same
 *   thing will not help.
 * - `misconfigured`: the engine could not be built or the definition is
 *   malformed (`ConfigError`, `ProviderError`, `DefinitionError`), or the
 *   criteria for an answer are (`DiscernCriteriaError`). Unknown values are
 *   `rejected`, not `misconfigured`.
 *
 * `source` says where it came from. `status` is the HTTP status when a
 * response arrived. `retryable` is true only for `unavailable`. Per-question
 * refusals and invalid answers are not failures: they are `Answer` values.
 *
 * @since 0.2.0
 */
export interface Classification {
  readonly kind: "unavailable" | "exhausted" | "rejected" | "misconfigured"
  readonly source: "provider" | "budget" | "plan" | "preparation" | "configuration" | "unknown"
  readonly tag: string
  readonly message: string
  readonly status: number | null
  readonly retryable: boolean
  /** For `exhausted`: which limit ran out. */
  readonly budget?: "attempts" | "deadline" | undefined
}

const misconfigured = { kind: "misconfigured", source: "configuration" } as const

const CAUSES: Readonly<Record<string, Pick<Classification, "kind" | "source">>> = {
  BudgetExhausted: { kind: "exhausted", source: "budget" },
  PlanError: { kind: "rejected", source: "plan" },
  PreparationError: { kind: "rejected", source: "preparation" },
  ConfigError: misconfigured,
  ProviderError: misconfigured,
  DefinitionError: misconfigured,
  DeploymentDataError: misconfigured,
  DiscernCriteriaError: misconfigured
}

/**
 * Classify any failure of `Engine.decide`, `Engine.execute`, a fallback chain
 * or building an engine layer. See {@link Classification}.
 *
 * @example
 * Engine.decide(Triage, input).pipe(Effect.mapError(Errors.classify))
 *
 * @since 0.2.0
 */
export const classify = (error: unknown): Classification => {
  const { message, retryable, tag } = explain(error)
  if (AiError.isAiError(error)) {
    return { kind: retryable ? "unavailable" : "rejected", source: "provider", tag, message, status: Transport.statusOf(error) ?? null, retryable }
  }
  const { kind, source } = Option.getOrElse(Record.get(CAUSES, tag), () => ({ kind: "rejected", source: "unknown" }) as const)
  return {
    kind,
    source,
    tag,
    message,
    status: null,
    retryable: false,
    ...(kind === "exhausted" ? { budget: textField(error, "kind") === "deadline" ? "deadline" : "attempts" } as const : {})
  }
}
