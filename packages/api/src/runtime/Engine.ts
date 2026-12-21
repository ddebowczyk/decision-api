/**
 * The engine: one provider, planned and executed. Build it with
 * `Engine.layerFor(provider)`, which returns a new layer object on every
 * call so nested `Effect.provide` never reuses an engine built for another
 * provider (Effect v4 memoizes layers by identity).
 *
 * @since 0.1.0
 */
import { Array as Arr, Effect, Record } from "effect"
import type * as AiError from "effect/ai/AiError"
import type * as Answer from "../domain/Answer.ts"
import * as Decision from "../domain/Decision.ts"
import type * as Planner from "../planning/Planner.ts"
import type * as Budget from "./Budget.ts"
import { releaseFrames } from "../domain/ErrorFrames.ts"
import { DecisionIncomplete, type DecisionResult, Engine } from "./EngineService.ts"

export { DecisionIncomplete, type DecisionResult, Engine, type Service, UsageReducer } from "./EngineService.ts"
export { layerConfig, layerFor, make } from "./LiveEngine.ts"
export { type Ask, type Canned, local, type LocalOptions, makeLocal } from "./LocalEngine.ts"

/**
 * Prepare and plan without sending anything.
 *
 * @since 0.1.0
 */
export const plan = <D extends Decision.Any>(definition: D, input: Decision.Input<D>, options?: Decision.PrepareOptions) =>
  Effect.gen(function*() {
    const engine = yield* Engine
    const prepared = yield* Decision.prepare(definition, input, options)
    return yield* engine.plan(prepared)
  }).pipe(Effect.withSpan("Engine.plan", { attributes: { "decision.name": definition.name } }))

/**
 * Prepare, plan and execute. Refused and invalid answers are values in the
 * result; transport and envelope failures are `AiError`s.
 *
 * @example
 * const r = yield* Engine.decide(Triage, { subject: "Double charge", body: "Charged twice" })
 * if (r.answers.team.status === "answered") r.answers.team.value // "billing" | "technical"
 *
 * @since 0.1.0
 */
export const decide = <D extends Decision.Any>(
  definition: D,
  input: Decision.Input<D>,
  options?: Decision.PrepareOptions
): Effect.Effect<
  DecisionResult<D>,
  Decision.PreparationError | Planner.PlanError | AiError.AiError | Budget.BudgetExhausted,
  Engine | D["input"]["EncodingServices"]
> =>
  Effect.gen(function*() {
    const engine = yield* Engine
    const prepared = yield* Decision.prepare(definition, input, options)
    const p = yield* engine.plan(prepared)
    yield* Effect.annotateCurrentSpan({ "decision.fingerprint": p.fingerprint, "decision.deployment": p.deployment })
    return yield* engine.execute(prepared, p)
  }).pipe(Effect.withSpan("Engine.decide", { attributes: { "decision.name": definition.name } }))

type Problem = DecisionIncomplete["problems"][number]

const problemsOf = (answers: Readonly<Record<string, Answer.Any>>): ReadonlyArray<Problem> =>
  Record.toEntries(answers).flatMap(([questionId, a]) =>
    a.status === "answered" ? [] : [{ questionId, status: a.status, detail: a.status === "error" ? a.problem : a.reason }]
  )

/**
 * Like `decide`, but returns plain values and fails with `DecisionIncomplete`
 * unless every question was answered.
 *
 * @since 0.1.0
 */
export const decideAll = <D extends Decision.Any>(definition: D, input: Decision.Input<D>, options?: Decision.PrepareOptions) =>
  Effect.gen(function*() {
    const result = yield* decide(definition, input, options)
    const answers = result.answers
    const problems = problemsOf(answers)
    if (Arr.isReadonlyArrayNonEmpty(problems)) {
      return yield* new DecisionIncomplete({
        definition: definition.name,
        message: `${definition.name}: ${problems.map((p) => `${p.questionId} ${p.status}`).join(", ")}`,
        hint: "Use Engine.decide to handle refused and invalid answers per question, or add a fallback",
        problems,
        result
      })
    }
    return Record.map(answers, (a) => (a as Answer.Answered<unknown, never>).value) as Decision.Values<D>
  }).pipe(releaseFrames)
