import { assert, describe, it } from "@effect/vitest"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import expected from "../fixtures/offline-examples.json" with { type: "json" }

const directory = join(import.meta.dirname, "../../examples")

describe("offline examples run (test/fixtures/offline-examples.json)", () => {
  for (const [name, output] of Object.entries(expected)) {
    it(name, () => {
      assert.include(execFileSync(process.execPath, [join(directory, `${name}.ts`)], { encoding: "utf8", env: {} }), output)
    }, 20_000)
  }
})
