/** Answers for the Discern tests, built by the real validation so that no impossible answer is tested. */
import { type Answer, type Q, Validate } from "../../../src/index.ts"

const about = {
  origin: {
    questionId: "q", callId: "c", attempt: 1, provider: "fake", deployment: "fake@test",
    requestedModel: "fake", resolvedModel: null, lowerings: []
  },
  // Never read by Discern: a provider's own confidence is not a probability.
  native: { confidence: 0.99, fields: {} }
}

export const unanswered: ReadonlyArray<Answer.Abstained | Answer.Refused | Answer.Invalid> = [
  { status: "abstained", reason: "not enough context", ...about },
  { status: "refused", reason: null, ...about },
  { status: "error", problem: "probabilities sum to 0.91", ...about }
]

export const answered = <Question extends Q.Any>(
  question: Question,
  candidate: Parameters<typeof Validate.answer>[1],
  tolerance: number
): Answer.Of<Question> => {
  const checked = Validate.answer(question, candidate, tolerance)
  if (checked._tag !== "Valid") throw new Error(`fixture is not a valid answer: ${checked.problem}`)
  const { corrections, evidence, value } = checked
  return { status: "answered", value, evidence, corrections, ...about } as unknown as Answer.Of<Question>
}
