import { Iterable, Number } from "effect"
import runtime from "../catalog/runtime.json" with { type: "json" }
import type { Snapshot, Limit } from "../providers/deployment.ts"
import type { CallSpec } from "../wire/Codec.ts"
import { stringify } from "../wire/Wire.ts"
import type { CallSizes } from "./CallSizes.ts"

type Known = Exclude<Limit, "unknown">

/** Whether a known limit is exceeded; an unknown limit never is. */
export const exceeds = (actual: number, limit: Limit): limit is Known => limit !== "unknown" && actual > limit.value

export const stateProblem = (state: CallSpec["state"], limit: Limit): string | undefined => {
  if (limit === "unknown") return undefined
  const text = typeof state === "string" ? state : stringify(state)
  // UTF-16 length is never below the character count, so most states need no counting.
  if (text.length <= limit.value) return undefined
  const chars = Iterable.size(text)
  return exceeds(chars, limit) ? `state has ${chars} characters, exceeding the ${limit.value}-character limit` : undefined
}

export interface Check {
  readonly requestEstimate?: number
  readonly questionEstimate?: number
  readonly imageTokensUnknown?: boolean
  readonly problem?: string
  readonly splittable?: boolean
}

/**
 * Tokens estimated from the UTF-8 size of the encoded text-only request
 * (`sizing.bytesPerToken` in `catalog/runtime.json`). This is a sizing
 * heuristic. Provider tokenizers and server-side framing are unknown.
 */
export const check = (snapshot: Snapshot, sizes: CallSizes, questions: CallSpec["questions"]): Check => {
  const { requestTokens, questionTokens = "unknown" } = snapshot.limits
  if (requestTokens === "unknown" && questionTokens === "unknown") return {}
  const { images = [] } = sizes.base
  const text = images.length > 0 ? sizes.textOnly() : sizes
  const media = images.length > 0 ? sizes.codec.images?.estimateTokens?.(images) : 0
  const estimate = (size: number) => Math.ceil(size / runtime.sizing.bytesPerToken) + (media ?? 0)
  const requestEstimate = estimate(text.body(questions))
  const questionEstimate = questionTokens === "unknown" ? 0 : estimate(Number.ReducerMax.combineAll(questions.map((question) => text.body([question]))))
  const info: Check = {
    requestEstimate,
    ...(questionTokens === "unknown" ? {} : { questionEstimate }),
    ...(media === undefined ? { imageTokensUnknown: true } : {})
  }
  if (exceeds(questionEstimate, questionTokens)) {
    return { ...info, problem: `per-question context estimate ${questionEstimate} exceeds ${questionTokens.value} tokens` }
  }
  return exceeds(requestEstimate, requestTokens)
    ? { ...info, problem: `request context estimate ${requestEstimate} exceeds ${requestTokens.value} tokens`, splittable: true }
    : info
}
