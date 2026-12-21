/**
 * Per-primitive validation of what a codec decoded, before it becomes an answer.
 *
 * Distributions must cover every outcome exactly once with finite values in
 * [0, 1]. Mass within the dialect's tolerance of 1 is rescaled and the rescale
 * is recorded in `corrections`; anything further off invalidates the answer.
 * Score values are always recomputed from the accepted distribution.
 * Undetermined mass ("the input cannot answer this") counts towards the
 * total and is kept beside a distribution conditional on answerability.
 *
 * @since 0.1.0
 */
import { Option, Result } from "effect"
import runtime from "../catalog/runtime.json" with { type: "json" }
import * as Box from "./Box.ts"
import * as Evidence from "./Evidence.ts"
import * as Question from "./Question.ts"

/**
 * What a codec decoded for one question, in canonical terms. Probabilities
 * are keyed by outcome label (`"true"`/`"false"` for booleans).
 *
 * @since 0.1.0
 */
export interface Candidate {
  readonly box?: unknown
  readonly label?: string | undefined
  readonly probabilities?: ReadonlyArray<readonly [outcome: string, probability: number]> | undefined
  /** The provider's own score, kept only to report a disagreement. */
  readonly nativeScore?: number | undefined
  /**
   * Mass on "the input cannot answer this". The outcome probabilities plus
   * this mass must sum to 1; the accepted distribution is then conditional
   * on the question being answerable.
   */
  readonly undetermined?: number | undefined
}

/** @since 0.1.0 */
export interface Valid {
  readonly _tag: "Valid"
  readonly value: unknown
  readonly evidence: Evidence.Evidence
  readonly corrections: ReadonlyArray<string>
}

/** @since 0.1.0 */
export interface Invalid {
  readonly _tag: "Invalid"
  readonly problem: string
}

/** @since 0.1.0 */
export type Verdict = Valid | Invalid

/** Below this (float32 rounding), mass is treated as exactly 1: not rescaled, not a correction. */
const EXACT = runtime.validation.exactMass

interface Checked {
  readonly distribution: Evidence.FiniteDistribution<string>
  readonly corrections: ReadonlyArray<string>
}

/** An accepted value, or the problem with the answer. */
type Outcome = Result.Result<Omit<Valid, "_tag">, string>

const inUnitInterval = (p: number): boolean => Number.isFinite(p) && p >= 0 && p <= 1

const scaleInPlace = (outcomes: ReadonlyArray<string>, probabilities: Record<string, number>, sum: number): void => {
  for (const o of outcomes) probabilities[o] = probabilities[o]! / sum
}

const UNSEEN = -1

/** Every outcome exactly once, each in [0, 1]. Loops over one record: answers with thousands of outcomes are a hot path. */
const collect = (
  outcomes: ReadonlyArray<string>,
  given: ReadonlyArray<readonly [string, number]>
): Result.Result<{ readonly probabilities: Record<string, number>; readonly sum: number }, string> => {
  const probabilities: Record<string, number> = {}
  for (const o of outcomes) {
    // Assigning "__proto__" would set the prototype instead of adding the label.
    if (o === "__proto__") Object.defineProperty(probabilities, o, { value: UNSEEN, writable: true, enumerable: true, configurable: true })
    else probabilities[o] = UNSEEN
  }
  let sum = 0
  for (const [o, p] of given) {
    if (!Object.hasOwn(probabilities, o)) return Result.fail(`unknown outcome "${o}"`)
    if (probabilities[o] !== UNSEEN) return Result.fail(`outcome "${o}" given twice`)
    if (!inUnitInterval(p)) return Result.fail(`probability of "${o}" out of range: ${p}`)
    probabilities[o] = p
    sum += p
  }
  if (given.length === outcomes.length) return Result.succeed({ probabilities, sum })
  return Result.fail(`missing outcomes: ${outcomes.filter((o) => probabilities[o] === UNSEEN).join(", ")}`)
}

