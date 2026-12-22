/**
 * Check one answer against criteria the application supplies. Pure and total:
 * the application decides what each outcome leads to.
 *
 * @since 1.0.0
 */
import { Option } from "effect"
import type * as Answer from "../domain/Answer.ts"
import * as Evidence from "../domain/Evidence.ts"
import type * as Question from "../domain/Question.ts"
import type { ChoiceCriteria } from "./ChoiceCriteria.ts"
import type { ProbabilityBand } from "./ProbabilityBand.ts"

/**
 * The provider put more mass than allowed on "the input cannot answer this".
 * The other probabilities assume that it can, so they say little.
 *
 * @since 1.0.0
 */
export type UndeterminedMass = { readonly _tag: "UndeterminedMass"; readonly mass: number; readonly limit: number }

/** Why a choice fell short, with the measured value and the limit it missed. @since 1.0.0 */
export type ChoiceUncertaintyReason =
  | { readonly _tag: "MissingDistribution" }
  | UndeterminedMass
  | { readonly _tag: "BelowMinProbability"; readonly probability: number; readonly required: number }
  | { readonly _tag: "BelowMinMargin"; readonly margin: number; readonly required: number }
  | { readonly _tag: "AboveMaxEntropy"; readonly entropyBits: number; readonly limit: number }

/** Why a yes/no answer fell short. @since 1.0.0 */
export type BooleanUncertaintyReason =
  | UndeterminedMass
  | { readonly _tag: "InsideIndecisionBand"; readonly probability: number; readonly band: ProbabilityBand }

/** @since 1.0.0 */
export type UncertaintyReason = ChoiceUncertaintyReason | BooleanUncertaintyReason

type Unanswered = Answer.Abstained | Answer.Refused | Answer.Invalid

/**
 * What the check found. Every case keeps the original answer.
 * - `Certain`: the criteria passed. It does not say that the provider's
 *   probabilities are calibrated.
 * - `Uncertain`: answered, but the evidence falls short for `reason`.
 * - `Unanswered`: abstained, refused or invalid; see `answer.status`.
 *
 * @since 1.0.0
 */
export type Discerned<A extends Answer.Any, V, R extends { readonly _tag: string } = UncertaintyReason> =
  | { readonly _tag: "Certain"; readonly value: V; readonly answer: Exclude<A, Unanswered> }
  | { readonly _tag: "Uncertain"; readonly reason: R; readonly answer: Exclude<A, Unanswered> }
  | { readonly _tag: "Unanswered"; readonly answer: Unanswered }

type ChoiceAnswer<L extends string> = Answer.Of<Question.ChoiceQuestion<L>>
type BooleanAnswer = Answer.Of<Question.BooleanQuestion>

/** The first reason not to trust a label, or `undefined` when every configured check passes. */
const choiceDoubt = <L extends string>(
  label: L,
  evidence: Evidence.FiniteDistribution<L> | Evidence.LabelOnly,
  { maxEntropyBits, maxUndetermined, minMargin, minProbability }: ChoiceCriteria
): ChoiceUncertaintyReason | undefined => {
  if (evidence.kind === "label-only") return { _tag: "MissingDistribution" }
  const vague = undeterminedMass(evidence, maxUndetermined)
  if (vague !== undefined) return vague
  const probability = evidence.probabilities[label]
  if (minProbability !== undefined && probability < minProbability) return { _tag: "BelowMinProbability", probability, required: minProbability }
  const margin = Evidence.margin(evidence)
  if (minMargin !== undefined && margin < minMargin) return { _tag: "BelowMinMargin", margin, required: minMargin }
  const entropyBits = Evidence.entropy(evidence)
  if (maxEntropyBits !== undefined && entropyBits > maxEntropyBits) return { _tag: "AboveMaxEntropy", entropyBits, limit: maxEntropyBits }
  return undefined
}

const undeterminedMass = ({ undetermined: mass }: Evidence.FiniteDistribution<string>, limit: number): UndeterminedMass | undefined =>
  mass !== undefined && mass > limit ? { _tag: "UndeterminedMass", mass, limit } : undefined

/**
 * Check a choice: the probability of the chosen label, its margin and the
 * entropy, in that order; the first check that fails is the reason. A label
 * without a distribution is `Uncertain`, whatever confidence the provider
 * reports. With only `minProbability` a tie can pass; add `minMargin` to
 * rule that out.
 *
 * @example
 * Match.valueTags(Discern.discernChoiceAnswer(answers.tool, criteria), {
 *   Certain: ({ value }) => run(value),
 *   Uncertain: ({ reason }) => clarify(reason._tag),
 *   Unanswered: ({ answer }) => clarify(answer.status)
 * })
 *
 * @since 1.0.0
 */
export const discernChoiceAnswer = <L extends string>(
  answer: ChoiceAnswer<L>,
  criteria: ChoiceCriteria
): Discerned<ChoiceAnswer<L>, L, ChoiceUncertaintyReason> => {
  if (answer.status !== "answered") return { _tag: "Unanswered", answer }
  const reason = choiceDoubt(answer.value, answer.evidence, criteria)
  return reason === undefined ? { _tag: "Certain", value: answer.value, answer } : { _tag: "Uncertain", reason, answer }
}

/**
 * Turn P(true) into true, false or uncertain by a {@link ProbabilityBand}.
 *
 * `Certain(false)` is a decided no: its answer still holds the probability,
 * such as 0.1, in `answer.value`.
 *
 * @example
 * Discern.discernBooleanAnswer(answers.urgent, band)
 *
 * @since 1.0.0
 */
export const discernBooleanAnswer = (
  answer: BooleanAnswer,
  band: ProbabilityBand
): Discerned<BooleanAnswer, boolean, BooleanUncertaintyReason> => {
  if (answer.status !== "answered") return { _tag: "Unanswered", answer }
  const { evidence, value: probability } = answer
  const vague = undeterminedMass(evidence, band.maxUndetermined)
  if (vague !== undefined) return { _tag: "Uncertain", reason: vague, answer }
  if (probability < band.lower) return { _tag: "Certain", value: false, answer }
  if (probability >= band.upper) return { _tag: "Certain", value: true, answer }
  return { _tag: "Uncertain", reason: { _tag: "InsideIndecisionBand", probability, band }, answer }
}

/**
 * The value of a `Certain` result, and none for anything else. A decided no is
 * `Some(false)`. Use it when every doubt is handled alike, or to combine
 * checks with `Option.all`; match on the result when the reason matters.
 *
 * @example
 * Option.all({
 *   tool: Discern.certainValue(Discern.discernChoiceAnswer(answers.tool, criteria)),
 *   urgent: Discern.certainValue(Discern.discernBooleanAnswer(answers.urgent, band))
 * })
 *
 * @since 1.0.0
 */
export const certainValue = <V>(discerned: Discerned<Answer.Any, V>): Option.Option<V> =>
  discerned._tag === "Certain" ? Option.some(discerned.value) : Option.none()
