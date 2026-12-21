import { Match, Record } from "effect"
import type * as Answer from "../domain/Answer.ts"
import type * as Decision from "../domain/Decision.ts"
import type * as Question from "../domain/Question.ts"
import * as Validate from "../domain/Validate.ts"
import type * as Planner from "../planning/Planner.ts"
import type * as Deployment from "../providers/deployment.ts"
import * as Codec from "../wire/Codec.ts"

interface CallResult {
  readonly call: Planner.Call
  readonly decoded: Codec.Decoded
  readonly attempt: number
}

/** A decoded answer, validated, as the caller sees it. */
export const settle = (question: Question.Any, answer: Codec.DecodedAnswer | undefined, origin: Answer.Origin, tolerance: number): Answer.Any =>
  answer === undefined
    ? { status: "error", problem: "no answer in the response", origin, native: Codec.noNative }
    : Match.valueTags(answer, {
      Refused: (a): Answer.Any => ({ status: "refused", reason: a.reason, origin, native: a.native }),
      Abstained: (a): Answer.Any => ({ status: "abstained", reason: a.reason, origin, native: a.native }),
      Malformed: (a): Answer.Any => ({ status: "error", problem: a.problem, origin, native: a.native }),
      Candidate: (a): Answer.Any => {
        const verdict = Validate.answer(question, a.candidate, tolerance)
        return Match.valueTags(verdict, {
          Valid: (v): Answer.Any => ({ status: "answered", value: v.value, evidence: v.evidence, corrections: v.corrections, origin, native: a.native }),
          Invalid: (v): Answer.Any => ({ status: "error", problem: v.problem, origin, native: a.native })
        })
      }
    })

/** Names of the lowerings that touched a question; one without question ids applies to the state, so to all. */
const loweringNames = (lowerings: ReadonlyArray<Planner.AppliedLowering>) => {
  const applied = lowerings.map(({ name, questionIds }) => ({ name, ids: new Set(questionIds) }))
  return (id: string): ReadonlyArray<string> => applied.filter(({ ids }) => ids.size === 0 || ids.has(id)).map(({ name }) => name)
}

/** Every answer of every call under the caller's question ids. Linear in the number of questions. */
export const assembleAnswers = <D extends Decision.Any>(
  definition: D,
  plan: Planner.DecisionPlan,
  deployment: Deployment.Snapshot,
  results: ReadonlyArray<CallResult>
): Decision.Answers<D> => {
  const questions = new Map(definition.questions)
  const loweringsOf = loweringNames(plan.lowerings)
  const isAlias = Record.has(deployment.aliases, plan.model)
  const entries = results.flatMap(({ attempt, call, decoded }) =>
    call.questionIds.map((id, index) => {
      const origin: Answer.Origin = {
        questionId: id,
        callId: call.callId,
        attempt,
        provider: deployment.provider,
        deployment: plan.deployment,
        requestedModel: plan.model,
        resolvedModel: isAlias && decoded.reportedModel === plan.model ? null : decoded.reportedModel,
        ...(plan.request === undefined ? {} : { request: plan.request }),
        lowerings: loweringsOf(id)
      }
      return [id, settle(questions.get(id)!, decoded.answers.get(call.spec.questions[index]!.id), origin, deployment.tolerance)] as const
    })
  )
  // `fromEntries` keeps an id such as "__proto__" as an ordinary key.
  return Object.fromEntries(entries) as Decision.Answers<D>
}
