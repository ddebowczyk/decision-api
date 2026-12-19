import type * as Deployment from "./deployment.ts"
import type { JsonObject } from "../wire/Json.ts"

/** Capabilities used by planning, validation and retry. @since 0.1.0 */
export type Values = Pick<Deployment.Snapshot,
  | "grouping" | "groupingSource" | "primitives" | "structuredDescriptions"
  | "structuredState" | "booleanCriteria" | "limits" | "tolerance"
  | "toleranceSource" | "retryableStatuses">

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

/** One exact pair, with provenance; plain JSON suitable for metadata. @since 0.1.0 */
export interface Declaration {
  readonly provider: string
  readonly model: string
  readonly version: string
  readonly capabilities: Values
  readonly features: Readonly<Record<string, Feature>>
  readonly sources: ReadonlyArray<string>
  readonly verification: Deployment.Verification
}

/** Later entries override earlier entries for the same exact pair. @since 0.1.0 */
export type Catalog = ReadonlyArray<Declaration>

/** Limits merge by name; primitives replace the whole list. @since 0.1.0 */
export type Overrides = Partial<Pick<Declaration, "version" | "sources" | "verification" | "features">> & {
  readonly capabilities?: Partial<Omit<Values, "limits">> & { readonly limits?: Partial<Values["limits"]> }
}
