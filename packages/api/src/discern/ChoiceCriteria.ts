import { Result, Schema } from "effect"
import { criteriaError, type DiscernCriteriaError, strict, UnitInterval } from "./DiscernCriteriaError.ts"

const ChoiceCriteriaSchema = Schema.Struct({
  minProbability: Schema.optionalKey(UnitInterval),
  minMargin: Schema.optionalKey(UnitInterval),
  maxEntropyBits: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  maxUndetermined: UnitInterval
}).check(Schema.makeFilter(({ maxEntropyBits, minMargin, minProbability }) =>
  [minProbability, minMargin, maxEntropyBits].some((limit) => limit !== undefined) ||
  "at least one of minProbability, minMargin and maxEntropyBits is required"
)).pipe(Schema.brand("ChoiceCriteria"))

/**
 * Limits a choice has to meet. Every limit is inclusive and an omitted one is
 * not checked. `maxUndetermined` is always given: write `0` to accept none.
 *
 * @since 1.0.0
 */
export type ChoiceCriteria = typeof ChoiceCriteriaSchema.Type

const decode = Schema.decodeUnknownResult(ChoiceCriteriaSchema, strict)
const HINT = "Set maxUndetermined and at least one of minProbability, minMargin (each 0 to 1) or maxEntropyBits (0 or more)"

/**
 * Decode criteria for `discernChoiceAnswer` from configuration, once at
 * startup. At least one evidence check is required: to accept any label, use
 * `Answer.isAnswered` instead.
 *
 * @example
 * Discern.decodeChoiceCriteria({ minProbability: 0.8, maxUndetermined: 0 })
 *
 * @since 1.0.0
 */
export const decodeChoiceCriteria = (raw: unknown): Result.Result<ChoiceCriteria, DiscernCriteriaError> =>
  Result.mapError(decode(raw), criteriaError("ChoiceCriteria", HINT))
