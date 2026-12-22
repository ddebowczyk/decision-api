# Discern contracts

These declarations match the
[implementation](../../../packages/api/src/discern/index.ts) and use
[the public API](../../../packages/api/src/index.ts). Read the TypeScript
blocks together as one module.

## Decode criteria once

Decode configuration at startup, before evaluating any answer. Bad criteria
are a configuration failure. Valid criteria can still yield an uncertain
answer.

```ts
import type { Brand, Cause, Option, Result } from "effect"
import type { Answer, Q } from "@decisions/api"

export type ChoiceCriteria = Brand.Branded<{
  readonly minProbability?: number
  readonly minMargin?: number
  readonly maxEntropyBits?: number
  readonly maxUndetermined: number
}, "ChoiceCriteria">

export type ProbabilityBand = Brand.Branded<{
  readonly lower: number
  readonly upper: number
  readonly maxUndetermined: number
}, "ProbabilityBand">

export interface DiscernCriteriaError extends Cause.YieldableError {
  readonly _tag: "DiscernCriteriaError"
  readonly criteria: "ChoiceCriteria" | "ProbabilityBand"
  readonly message: string
  readonly hint: string
}

export declare const decodeChoiceCriteria: (
  raw: unknown
) => Result.Result<ChoiceCriteria, DiscernCriteriaError>
export declare const decodeProbabilityBand: (
  raw: unknown
) => Result.Result<ProbabilityBand, DiscernCriteriaError>
```

| Field | Valid values |
| --- | --- |
| `minProbability`, `minMargin`, `maxUndetermined` | Finite, in [0, 1] |
| `lower`, `upper` for probability bands | Finite, in [0, 1] |
| `maxEntropyBits` | Finite, zero or more |

- Each decoder identifies its own criteria in failures. Extend the error
  only when adding the [score candidate](04-later-candidates.md#score-band).
- `ChoiceCriteria` needs at least one of probability, margin or entropy. A
  caller that accepts any label can use `Answer.isAnswered`.
- `ProbabilityBand` needs `lower <= upper`. Equal bounds give a single
  cutoff with no review range, which is what 15 of the 16 boolean cookbooks
  use.
- `maxUndetermined` is always required. RESPAN reports a small mass even on
  clear answers, so an implicit zero would make them all uncertain without
  saying why. Write `0` to accept none.
- Decode with `errors: "all"` and `onExcessProperty: "error"`, so one
  attempt reports every mistake and a misspelled key cannot disable a check.
- Implement the error with `Schema.TaggedError`. Give it `message` and
  `hint` like the [other library errors](../../../packages/api/src/runtime/Errors.ts),
  so `Errors.explain` works unchanged. Register its tag there as
  `misconfigured`, release its stack frames with `withoutFrames`, and add
  its failure to the
  [frame tests](../../../packages/api/test/runtime/ErrorFrames.test.ts).

## Check one answer

```ts
export type UndeterminedMass = {
  readonly _tag: "UndeterminedMass"
  readonly mass: number
  readonly limit: number
}

export type ChoiceUncertaintyReason =
  | { readonly _tag: "MissingDistribution" }
  | UndeterminedMass
  | { readonly _tag: "BelowMinProbability"
      readonly probability: number; readonly required: number }
  | { readonly _tag: "BelowMinMargin"
      readonly margin: number; readonly required: number }
  | { readonly _tag: "AboveMaxEntropy"
      readonly entropyBits: number; readonly limit: number }

export type BooleanUncertaintyReason =
  | UndeterminedMass
  | { readonly _tag: "InsideIndecisionBand"
      readonly probability: number; readonly band: ProbabilityBand }

export type UncertaintyReason = ChoiceUncertaintyReason | BooleanUncertaintyReason

type Unanswered = Answer.Abstained | Answer.Refused | Answer.Invalid
export type Discerned<
  A extends Answer.Any,
  V,
  R extends { readonly _tag: string } = UncertaintyReason
> =
  | { readonly _tag: "Certain"; readonly value: V
      readonly answer: Exclude<A, Unanswered> }
  | { readonly _tag: "Uncertain"; readonly reason: R
      readonly answer: Exclude<A, Unanswered> }
  | { readonly _tag: "Unanswered"; readonly answer: Unanswered }

type ChoiceAnswer<L extends string> = Answer.Of<Q.ChoiceQuestion<L>>
type BooleanAnswer = Answer.Of<Q.BooleanQuestion>

export declare function discernChoiceAnswer<L extends string>(
  answer: ChoiceAnswer<L>, criteria: ChoiceCriteria
): Discerned<ChoiceAnswer<L>, L, ChoiceUncertaintyReason>

export declare function discernBooleanAnswer(
  answer: BooleanAnswer, band: ProbabilityBand
): Discerned<BooleanAnswer, boolean, BooleanUncertaintyReason>

export declare function certainValue<V>(
  discerned: Discerned<Answer.Any, V>
): Option.Option<V>
```

`certainValue` keeps the value of `Certain` and drops the reason otherwise. It
serves callers that treat every doubt alike; the others match on the result.

Both functions are pure and total. They return the first result that applies,
in this order.

1. Any status other than `answered` yields `Unanswered`.
2. A label-only choice yields `Uncertain(MissingDistribution)`. Boolean
   answers require a distribution during
   [validation](../../../packages/api/src/domain/Validate.ts).
3. Mass above `maxUndetermined` yields `Uncertain(UndeterminedMass)`.
4. Apply the remaining checks for the question kind, in table order.

| Choice check | Result |
| --- | --- |
| Chosen label probability < `minProbability` | `BelowMinProbability` |
| Margin < `minMargin` | `BelowMinMargin` |
| Entropy > `maxEntropyBits` | `AboveMaxEntropy` |
| All configured checks pass | `Certain(label)` |

| Boolean check | Result |
| --- | --- |
| P(true) < `lower` | `Certain(false)` |
| P(true) >= `upper` | `Certain(true)` |
| Otherwise | `Uncertain(InsideIndecisionBand)` |

Details that are easy to get wrong:

- **Limits are inclusive.** A choice exactly at its minimum or maximum
  passes. Omitted checks are skipped.
- **Mass changes what a probability means.** Where
  [undetermined mass](../../../packages/api/src/domain/Evidence.ts) is
  reported, the other probabilities assume the question can be answered. A
  conditional 0.99 beside a mass of 0.9 says very little. When no mass is
  reported, skip step 3 and do not record a zero.
- **Test the returned label.** Use `d.probabilities[answer.value]`.
  Validation accepts a label slightly below the most probable one. The margin
  is between the top two outcomes and is zero for a tie. With only
  `minProbability` set, a tie can pass on the engine's chosen label.
- **Keep the answer by reference**, with its native fields, origin and
  corrections. A `Certain(false)` can carry an answer whose value is 0.1.
- **Engine failures never reach Discern.** They stay on the Effect failure
  channel.
