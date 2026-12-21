/**
 * Explicit limits on attempts and time for everything inside a scope: all
 * calls, retries and fallback steps share them. Without `Budget.limit` the
 * only bounds are each provider's retry count and timeout.
 *
 * @since 0.1.0
 */
import { Clock, Context, Duration, Effect, Option, Ref, Schema } from "effect"
import { releaseFrames } from "../domain/ErrorFrames.ts"

/**
 * The scope's budget ran out. Terminal: never retried, never a reason to fall
 * back. `lastError` is the failure that would have been retried.
 *
 * @since 0.1.0
 */
export class BudgetExhausted extends Schema.TaggedError<BudgetExhausted>()("BudgetExhausted", {
  kind: Schema.Literals(["attempts", "deadline"]),
  message: Schema.String,
  hint: Schema.String,
  lastError: Schema.Unknown
}) {}

/** @since 0.1.0 */
export interface Service {
  /** Take one attempt from the budget, or fail. */
  readonly reserveAttempt: Effect.Effect<void, BudgetExhausted>
  /** Milliseconds left before the deadline; `undefined` without one. */
  readonly remainingMillis: Effect.Effect<number | undefined>
}

/** The current budget; unlimited by default. @since 0.1.0 */
export const Budget = Context.Reference<Service>("@decisions/api/Budget", {
  defaultValue: () => ({ reserveAttempt: Effect.void, remainingMillis: Effect.succeed(undefined) })
})

/**
 * Bound everything in `self` to `attempts` call attempts in total and/or a
 * deadline `within` from now. Nested limits apply together.
 *
 * @example
 * Engine.decide(Triage, input).pipe(Budget.limit({ attempts: 4, within: "20 seconds" }))
 *
 * @since 0.1.0
 */
export const limit = (options: { readonly attempts?: number | undefined; readonly within?: Duration.Input | undefined }) =>
<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E | BudgetExhausted, R> =>
  Effect.gen(function*() {
    const outer = yield* Budget
    const now = yield* Clock.currentTimeMillis
    const used = yield* Ref.make(0)
    const { attempts = Number.POSITIVE_INFINITY } = options
    const within = Option.map(Option.fromUndefinedOr(options.within), Duration.fromInputUnsafe)
    const deadline = Option.map(within, (d) => now + Duration.toMillis(d))
    const inner: Service = {
      reserveAttempt: Effect.gen(function*() {
        const n = yield* Ref.updateAndGet(used, (x) => x + 1)
        if (n > attempts) {
          return yield* new BudgetExhausted({
            kind: "attempts",
            message: `attempt budget of ${attempts} used up`,
            hint: "Raise Budget.limit({ attempts }) or lower provider retry.times",
            lastError: undefined
          })
        }
        yield* outer.reserveAttempt
      }),
      remainingMillis: Effect.gen(function*() {
        const current = yield* Clock.currentTimeMillis
        const mine = Option.map(deadline, (at) => at - current)
        const theirs = Option.fromUndefinedOr(yield* outer.remainingMillis)
        return Option.getOrUndefined(Option.reduceCompact([mine, theirs], Option.none<number>(), (least, x) =>
          Option.some(Math.min(Option.getOrElse(least, () => x), x))))
      })
    }
    const run = Effect.provideService(self, Budget, inner)
    return yield* Option.match(within, {
      onNone: () => run,
      onSome: (duration) =>
        Effect.timeoutOrElse(run, {
          duration,
          orElse: () =>
            Effect.fail(
              new BudgetExhausted({
                kind: "deadline",
                message: `deadline of ${Duration.format(duration)} reached`,
                hint: "Raise Budget.limit({ within }) or lower provider timeout",
                lastError: undefined
              })
            )
        })
    })
  }).pipe(releaseFrames)
