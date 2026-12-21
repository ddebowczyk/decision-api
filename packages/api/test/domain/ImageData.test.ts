import { assert, describe, it } from "@effect/vitest"
import { Effect, Result, Schema } from "effect"
import { Decision, Q } from "../../src/index.ts"
import * as Image from "../../src/domain/Image.ts"

/** A 20 × 10 PNG header, one byte longer than needed so its base64 ends in `==`. */
const header = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 20, 0, 0, 0, 10, 0]
const canonical = Buffer.from(header).toString("base64")
const prepare = (dataBase64: string) => Image.prepare({ format: "png", dataBase64 })

describe("image data", () => {
  it("reads the size from canonical base64", () => {
    const { bytes, height, width } = Result.getOrThrow(prepare(canonical))
    assert.deepStrictEqual({ bytes, height, width }, { bytes: 25, height: 10, width: 20 })
  })

  // Equal images must have equal text: the text is hashed and sent as given.
  it.each([
    ["no padding", canonical.replace(/=+$/, "")],
    ["stray trailing bits", canonical.replace(/A==$/, "B==")],
    ["a line break inside", `${canonical.slice(0, 8)}\n${canonical.slice(8)}`],
    ["a line break at the end", `${canonical}\n`],
    ["characters outside the alphabet", `é${canonical.slice(1)}`]
  ])("refuses base64 with %s", (_, dataBase64) => {
    const problem = Result.getOrThrow(Result.flip(prepare(dataBase64)))
    assert.include(problem.message, "canonical padded base64")
  })

  for (
    const [what, image] of [
      ["an unsupported format", { format: "gif", dataBase64: canonical }],
      ["no data", { format: "png" }]
    ] as const
  ) {
    it.effect(`an untyped caller with ${what} gets a PreparationError, not a defect`, () =>
      Effect.gen(function*() {
        const definition = Decision.make("d", { revision: "1", input: Schema.String, questions: [["a", Q.boolean("Yes?")]] })
        const e = yield* Effect.flip(Decision.prepare(definition, "x", { images: [image as never] }))
        assert.strictEqual(e._tag, "PreparationError")
        assert.include(e.message, "invalid image input")
        assert.notInclude(e.message, canonical)
      }))
  }
})
