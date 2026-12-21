/**
 * Versioned capability snapshots of provider deployments. A snapshot is plain
 * JSON data with its sources and verification status; unknown is never
 * treated as support.
 *
 * @since 0.1.0
 */
import { Array as Arr, Predicate } from "effect"
import * as Question from "../domain/Question.ts"
import type { JsonObject } from "../wire/Json.ts"
import type { CodecId } from "./snapshot-schema.ts"

/** @since 0.1.0 */
export type Verification = "documented" | "replay-tested" | "live-tested" | "unknown"

/** How a limit is known. @since 0.1.0 */
export type LimitEvidence = "exact" | "conservative-bound" | "estimate"

/** @since 0.1.0 */
export type Limit = { readonly value: number; readonly evidence: LimitEvidence; readonly note?: string } | "unknown"

/** @since 0.1.0 */
export type Codec = typeof CodecId.Type

/**
 * What wraps the codec's body on the wire. `cloudflare`: the v4 API envelope
 * `{ result, success, errors, messages }`; the transport unwraps `result` and
 * treats `success !== true` as a failure.
 *
 * @since 0.1.0
 */
export type Envelope = "none" | "cloudflare"

/**
 * How the API key is sent. `bearer`: `Authorization: Bearer <key>`;
 * `header`: the raw key in the named header. Either is omitted without a key.
 *
 * @since 0.1.0
 */
export type Auth = { readonly scheme: "bearer" } | { readonly scheme: "header"; readonly name: string }

/**
 * `independent`: questions in one call cannot see each other. `joint`: they
 * can, so independent questions need one call each.
 *
 * @since 0.1.0
 */
export type Grouping = "independent" | "joint" | "unknown"

/** @since 0.1.0 */
export interface Primitive {
  readonly kind: string
  readonly version: string
  readonly minOutcomes: number
  readonly maxOutcomes: Limit
}

export type Reasoning = "off" | "auto" | "on"

/** Unknown is distinct from unsupported. @since 0.1.0 */
export type Support = "supported" | "unsupported" | "unknown"

/**
 * Extensible feature metadata. Declaring provider support does not implement
 * an adapter. Missing feature names mean unknown, not unsupported.
 * @since 0.1.0
 */
export interface Feature {
  readonly support: Support
  readonly adapterSupport: Support
  readonly constraints?: JsonObject
}

/** What one model adds to its deployment. @since 0.5.0 */
export interface ModelFacts {
  readonly features?: Readonly<Record<string, Feature>>
  /** Primitives beyond the deployment's own. */
  readonly primitives?: ReadonlyArray<Primitive>
}

/** Names of the variables a provider preset reads. @since 0.5.0 */
export interface Environment {
  /** Prefix of the optional settings `Provider.fromConfig` reads. */
  readonly prefix: string
  /** Variables that may hold the key; the first one set wins. */
  readonly apiKey?: ReadonlyArray<string>
  /** Variable per `{name}` placeholder of the base URL. */
  readonly urlParams?: Readonly<Record<string, string>>
}

