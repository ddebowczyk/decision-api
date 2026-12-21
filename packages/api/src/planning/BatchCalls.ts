import { Array as Arr, Result } from "effect"
import type * as Deployment from "../providers/deployment.ts"
import type * as Codec from "../wire/Codec.ts"
import { type CallSizes, callSizes } from "./CallSizes.ts"
import * as ContextLimits from "./ContextLimits.ts"
import type { Asked } from "./Lowerings.ts"
import { type Refusal, refuse } from "./Refusal.ts"

interface Options {
  readonly deployment: Deployment.Snapshot
  readonly codec: Codec.Codec
  readonly base: Omit<Codec.CallSpec, "questions">
  readonly headers: Readonly<Record<string, string>>
  readonly groups: ReadonlyArray<ReadonlyArray<Asked>>
  readonly splittable: boolean
}

/** Measured, not kept: each body repeats the state, so holding them all would multiply it by the number of calls. */
interface MeasuredCall {
  readonly questionIds: ReadonlyArray<string>
  readonly spec: Codec.CallSpec
  readonly bytes: number
  readonly context: ContextLimits.Check
  readonly headers?: Options["headers"]
}

const measure = ({ deployment, headers }: Options, sizes: CallSizes, entries: ReadonlyArray<Asked>): MeasuredCall => {
  const questions = entries.map(({ wire }) => wire)
  return {
    questionIds: entries.map(({ id }) => id),
    spec: { ...sizes.base, questions },
    bytes: sizes.body(questions),
    context: ContextLimits.check(deployment, sizes, questions),
    ...(Object.keys(headers).length === 0 ? {} : { headers })
  }
}

type Batch = Result.Result<ReadonlyArray<MeasuredCall>, Refusal>

/** Measure each group as one call, splitting independent groups until every call fits the limits. */
export const batchCalls = (options: Options): Batch => {
  const { bodyBytes, questionsPerCall } = options.deployment.limits
  const sizes = callSizes(options.codec, options.base)

  /** In order; the first group that cannot be sent is the refusal. */
  const placeAll = (groups: ReadonlyArray<ReadonlyArray<Asked>>): Batch => Result.map(Result.all(groups.map(place)), Arr.flatten)

  const place = (entries: ReadonlyArray<Asked>): Batch => {
    if (ContextLimits.exceeds(entries.length, questionsPerCall)) {
      return options.splittable
        ? placeAll(Arr.chunksOf(entries, questionsPerCall.value))
        : refuse("too-large", `${entries.length} questions in one atomic group; at most ${questionsPerCall.value}`, "Split the definition")
    }
    const call = measure(options, sizes, entries)
    const { problem: contextProblem, splittable: contextSplittable } = call.context
    const problem = contextProblem ?? (ContextLimits.exceeds(call.bytes, bodyBytes)
      ? `a call of ${call.bytes} bytes exceeds ${bodyBytes.value} (${bodyBytes.evidence})`
      : undefined)
    if (problem === undefined) return Result.succeed([call])
    const canSplit = options.splittable && entries.length > 1 && (contextProblem === undefined || contextSplittable === true)
    return canSplit
      ? placeAll(Arr.splitAt(entries, Math.ceil(entries.length / 2)))
      : refuse("too-large", problem, "Shorten the input or the question texts")
  }

  return placeAll(options.groups)
}
