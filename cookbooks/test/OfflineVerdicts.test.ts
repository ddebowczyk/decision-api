/** Cookbooks whose verdicts guard an action print the verdicts in offline-verdicts.json. */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { test } from "node:test"
import cookbooks from "./offline-verdicts.json" with { type: "json" }

const root = join(import.meta.dirname, "..")

interface Expectation {
  /** The field that names a sample. */
  readonly key: string
  /** The field that holds its verdict; the whole row when omitted. */
  readonly verdict?: string
  readonly expected: Readonly<Record<string, unknown>>
}

for (const [path, { expected, key, verdict }] of Object.entries<Expectation>(cookbooks)) {
  test(path, () => {
    const stdout = execFileSync(process.execPath, [join(root, path, "index.ts")], { encoding: "utf8", env: {} })
    const rows = JSON.parse(stdout) as ReadonlyArray<Record<string, unknown>>
    assert.deepEqual(Object.fromEntries(rows.map(({ [key]: sample, ...rest }) => [sample, verdict === undefined ? rest : rest[verdict]])), expected)
  })
}
