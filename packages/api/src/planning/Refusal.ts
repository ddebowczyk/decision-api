import { Result, Schema } from "effect"
import type { Problem } from "../wire/Codec.ts"

/** @since 0.1.0 */
export const PlanErrorReason = Schema.Literals([
  "unsupported",
  "joint-unsupported",
  "isolation-required",
  "unknown-grouping",
  "lowering-required",
  "too-large",
  "stale-plan",
  "provider-constraint"
])

/** @since 0.1.0 */
export type PlanErrorReason = typeof PlanErrorReason.Type

/** Why a planning step stopped. The planner adds the definition and deployment to make a `PlanError`. */
export interface Refusal extends Problem {
  readonly reason: PlanErrorReason
}

export const refuse = (reason: PlanErrorReason, problem: string, hint: string): Result.Result<never, Refusal> =>
  Result.fail({ reason, problem, hint })