const checkDistribution = (
  outcomes: ReadonlyArray<string>,
  given: ReadonlyArray<readonly [string, number]>,
  tolerance: number,
  undetermined: number | undefined
): Result.Result<Checked, string> =>
  Result.flatMap(collect(outcomes, given), ({ probabilities, sum }) => {
    if (undetermined !== undefined && !inUnitInterval(undetermined)) return Result.fail(`undetermined mass out of range: ${undetermined}`)
    const total = sum + (undetermined ?? 0)
    const off = Math.abs(total - 1)
    if (off > tolerance) {
      return Result.fail(`probabilities sum to ${sum}${undetermined === undefined ? "" : ` with undetermined ${undetermined}`}, outside tolerance ${tolerance}`)
    }
    if (undetermined !== undefined && sum <= EXACT) return Result.fail(`cannot be determined from the input (undetermined ${undetermined})`)
    if (undetermined !== undefined || off > EXACT) scaleInPlace(outcomes, probabilities, sum)
    return Result.succeed({
      distribution: Evidence.finite(outcomes, probabilities, undetermined),
      corrections: off > EXACT ? [`renormalized: probabilities${undetermined === undefined ? "" : " and undetermined"} summed to ${total}`] : []
    })
  })

const labelOnly = (outcomes: ReadonlyArray<string>, label: string | undefined): Outcome => {
  if (label === undefined) return Result.fail("choice answer has no label and no distribution")
  return outcomes.includes(label)
    ? Result.succeed({ value: label, evidence: Evidence.labelOnly, corrections: [] })
    : Result.fail(`unknown label "${label}"`)
}

/** The given label when it is a most probable outcome, else the mode. */
const chosen = ({ corrections, distribution: evidence }: Checked, label: string | undefined, tolerance: number): Outcome => {
  const mode = Evidence.mode(evidence)
  const value = label ?? mode
  if (!Object.hasOwn(evidence.probabilities, value)) return Result.fail(`unknown label "${value}"`)
  return evidence.probabilities[value]! < evidence.probabilities[mode]! - tolerance
    ? Result.fail(`label "${value}" inconsistent with its distribution (mode is "${mode}")`)
    : Result.succeed({ value, evidence, corrections })
}

const rated = ({ corrections, distribution: evidence }: Checked, native: number | undefined, tolerance: number): Outcome => {
  const value = Evidence.expectedIndex(evidence)
  const disagrees = native !== undefined && Math.abs(native - value) > tolerance
  return Result.succeed({
    value,
    evidence,
    corrections: disagrees ? [...corrections, `native score ${native} replaced by recomputed ${value}`] : corrections
  })
}

const finiteAnswer = (q: Question.Any, c: Candidate, tolerance: number): Outcome => {
  const outcomes = Question.outcomes(q)
  if (c.probabilities === undefined) {
    return q.kind === "choice" ? labelOnly(outcomes, c.label) : Result.fail(`${q.kind} answer has no distribution`)
  }
  return Result.flatMap(checkDistribution(outcomes, c.probabilities, tolerance, c.undetermined), (checked) =>
    Question.match<Outcome>(q, {
      boolean: () => Result.succeed({ value: checked.distribution.probabilities["true"], evidence: checked.distribution, corrections: checked.corrections }),
      score: () => rated(checked, c.nativeScore, tolerance),
      choice: () => chosen(checked, c.label, tolerance),
      other: () => chosen(checked, c.label, tolerance)
    }))
}

const boxAnswer = (candidate: unknown): Outcome =>
  Option.match(Box.decode(candidate), {
    onNone: () => Result.fail("invalid bounding box"),
    onSome: (value) => Result.succeed({ value, evidence: Evidence.spatial, corrections: [] })
  })

/**
 * Validate one decoded answer against its question.
 *
 * - boolean: needs a distribution over `"true"`/`"false"`; value is P(true).
 * - choice: a distribution, a label, or both. The label must be known and,
 *   with a distribution, a most probable outcome (within tolerance). Without a
 *   label the value is the mode, ties to definition order. A label alone is
 *   label-only evidence.
 * - score: needs a distribution; value is the expected 0-based level index.
 *
 * @since 0.1.0
 */
export const answer = (q: Question.Any, c: Candidate, tolerance: number): Verdict =>
  Result.match(q.kind === "box" ? boxAnswer(c.box) : finiteAnswer(q, c, tolerance), {
    onFailure: (problem): Verdict => ({ _tag: "Invalid", problem }),
    onSuccess: (valid): Verdict => ({ _tag: "Valid", ...valid })
  })
