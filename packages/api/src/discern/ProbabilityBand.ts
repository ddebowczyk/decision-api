import { Result, Schema } from "effect"
import { criteriaError, type DiscernCriteriaError, strict, UnitInterval } from "./DiscernCriteriaError.ts"

const ProbabilityBandSchema = Schema.Struct({ lower: UnitInterval, upper: UnitInterval, maxUndetermined: UnitInterval })
  .check(Schema.makeFilter(({ lower, upper }) => lower <= upper || "lower must not be above upper"))
  .pipe(Schema.brand("ProbabilityBand"))

/**
 * Splits P(true) in three: below `lower` is false, at or above `upper` is
 * true, and the rest is uncertain. So with distinct bounds a probability equal
 * to `lower` is uncertain. Equal bounds are a single cutoff with nothing in
 * between.
 *
 * @since 1.0.0
 */
export type ProbabilityBand = typeof ProbabilityBandSchema.Type

const decode = Schema.decodeUnknownResult(ProbabilityBandSchema, strict)
const HINT = "Set lower, upper and maxUndetermined, each 0 to 1, with lower at most upper; equal bounds are a single cutoff"

/**
 * Decode a band for `discernBooleanAnswer` from configuration, once at startup.
 *
 * @example
 * Discern.decodeProbabilityBand({ lower: 0.45, upper: 0.85, maxUndetermined: 0 })
 *
 * @since 1.0.0
 */
export const decodeProbabilityBand = (raw: unknown): Result.Result<ProbabilityBand, DiscernCriteriaError> =>
  Result.mapError(decode(raw), criteriaError("ProbabilityBand", HINT))
