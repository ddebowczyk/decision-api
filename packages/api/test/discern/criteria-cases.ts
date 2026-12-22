/** The same decoding rules for every criteria kind, from `test/fixtures/discern/criteria.json`. */
import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"
import { Errors } from "../../src/index.ts"
import type { DiscernCriteriaError } from "../../src/discern/index.ts"
import cases from "../fixtures/discern/criteria.json" with { type: "json" }

export const criteriaCases = <A>(kind: keyof typeof cases, decode: (raw: unknown) => Result.Result<A, DiscernCriteriaError>): void => {
  describe(`decode ${kind}`, () => {
    it.each(Object.entries(cases[kind].accepted))("accepts %s", (_, raw) => {
      assert.deepStrictEqual(Result.getOrThrow(decode(raw)), raw as A)
    })

    it.each(Object.entries(cases[kind].rejected))("rejects %s", (_, { mentions, raw }) => {
      const error = Result.getOrThrow(Result.flip(decode(raw)))
      assert.strictEqual(error.criteria, kind)
      for (const word of mentions) assert.include(error.message, word)
      const { hint, tag } = Errors.explain(error)
      assert.strictEqual(tag, "DiscernCriteriaError")
      assert.strictEqual(hint, error.hint)
      assert.isNotEmpty(hint)
      assert.strictEqual(Errors.classify(error).kind, "misconfigured")
    })

    it.each([NaN, Infinity, -Infinity])("rejects %s in every field", (value) => {
      for (const raw of Object.values(cases[kind].accepted)) {
        for (const field of Object.keys(raw)) assert.isTrue(Result.isFailure(decode({ ...raw, [field]: value })), field)
      }
    })
  })
}
