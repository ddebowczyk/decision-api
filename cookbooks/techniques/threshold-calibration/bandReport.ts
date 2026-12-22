/** Measure a probability band on labelled answers, and pick the band that decides most without missing the target. */
import { Array, Number, Option, Order, pipe } from "effect"
import * as Discern from "@decisions/api/discern"

export interface Observation {
  readonly answer: Parameters<typeof Discern.discernBooleanAnswer>[0]
  readonly expected: boolean
}

export interface BandReport {
  /** How many answers the band turned into a yes or a no. */
  readonly decided: number
  /** The share of all examples that was decided. */
  readonly coverage: number
  /** The share of decided examples that was right; none when nothing was decided. */
  readonly accuracy: Option.Option<number>
  /** Decided yes, expected no. */
  readonly falseAlarms: number
  /** Decided no, expected yes. */
  readonly missed: number
}

export const reportBand = (observations: ReadonlyArray<Observation>, band: Discern.ProbabilityBand): BandReport => {
  const decisions = Array.getSomes(Array.map(observations, ({ answer, expected }) =>
    Option.map(Discern.certainValue(Discern.discernBooleanAnswer(answer, band)), (decided) => ({ decided, expected }))))
  const falseAlarms = Array.countBy(decisions, ({ decided, expected }) => decided && !expected)
  const missed = Array.countBy(decisions, ({ decided, expected }) => !decided && expected)
  return {
    decided: decisions.length,
    coverage: Option.getOrElse(Number.divide(decisions.length, observations.length), () => 0),
    accuracy: Number.divide(decisions.length - falseAlarms - missed, decisions.length),
    falseAlarms,
    missed
  }
}

export interface Candidate {
  readonly candidate: string
  readonly report: BandReport
}

const accuracyOf = ({ report }: Candidate): number => Option.getOrElse(report.accuracy, () => 0)

const byCoverageThenAccuracy = Order.combine(
  Order.mapInput(Order.Number, ({ report }: Candidate) => report.coverage),
  Order.mapInput(Order.Number, accuracyOf)
)

/** The highest coverage among the candidates that reach the target; none when no candidate does. */
export const selectBand = (candidates: ReadonlyArray<Candidate>, targetAccuracy: number): Option.Option<Candidate> =>
  pipe(
    candidates,
    Array.filter(({ report }) => Option.exists(report.accuracy, (accuracy) => accuracy >= targetAccuracy)),
    Array.sort(Order.flip(byCoverageThenAccuracy)),
    Array.head
  )
