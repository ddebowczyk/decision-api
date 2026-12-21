import * as Question from "../../domain/Question.ts"
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type Json, type JsonObject } from "../../wire/Json.ts"

const { Abstained, Candidate } = Codec.DecodedAnswer

/** `[{ <key>, probability }]` as entries. */
const entriesBy = (rows: ReadonlyArray<Json>, key: string, outcomeOf: (value: string) => string = (value) => value) =>
  rows.map((row) => {
    const { [key]: outcome, probability } = isJsonObject(row) ? row : {}
    return [outcomeOf(String(outcome)), Codec.finiteOrUndefined(probability) ?? Number.NaN] as const
  })

/** One answer of Sage's native batch endpoint. */
export const decodeAnswer = (question: Question.Any, reply: JsonObject): Codec.DecodedAnswer => {
  const { kind, result } = reply
  const native = { ...Codec.noNative, fields: reply }
  const invalid = () => Codec.malformed(`invalid Sage ${question.kind} answer`, native)
  if (!isJsonObject(result)) return Codec.malformed("missing native decision result", native)
  const reported = { confidence: Codec.finiteOrUndefined(result["confidence"]), fields: reply }
  const probabilities = Array.isArray(result["probabilities"]) ? result["probabilities"] : undefined
  return Question.match<Codec.DecodedAnswer>(question, {
    boolean: () => {
      const { answer, probability } = result
      if (kind !== "yesno") return invalid()
      if (answer === null) return Abstained({ reason: "Sage returned no yes/no decision", native: reported })
      return (answer === "yes" || answer === "no") && Codec.finiteOrUndefined(probability) !== undefined
        ? Codec.probabilityOfTrue(probability, "probability", reported)
        : invalid()
    },
    choice: () => {
      const { abstained, chosen: label } = result
      if (kind !== "choice") return invalid()
      if (label === null || abstained === true) return Abstained({ reason: "Sage returned no choice", native: reported })
      if (typeof label !== "string") return invalid()
      return Candidate({
        candidate: { label, probabilities: probabilities === undefined || probabilities.length === 0 ? undefined : entriesBy(probabilities, "option") },
        native: reported
      })
    },
    score: ({ levels }) =>
      kind === "scale" && probabilities !== undefined
        ? Candidate({
          candidate: {
            probabilities: entriesBy(probabilities, "level", Codec.levelLabel(levels)),
            nativeScore: Codec.finiteOrUndefined(result["expectation"])
          },
          native: reported
        })
        : invalid(),
    other: invalid
  })
}
