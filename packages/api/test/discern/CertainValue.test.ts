import { assert, describe, expectTypeOf, it } from "@effect/vitest"
import { Option, Result } from "effect"
import { Q } from "../../src/index.ts"
import * as Discern from "../../src/discern/index.ts"
import { answered, unanswered } from "../fixtures/discern/answers.ts"
import cases from "../fixtures/discern/certain-value-cases.json" with { type: "json" }

const criteria = Result.getOrThrow(Discern.decodeChoiceCriteria(cases.criteria))
const band = Result.getOrThrow(Discern.decodeProbabilityBand(cases.band))
const Team = Q.choice("Which team?", ["billing", "support"])

const team = (p: number) =>
  Discern.discernChoiceAnswer(answered(Team, { probabilities: [["billing", p], ["support", 1 - p]] }, cases.tolerance), criteria)
const urgent = (p: number) =>
  Discern.discernBooleanAnswer(answered(Q.boolean("Urgent?"), { probabilities: [["true", p], ["false", 1 - p]] }, cases.tolerance), band)

describe("certainValue", () => {
  it.each(cases.choices)("choice at $p gives $expected", ({ expected, p }) => {
    assert.deepStrictEqual<unknown>(Discern.certainValue(team(p)), Option.fromNullOr(expected))
  })

  it.each(cases.booleans)("P(true) = $p gives $expected: a decided no is a value", ({ expected, p }) => {
    assert.deepStrictEqual(Discern.certainValue(urgent(p)), Option.fromNullOr(expected))
  })

  it.each(unanswered)("$status gives none", (answer) => {
    assert.deepStrictEqual(Discern.certainValue(Discern.discernChoiceAnswer<"billing">(answer, criteria)), Option.none())
    assert.deepStrictEqual(Discern.certainValue(Discern.discernBooleanAnswer(answer, band)), Option.none())
  })

  it("keeps the value types, also when checks are combined", () => {
    const both = Option.all({ team: Discern.certainValue(team(1)), urgent: Discern.certainValue(urgent(0)) })
    expectTypeOf(both).toEqualTypeOf<Option.Option<{ team: "billing" | "support"; urgent: boolean }>>()
    assert.deepStrictEqual(both, Option.some({ team: "billing" as const, urgent: false }))
  })
})
