/**
 * Turns deployment records into snapshots: fill the shared defaults, resolve
 * `extends`, then decode strictly. Built-in and application-supplied records
 * take the same path.
 *
 * @since 0.5.0
 */
import { Array as Arr, Effect, FileSystem, Option, Result, Schema } from "effect"
import defaults from "../catalog/defaults.json" with { type: "json" }
import { records } from "../catalog/index.ts"
import { isJsonObject, type JsonObject } from "../wire/Json.ts"
import type { Snapshot } from "./deployment.ts"
import { SnapshotSchema } from "./snapshot-schema.ts"

/** A deployment record that cannot be used. @since 0.5.0 */
export class DeploymentDataError extends Schema.TaggedError<DeploymentDataError>()("DeploymentDataError", {
  record: Schema.String,
  message: Schema.String,
  hint: Schema.String
}) {}

const HINT = "Fix the record: see the files in src/catalog/deployments for the format"

type Lookup = (id: string) => Option.Option<unknown>

const findRecord: Lookup = (id) => Arr.findFirst(records, (r) => r.id === id)

const decodeSnapshot = Schema.decodeUnknownResult(SnapshotSchema, { onExcessProperty: "error" })
const parseJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

/** What tells two deployments apart; never taken from the extended record. */
const IDENTITY = ["id", "version"] as const

const recordName = (input: unknown): string => isJsonObject(input) && typeof input["id"] === "string" ? input["id"] : "<unnamed>"

/** Limits merge by name. Anything that is not an object is kept as given, for the schema to reject. */
const mergeLimits = (base: unknown, own: unknown): unknown =>
  own === undefined ? base : isJsonObject(own) && isJsonObject(base) ? { ...base, ...own } : own

/** `record` over its base record, or over the shared defaults. */
const complete = (record: JsonObject, lookup: Lookup): Result.Result<Readonly<Record<string, unknown>>, string> =>
  Result.gen(function*() {
    const { extends: parent, ...own } = record
    const base: Readonly<Record<string, unknown>> = parent === undefined
      ? defaults.snapshot
      : yield* Option.match(typeof parent === "string" ? lookup(parent) : Option.none(), {
        onNone: () => Result.fail(`extends an unknown deployment ${JSON.stringify(parent)}`),
        onSome: (found) => isJsonObject(found) ? complete(found, lookup) : Result.fail("extends a record that is not an object")
      })
    return { ...base, ...own, limits: mergeLimits(base["limits"], own["limits"]) }
  })

const decodeRecord = (input: unknown): Result.Result<Snapshot, DeploymentDataError> => {
  const record = recordName(input)
  return (isJsonObject(input) ? complete(input, findRecord) : Result.fail("expected an object")).pipe(
    Result.flatMap((full) => decodeSnapshot(full).pipe(Result.mapError((e) => e.message))),
    Result.mapError((message) => new DeploymentDataError({ record, message: `deployment ${record}: ${message}`, hint: HINT }))
  )
}

/**
 * Decode one deployment record from outside the library, such as parsed JSON.
 * `extends` may name a built-in deployment, but `id` and `version` must be the
 * record's own; other omitted fields take the shared
 * defaults (bearer auth, no envelope, unknown limits).
 *
 * @example
 * Deployment.decode({ id: "typesafe-eu", extends: "typesafe", version: "1", baseUrl: "https://eu.example.com" })
 *
 * @since 0.5.0
 */
export const decode = (input: unknown): Result.Result<Snapshot, DeploymentDataError> => {
  const inherited = isJsonObject(input) ? IDENTITY.filter((field) => input[field] === undefined) : []
  if (inherited.length === 0) return decodeRecord(input)
  const fields = inherited.map((field) => `"${field}"`).join(" and ")
  return Result.fail(new DeploymentDataError({
    record: recordName(input),
    message: `deployment ${recordName(input)}: needs its own ${fields}`,
    hint: "Set both: plans, ledgers and fingerprints tell deployments apart by id and version"
  }))
}

/**
 * Read one deployment record from a JSON file. The application provides the
 * `FileSystem`.
 *
 * @since 0.5.0
 */
export const load = Effect.fn("Deployment.load")(function*(path: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(path)
  const json = yield* Effect.fromResult(parseJson(text)).pipe(
    Effect.mapError((e) => new DeploymentDataError({ record: path, message: `${path}: ${e.message}`, hint: "The file must hold one JSON object" }))
  )
  return yield* Effect.fromResult(decode(json))
})

/** @internal A shipped record. A broken one is a defect in this package, found by any import. */
export const builtIn = (id: typeof records[number]["id"]): Snapshot =>
  Result.getOrThrow(Result.flatMap(
    Result.fromOption(findRecord(id), () => new DeploymentDataError({ record: id, message: `no record ${id}`, hint: HINT })),
    decodeRecord
  ))
