import type * as Deployment from "./deployment.ts"

/** Capabilities used by planning, validation and retry. @since 0.1.0 */
export type Values = Pick<Deployment.Snapshot,
  | "grouping" | "groupingSource" | "primitives" | "structuredDescriptions"
  | "structuredState" | "booleanCriteria" | "limits" | "tolerance"
  | "toleranceSource" | "retryableStatuses">

/** One exact pair, with provenance; plain JSON suitable for metadata. @since 0.1.0 */
export interface Declaration {
  readonly provider: string
  readonly model: string
  readonly version: string
  readonly capabilities: Values
  readonly features: Readonly<Record<string, Deployment.Feature>>
  readonly sources: ReadonlyArray<string>
  readonly verification: Deployment.Verification
}

/** Later entries override earlier entries for the same exact pair. @since 0.1.0 */
export type Catalog = ReadonlyArray<Declaration>

/** Limits merge by name; primitives replace the whole list. @since 0.1.0 */
export type Overrides = Partial<Pick<Declaration, "version" | "sources" | "verification" | "features">> & {
  readonly capabilities?: Partial<Omit<Values, "limits">> & { readonly limits?: Partial<Values["limits"]> }
}
