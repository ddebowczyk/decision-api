/**
 * V8 writes an error's `stack` text only when it is first read. Until then the
 * error holds its call frames, and through them everything those functions
 * hold: the input, the encoded request, whatever the caller closes over. Effect
 * records span call sites the same way and links them to a failure. A caller
 * that collects failures would keep every input that failed.
 */
import { Cause, Context, Effect, Option, Predicate } from "effect"
import type { StackFrame } from "effect/References"

/** Fields in which this library's errors, `AiError` included, carry another error. */
const CARRIERS = ["reason", "lastError", "cause"] as const

const writeStacks = (error: unknown, seen: Set<unknown>): void => {
  if (!Predicate.isObject(error) || seen.has(error)) return
  seen.add(error)
  if (error instanceof Error) void error.stack
  for (const field of CARRIERS) if (Predicate.hasProperty(error, field)) writeStacks(error[field], seen)
}

/** The same error, with its stack written as text and its call frames released, as for the errors it carries. */
export const withoutFrames = <E>(error: E): E => {
  writeStacks(error, new Set())
  return error
}

/** Write the call sites of the spans a failure passed through, innermost first. */
const writeCallSites = (frame: StackFrame | undefined): void => {
  for (let at = frame; at !== undefined; at = at.parent) at.stack()
}

const release = (reason: Cause.Reason<unknown>): void => {
  if (Cause.isFailReason(reason)) withoutFrames(reason.error)
  if (Cause.isDieReason(reason)) withoutFrames(reason.defect)
  writeCallSites(Option.getOrUndefined(Context.getOption(Cause.reasonAnnotations(reason), Cause.StackTrace)))
}

/** Let every failure of an effect be kept without the input behind it. */
export const releaseFrames = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.tapCause(self, (cause) => Effect.sync(() => cause.reasons.forEach(release)))
