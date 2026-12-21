/**
 * Every call attempt, successful or not. The default ledger discards entries;
 * `Ledger.capture` collects them for one effect.
 *
 * @since 0.1.0
 */
import { Chunk, Context, Effect, Ref } from "effect"
import type * as Codec from "../wire/Codec.ts"

/** @since 0.1.0 */
export interface Entry {
  readonly callId: string
  readonly attempt: number
  readonly deployment: string
  readonly model: string
  readonly fingerprint: string
  readonly questionIds: ReadonlyArray<string>
  readonly outcome: "ok" | "failed"
  /** HTTP status, `null` when no response arrived. */
  readonly status: number | null
  readonly requestId: string | null
  readonly durationMillis: number
  readonly error: { readonly tag: string; readonly message: string; readonly retryable: boolean } | null
  readonly usage: Codec.Usage | null
}

/** @since 0.1.0 */
export interface Service {
  readonly record: (entry: Entry) => Effect.Effect<void>
}

/**
 * The current ledger; discards entries by default.
 *
 * @since 0.1.0
 */
export const Ledger = Context.Reference<Service>("@decisions/api/Ledger", { defaultValue: () => ({ record: () => Effect.void }) })

/**
 * Run an effect with a fresh in-memory ledger and return its exit and
 * entries, on failure too. Entries are also forwarded to the outer ledger.
 * Every entry is kept until the effect ends: wrap one decision, not an endless
 * stream. For a stream, provide `Ledger` with a `record` that writes elsewhere.
 *
 * @since 0.1.0
 */
export const captureExit = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const outer = yield* Ledger
    const log = yield* Ref.make(Chunk.empty<Entry>())
    const exit = yield* self.pipe(
      Effect.provideService(Ledger, {
        record: (entry) => Ref.update(log, Chunk.append(entry)).pipe(Effect.andThen(outer.record(entry)))
      }),
      Effect.exit
    )
    const entries: ReadonlyArray<Entry> = Chunk.toReadonlyArray(yield* Ref.get(log))
    return { exit, entries }
  })

/**
 * Like `captureExit`, but fails as the effect does; the entries come with the
 * success.
 *
 * @since 0.1.0
 */
export const capture = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<[A, ReadonlyArray<Entry>], E, R> =>
  Effect.flatMap(captureExit(self), ({ entries, exit }) => Effect.map(exit, (a): [A, ReadonlyArray<Entry>] => [a, entries]))