/** @since 0.1.0 */
export interface Snapshot {
  readonly _tag: "DeploymentSnapshot"
  /** Stable deployment id, e.g. `typesafe`. */
  readonly id: string
  readonly description?: string
  /** Snapshot date; a new snapshot is a new identity. */
  readonly version: string
  readonly provider: string
  readonly codec: Codec
  readonly envelope: Envelope
  readonly auth: Auth
  /** May contain `{name}` placeholders, filled from `Provider.urlParams`. */
  readonly baseUrl: string
  /** May contain `{model}`, replaced per call with the URL-encoded model. */
  readonly path: string
  readonly defaultModel: string
  readonly request?: { readonly longContext?: true; readonly reasoning?: Reasoning }
  readonly mayTruncateState?: true
  readonly pinnedModels?: ReadonlyArray<string>
  /** Known aliases and what they resolve to; `null` when the provider does not say. */
  readonly aliases: { readonly [alias: string]: string | null }
  readonly grouping: Grouping
  readonly groupingSource: Verification
  readonly primitives: ReadonlyArray<Primitive>
  /** Instructions and criteria may be JSON objects/arrays. */
  readonly structuredDescriptions: boolean
  /** State may be a JSON object/array. */
  readonly structuredState: boolean
  /** Boolean questions accept `true`/`false` criteria. */
  readonly booleanCriteria: boolean
  readonly limits: {
    readonly questionsPerCall: Limit
    readonly bodyBytes: Limit
    readonly requestTokens: Limit
    readonly questionTokens?: Limit
    readonly stateChars: Limit
  }
  /** Rounding tolerance for distribution mass, see `Validate`. */
  readonly tolerance: number
  readonly toleranceSource: "documented" | "assumed"
  /** Status codes the provider documents as transient. */
  readonly retryableStatuses: ReadonlyArray<number>
  readonly verification: Verification
  readonly sources: ReadonlyArray<string>
  /** Why a value is what it is, when the sources do not say. @since 0.5.0 */
  readonly notes?: ReadonlyArray<string>
  /** Features of every model served here. @since 0.5.0 */
  readonly features?: Readonly<Record<string, Feature>>
  /** Where `features` are documented, beyond `sources`. @since 0.5.0 */
  readonly featureSources?: ReadonlyArray<string>
  /** Facts that differ per pinned model. @since 0.5.0 */
  readonly models?: Readonly<Record<string, ModelFacts>>
  /** The opt-in that raises the context limits. @since 0.5.0 */
  readonly longContext?: {
    readonly headers: Readonly<Record<string, string>>
    readonly limits: { readonly requestTokens: Limit; readonly questionTokens: Limit }
  }
  readonly env?: Environment
  /** Timeout the provider recommends, when it is not the library default. @since 0.5.0 */
  readonly timeoutMillis?: number
}

/** `id@version`, used in identities and ledgers. @since 0.1.0 */
export const key = (d: Snapshot): string => `${d.id}@${d.version}`

/**
 * A copy with fields replaced, e.g. a local `baseUrl`. Change `version` too
 * when the capabilities themselves change.
 *
 * @since 0.1.0
 */
export const withOverrides = (d: Snapshot, overrides: Partial<Omit<Snapshot, "_tag">>): Snapshot => ({ ...d, ...overrides })
export { withOverrides as with }

/** The snapshot with its long-context opt-in turned on, when it has one. @since 0.5.0 */
export const withLongContext = (d: Snapshot): Snapshot =>
  d.longContext === undefined
    ? d
    : { ...d, request: { ...d.request, longContext: true }, limits: { ...d.limits, ...d.longContext.limits } }

/** Every model name declared for a deployment: default, pinned, aliases and their targets. @since 0.5.0 */
export const models = (d: Snapshot): ReadonlyArray<string> =>
  Arr.dedupe([
    d.defaultModel,
    ...(d.pinnedModels ?? []),
    ...Object.keys(d.aliases),
    ...Object.values(d.aliases).filter(Predicate.isNotNull)
  ])

/** The facts of one model, looked up through its alias. @since 0.5.0 */
export const modelFacts = (d: Snapshot, model: string): ModelFacts => {
  const own = d.models?.[d.aliases[model] ?? model]
  return {
    features: { ...d.features, ...own?.features },
    primitives: [...d.primitives, ...(own?.primitives ?? [])]
  }
}

/**
 * Problems that stop a question from being asked on a deployment; empty when
 * it fits. Unknown bounds do not fail here; the planner reports them.
 *
 * @since 0.1.0
 */
export const fits = (d: Snapshot, q: Question.Any): ReadonlyArray<string> => {
  const p = d.primitives.find((x) => x.kind === q.kind && x.version === q.version)
  if (p === undefined) return [`${d.id} does not support ${q.kind} v${q.version}`]
  const n = Question.outcomes(q).length
  const what = q.kind === "score" ? "levels" : "options"
  const { maxOutcomes: max, minOutcomes: min } = p
  return [
    ...(n < min ? [`${n} ${what}; ${d.id} needs at least ${min}`] : []),
    ...(max !== "unknown" && n > max.value ? [`${n} ${what}; ${d.id} accepts at most ${max.value} (${max.evidence})`] : [])
  ]
}
