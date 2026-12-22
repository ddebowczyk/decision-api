import { assert, describe, expectTypeOf, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Q } from "../../src/index.ts"
import * as Discern from "../../src/discern/index.ts"
import { answered, unanswered } from "../fixtures/discern/answers.ts"
import booleans from "../fixtures/discern/boolean-cases.json" with { type: "json" }
import choices from "../fixtures/discern/choice-cases.json" with { type: "json" }
import * as Fixture from "../fixtures/wire.ts"

const criteria = (raw: unknown) => Result.getOrThrow(Discern.decodeChoiceCriteria(raw))
const band = (raw: unknown) => Result.getOrThrow(Discern.decodeProbabilityBand(raw))
const Pick = Q.choice("Which?", ["a", "b", "c", "d"])
const Yes = Q.boolean("Is it?")
const yes = (p: number, undetermined?: number) =>
  answered(Yes, {
    probabilities: [["true", p * (1 - (undetermined ?? 0))], ["false", (1 - p) * (1 - (undetermined ?? 0))]],
    ...(undetermined === undefined ? {} : { undetermined })
  }, choices.tolerance)

interface ChoiceCase {
  readonly p?: ReadonlyArray<number>
  readonly label?: string
  readonly undetermined?: number
  readonly criteria: unknown
  readonly expected: string | { readonly _tag: string }
}

describe("discernChoiceAnswer", () => {
  it.each(Object.entries<ChoiceCase>(choices.cases))("%s", (_, { criteria: raw, expected, p, ...rest }) => {
    const answer = answered(Pick, {
      ...rest,
      ...(p === undefined ? {} : { probabilities: choices.labels.map((label, i) => [label, p[i]!] as const) })
    }, choices.tolerance)
    const result = Discern.discernChoiceAnswer(answer, criteria(raw))
    assert.deepStrictEqual<unknown>(result, typeof expected === "string"
      ? { _tag: "Certain", value: expected, answer }
      : { _tag: "Uncertain", reason: expected, answer })
    assert.strictEqual<unknown>(result.answer, answer)
  })

  it.each(unanswered)("$status is Unanswered, whatever the criteria", (answer) => {
    const result = Discern.discernChoiceAnswer<"a">(answer, criteria({ minProbability: 0, maxUndetermined: 1 }))
    assert.deepStrictEqual(result, { _tag: "Unanswered", answer })
    assert.strictEqual(result.answer, answer)
  })
})

describe("discernBooleanAnswer", () => {
  interface BooleanCase {
    readonly band: string
    readonly p: number
    readonly undetermined?: number
    readonly expected: boolean | string
  }
  const bands: Readonly<Record<string, Discern.ProbabilityBand>> = { review: band(booleans.review), cutoff: band(booleans.cutoff) }

  it.each(Object.entries<BooleanCase>(booleans.cases))("%s", (_, { band: name, expected, p, undetermined }) => {
    const answer = yes(p, undetermined)
    const result = Discern.discernBooleanAnswer(answer, bands[name]!)
    assert.strictEqual<unknown>(result.answer, answer)
    assert.strictEqual<unknown>(result._tag === "Certain" ? result.value : result._tag === "Uncertain" ? result.reason._tag : result._tag, expected)
  })

  it("reports what it measured and the limit it missed", () => {
    const review = bands["review"]!
    const inside = yes(0.5)
    assert.deepStrictEqual<unknown>(Discern.discernBooleanAnswer(inside, review), {
      _tag: "Uncertain", reason: { _tag: "InsideIndecisionBand", probability: 0.5, band: review }, answer: inside
    })
    const vague = yes(1, 0.5)
    assert.deepStrictEqual<unknown>(Discern.discernBooleanAnswer(vague, review), {
      _tag: "Uncertain", reason: { _tag: "UndeterminedMass", mass: 0.5, limit: review.maxUndetermined }, answer: vague
    })
  })

  it.each(unanswered)("$status is Unanswered, whatever the band", (answer) => {
    const result = Discern.discernBooleanAnswer(answer, band({ lower: 0, upper: 0, maxUndetermined: 1 }))
    assert.deepStrictEqual(result, { _tag: "Unanswered", answer })
  })

  it("both documented RESPAN answers carry mass: uncertain at a limit of zero, decided at a small one", () => {
    const { results } = Fixture.json("respan-doc-200") as unknown as {
      readonly results: ReadonlyArray<{ readonly p_present: number; readonly p_absent: number; readonly p_not_observable: number }>
    }
    assert.isNotEmpty(results)
    for (const r of results) {
      const answer = answered(Yes, { probabilities: [["true", r.p_present], ["false", r.p_absent]], undetermined: r.p_not_observable }, choices.tolerance)
      assert.strictEqual(Discern.discernBooleanAnswer(answer, band(booleans.respan))._tag, "Uncertain")
      assert.strictEqual(Discern.discernBooleanAnswer(answer, band({ ...booleans.respan, maxUndetermined: booleans.respanLimit }))._tag, "Certain")
    }
  })

  const Unit = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
  it.prop("raising P(true) never moves the result towards false", [Unit, Unit, Unit, Unit], ([p1, p2, b1, b2]) => {
    const rank = (p: number): number => {
      const result = Discern.discernBooleanAnswer(yes(p), band({ lower: Math.min(b1, b2), upper: Math.max(b1, b2), maxUndetermined: 0 }))
      return result._tag === "Certain" ? (result.value ? 2 : 0) : 1
    }
    assert.isAtMost(rank(Math.min(p1, p2)), rank(Math.max(p1, p2)))
  })
})

describe("types", () => {
  it("keep the labels, and reject misuse", () => {
    const answer = answered(Pick, { label: "a" }, choices.tolerance)
    const limits = criteria({ minProbability: 0.8, maxUndetermined: 0 })
    const result = Discern.discernChoiceAnswer(answer, limits)
    expectTypeOf<Extract<typeof result, { _tag: "Certain" }>["value"]>().toEqualTypeOf<"a" | "b" | "c" | "d">()
    expectTypeOf<Extract<typeof result, { _tag: "Uncertain" }>["answer"]["status"]>().toEqualTypeOf<"answered">()
    expectTypeOf<Extract<typeof result, { _tag: "Uncertain" }>["reason"]>().toEqualTypeOf<Discern.ChoiceUncertaintyReason>()
    // @ts-expect-error raw configuration has to be decoded first
    Discern.discernChoiceAnswer(answer, { minProbability: 0.8, maxUndetermined: 0 })
    // @ts-expect-error a band is not choice criteria
    Discern.discernChoiceAnswer(answer, band(booleans.review))
    // @ts-expect-error a boolean answer has no labels
    Discern.discernChoiceAnswer(yes(1), limits)
    // @ts-expect-error an uncertain result has no value
    if (result._tag === "Uncertain") void result.value
    const answers = { tool: answer }
    // @ts-expect-error an unknown question has no answer
    void answers.tol
    assert.strictEqual(result._tag, "Uncertain")
  })
})
