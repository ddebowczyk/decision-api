/**
 * Provider response bodies built from plain values, for `ScriptedHttp`.
 *
 * @since 0.1.0
 */
import type * as Decision from "../domain/Decision.ts"
import type { JsonObject } from "../wire/Json.ts"
import * as Question from "../domain/Question.ts"

/**
 * A System One body: booleans as `noul`, choices with all mass on the label,
 * scores with all mass on the named level.
 *
 * @example
 * ScriptedHttp.layer([{ status: 200, body: Replies.systemOne(Triage, { refund: 0.9, team: "billing", urgency: "soon" }) }])
 *
 * @since 0.1.0
 */
export const systemOne = <D extends Decision.Any>(
  definition: D,
  values: Partial<{ readonly [E in D["questions"][number] as E[0]]: E[1] extends Question.BooleanQuestion ? number : string }>,
  model = "fake-1"
): JsonObject => {
  const given = values as Readonly<Record<string, number | string | undefined>>
  const answers = definition.questions.flatMap(([id, q]) => given[id] === undefined ? [] : [[id, replyTo(q, given[id])] as const])
  return { model, answers: Object.fromEntries(answers), usage: { input_tokens: 0, output_tokens: 0 } }
}

/** All the mass on one outcome, keyed as the provider does. */
const certain = (outcomes: ReadonlyArray<string>, chosen: number | string, keyOf: (outcome: string, index: number) => string): JsonObject =>
  Object.fromEntries(outcomes.map((o, i) => [keyOf(o, i), o === chosen ? 1 : 0]))

const replyTo = (q: Question.Any, value: number | string): JsonObject => {
  const outcomes = Question.outcomes(q)
  const score = (): JsonObject => ({
    type: "score",
    score: outcomes.indexOf(String(value)),
    probabilities: certain(outcomes, value, (_, i) => String(i))
  })
  return Question.match<JsonObject>(q, {
    boolean: () => ({ type: "noul", noul: value }),
    choice: () => ({ type: "choice", choice: value, probabilities: certain(outcomes, value, (o) => o) }),
    score,
    other: score
  })
}
