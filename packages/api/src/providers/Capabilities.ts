/**
 * Static, JSON-serializable capabilities keyed by exact provider + model.
 * Catalogs are application-owned values: extend or override them at runtime,
 * then pass the catalog to a provider or the pure planner.
 * @since 0.1.0
 */
import { Array as Arr, Option, Predicate, Result, Schema } from "effect"
import * as Deployment from "./deployments.ts"
import * as Identity from "../domain/Identity.ts"
import * as Wire from "../wire/Wire.ts"
import type { Catalog, Declaration, Overrides, Values } from "./capability-types.ts"
import { CapabilityValues, Features, Verification } from "./snapshot-schema.ts"

export type { Catalog, Declaration, Overrides, Values }
export type { Feature, Support } from "./deployment.ts"

/** Runtime schema for declarations supplied as metadata. @since 0.1.0 */
export const DeclarationSchema = Schema.Struct({
  provider: Schema.NonEmptyString,
  model: Schema.NonEmptyString,
  version: Schema.NonEmptyString,
  capabilities: CapabilityValues,
  features: Features,
  sources: Schema.Array(Schema.String),
  verification: Verification
})

/** Runtime schema for a static or application-supplied catalog. @since 0.1.0 */
export const CatalogSchema = Schema.Array(DeclarationSchema)

/** Validate unknown metadata; rejects unknown fields and invalid bounds. @since 0.1.0 */
export const decode = Schema.decodeUnknownResult(CatalogSchema, { onExcessProperty: "error" })

const decodeOne = Schema.decodeUnknownResult(DeclarationSchema, { onExcessProperty: "error" })
const accepted = new WeakMap<object, ReturnType<typeof decodeOne>>()

/** Validate one declaration, including those constructed in code. Accepted ones are remembered by identity. @since 0.1.0 */
export const check = (input: unknown): ReturnType<typeof decodeOne> => {
  const known = Predicate.isObject(input) ? accepted.get(input) : undefined
  if (known !== undefined) return known
  const result = decodeOne(input)
  if (Predicate.isObject(input) && Result.isSuccess(result)) accepted.set(input, result)
  return result
}

/**
 * Explicitly declare a model using a deployment's capabilities as a starting
 * point. Calling this for a new model is an application-owned assertion.
 * @since 0.1.0
 */
export const declare = (d: Deployment.Snapshot, model = d.defaultModel): Declaration => ({
  provider: d.provider,
  model,
  version: d.version,
  capabilities: {
    grouping: d.grouping,
    groupingSource: d.groupingSource,
    primitives: d.primitives,
    structuredDescriptions: d.structuredDescriptions,
    structuredState: d.structuredState,
    booleanCriteria: d.booleanCriteria,
    limits: d.limits,
    tolerance: d.tolerance,
    toleranceSource: d.toleranceSource,
    retryableStatuses: d.retryableStatuses
  },
  features: {},
  sources: d.sources,
  verification: d.verification
})

/** Exact lookup; no wildcard, cross-provider or implicit alias fallback. @since 0.1.0 */
export const get = (catalog: Catalog, provider: string, model: string): Declaration | undefined =>
  Option.getOrUndefined(Arr.findLast(catalog, (entry) => entry.provider === provider && entry.model === model))

/**
 * Return a new catalog, updating one exact pair. Features merge by name;
 * each supplied feature replaces its previous metadata. Neither the original
 * catalog nor the static declarations are mutated. Version need not change:
 * execution identity includes the effective declaration's content hash.
 * Verification defaults to unknown for application-owned changes.
 * @since 0.1.0
 */
export const override = (catalog: Catalog, provider: string, model: string, patch: Overrides): Catalog => {
  const current = get(catalog, provider, model)
  if (current === undefined) throw new TypeError(`No capabilities declared for ${provider} + ${model}; add a Declaration first`)
  const entry: Declaration = {
    ...current,
    ...patch,
    provider,
    model,
    verification: patch.verification ?? "unknown",
    capabilities: {
      ...current.capabilities,
      ...patch.capabilities,
      limits: { ...current.capabilities.limits, ...patch.capabilities?.limits }
    },
    features: { ...current.features, ...patch.features }
  }
  return [...catalog.filter((d) => d.provider !== provider || d.model !== model), Result.getOrThrow(decodeOne(entry))]
}

/** A declaration with the features and extra primitives the record lists for the model. */
const declareListed = (d: Deployment.Snapshot, model: string): Declaration => {
  const base = declare(d, model)
  const { features = {}, primitives = d.primitives } = Deployment.modelFacts(d, model)
  return { ...base, features, capabilities: { ...base.capabilities, primitives } }
}

const samePair = (a: Declaration, b: Declaration): boolean => a.provider === b.provider && a.model === b.model

/**
 * Built-in static declarations, derived from the deployment catalogue. Aliases
 * have their own entries; overriding an alias does not override a pinned
 * model. Deployment-specific settings such as Jeff isolation still come from
 * the selected deployment unless overridden.
 * @since 0.1.0
 */
export const builtIn: Catalog = Arr.dedupeWith(
  Deployment.all.flatMap((d) =>
    Deployment.models(d).map((model) => ({
      ...declareListed(d, model),
      sources: [...d.sources, ...(d.featureSources ?? [])]
    }))
  ),
  samePair
)

/** Whether the built-in deployments of this provider serve the model, but only through another codec. */
const servedElsewhere = (d: Deployment.Snapshot, model: string): boolean => {
  const serving = Deployment.all.filter((other) => other.provider === d.provider && Deployment.models(other).includes(model))
  return serving.length > 0 && serving.every((other) => other.codec !== d.codec)
}

/**
 * Resolve an exact catalog entry, or the selected deployment's declared
 * default/aliases. An undeclared model stays unknown. Catalog entries take
 * precedence over deployment settings; no global registry is mutated. A model
 * that the provider serves only through another codec is refused, even when
 * `catalog` lists the pair: the entry describes the other endpoint.
 * @since 0.1.0
 */
export const resolve = (d: Deployment.Snapshot, model: string, catalog: Catalog = []): Declaration | undefined => {
  const own = Deployment.models(d).includes(model)
  if (!own && servedElsewhere(d, model)) return undefined
  return get(catalog, d.provider, model) ?? (own ? declareListed(d, model) : get(builtIn, d.provider, model))
}

const fingerprintCache = new WeakMap<Declaration, string>()

/** A content identity; object key order does not matter. @since 0.1.0 */
export const fingerprint = (d: Declaration): string => {
  const cached = fingerprintCache.get(d)
  if (cached !== undefined) return cached
  const value = `cap1:${Identity.sha256(Wire.canonical(d as unknown as Wire.Value))}`
  fingerprintCache.set(d, value)
  return value
}

/** Apply model capabilities while keeping deployment routing/auth. @since 0.1.0 */
export const apply = (d: Deployment.Snapshot, entry: Declaration): Deployment.Snapshot => {
  if (d.provider !== entry.provider) throw new TypeError(`Cannot apply ${entry.provider} capabilities to ${d.provider}`)
  return { ...d, ...entry.capabilities, sources: entry.sources, verification: entry.verification }
}
