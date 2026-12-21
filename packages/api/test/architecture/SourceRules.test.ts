import { assert, describe, it } from "@effect/vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import rules from "../fixtures/source-rules.json" with { type: "json" }

const root = join(import.meta.dirname, "../../src")
const files = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((path) => /\.(ts|json)$/.test(path))
  .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }))

/** Code only: examples in comments may name models. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "")
const sources = files.filter(({ path }) => path.endsWith(".ts")).map(({ path, text }) => ({ path, text: code(text) }))

describe("source rules (test/fixtures/source-rules.json)", () => {
  for (const { fix, name, pattern } of rules.forbidden) {
    it(`no ${name}: ${fix}`, () => {
      const found = sources.flatMap(({ path, text }) => [...text.matchAll(new RegExp(pattern, "g"))].map((m) => `${path}: ${m[0]}`))
      assert.deepStrictEqual(found, [])
    })
  }

  it(`every source and data file has at most ${rules.maxLines} lines`, () => {
    assert.deepStrictEqual(files.filter(({ text }) => text.split("\n").length > rules.maxLines).map(({ path }) => path), [])
  })
})
