/**
 * The engine's service contract: what it is asked, what it returns and how it
 * fails. `LiveEngine` and `LocalEngine` implement it.
 *
 * @since 0.5.0
 */
import { Context, type Effect, Reducer, Schema, Struct, Predicate } from "effect"
import type * as AiError from "effect/ai/AiError"
import type * as Decision from "../domain/Decision.ts"
import type * as Planner from "../planning/Planner.ts"
import type * as Provider from "../providers/core.ts"
import type * as Budget from "./Budget.ts"
import type * as Ledger from "./Ledger.ts"

/**
 * Answers for every question, with provenance.
 *
 * @since 0.1.0
 */
export interface DecisionResult<D extends Decision.Any = Decision.Any> {
  readonly _tag: "DecisionResult"
  readonly definition: D["name"]
  readonly fingerprint: string
  readonly deployment: string
  readonly model: string
  readonly answers: Decision.Answers<D>
  /** Summed over calls; `undefined` when any call did not report it. */
  readonly usage: { readonly inputTokens: number | undefined; readonly outputTokens: number | undefined }
  /** Every attempt this decision made, in order. */
  readonly attempts: ReadonlyArray<Ledger.Entry>
}

/**
 * `decideAll` needs every question answered; some were refused or invalid.
 *
 * @since 0.1.0
 */
export class DecisionIncomplete extends Schema.TaggedError<DecisionIncomplete>()("DecisionIncomplete", {
  definition: Schema.String,
  message: Schema.String,
  hint: Schema.String,
  problems: Schema.Array(Schema.Struct({
    questionId: Schema.String,
    status: Schema.Literals(["refused", "abstained", "error"]),
    detail: Schema.NullOr(Schema.String)
  })),
  result: Schema.declare((u: unknown): u is DecisionResult => Predicate.isTagged(u, "DecisionResult"))
}) {}

/** @since 0.1.0 */
export interface Service {
  readonly provider: Provider.Provider
  readonly plan: (prepared: Decision.Prepared) => Effect.Effect<Planner.DecisionPlan, Planner.PlanError>
  readonly execute: <D extends Decision.Any>(
    prepared: Decision.Prepared<D>,
    plan: Planner.DecisionPlan
  ) => Effect.Effect<DecisionResult<D>, AiError.AiError | Planner.PlanError | Budget.BudgetExhausted>
}

/**
 * @since 0.1.0
 */
export class Engine extends Context.Service<Engine, Service>()("@decisions/api/Engine") {}

const KnownSumReducer = Reducer.make<number | undefined>(
  (a, b) => (a === undefined || b === undefined ? undefined : a + b),
  0
)

/**
 * Monoid reducer summing token usage across calls; unknown (`undefined`) is
 * absorbing.
 *
 * @since 0.4.0
 */
export const UsageReducer: Reducer.Reducer<{
  readonly inputTokens: number | undefined
  readonly outputTokens: number | undefined
}> = Struct.makeReducer({
  inputTokens: KnownSumReducer,
  outputTokens: KnownSumReducer
})
