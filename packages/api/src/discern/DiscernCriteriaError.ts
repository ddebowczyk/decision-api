import { Schema } from "effect"
import { withoutFrames } from "../domain/ErrorFrames.ts"

const CriteriaKind = Schema.Literals(["ChoiceCriteria", "ProbabilityBand"])

/**
 * The configured criteria are malformed. `criteria` says which kind was being
 * decoded; `message` lists every mistake found.
 *
 * @since 1.0.0
 */
export class DiscernCriteriaError extends Schema.TaggedError<DiscernCriteriaError>()("DiscernCriteriaError", {
  criteria: CriteriaKind,
  message: Schema.String,
  hint: Schema.String
}) {}

/** Turn a schema failure into the library's error, without its call frames. @internal */
export const criteriaError = (criteria: typeof CriteriaKind.Type, hint: string) => (issue: Schema.SchemaError): DiscernCriteriaError =>
  withoutFrames(new DiscernCriteriaError({ criteria, message: `${criteria}: ${issue.message}`, hint }))

/** Fractions of a whole: probabilities, margins and undetermined mass. @internal */
export const UnitInterval = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))

/** Report every mistake at once; a misspelled key must not silently disable a check. @internal */
export const strict = { errors: "all", onExcessProperty: "error" } as const
