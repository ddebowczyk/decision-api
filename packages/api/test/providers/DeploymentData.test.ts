import { assert, describe, it } from "@effect/vitest"
import { readFileSync } from "node:fs"
import { ConfigProvider, Duration, Effect, FileSystem, Layer, Redacted, Result } from "effect"
import { Capabilities, Deployment, Engine } from "../../src/index.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"
import { typesafeTriage } from "../fixtures/triage-replies.ts"

const eu = { id: "typesafe-eu", extends: "typesafe", version: "1", baseUrl: "https://eu.example.com", limits: { questionsPerCall: { value: 2, evidence: "exact" } } }
const minimal = {
  id: "acme",
  version: "1",
  provider: "acme",
  codec: "system-one",
  baseUrl: "https://acme.example.com",
  path: "/v1/systemone",
  defaultModel: "acme-1",
  grouping: "independent",
  groupingSource: "documented",
  primitives: Deployment.typesafe.primitives,
  structuredDescriptions: true,
  structuredState: true,
  booleanCriteria: true,
  retryableStatuses: [429],
  verification: "unknown",
  sources: ["test"]
}

const env = (vars: Record<string, string>) => Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: vars })))
const files = (contents: Record<string, string>) =>
  Effect.provide(FileSystem.layerNoop({ readFileString: (path) => Effect.succeed(contents[path] ?? "") }))

describe("deployment records from outside the library", () => {
  it("a record extends a built-in one; limits merge by name", () => {
    const d = Result.getOrThrow(Deployment.decode(eu))
    assert.strictEqual(d.baseUrl, eu.baseUrl)
    assert.strictEqual(d.defaultModel, Deployment.typesafe.defaultModel)
    assert.deepStrictEqual(d.limits, { ...Deployment.typesafe.limits, ...eu.limits } as typeof d.limits)
  })

  it("omitted fields take the shared defaults, and unknown limits stay unknown", () => {
    const d = Result.getOrThrow(Deployment.decode(minimal))
    assert.deepStrictEqual(d.auth, { scheme: "bearer" })
    assert.strictEqual(d.limits.requestTokens, "unknown")
    assert.isDefined(Capabilities.resolve(d, "acme-1"))
  })

  for (
    const [what, record, message] of [
      ["a misspelled field", { ...eu, baseURL: "x" }, /baseURL/],
      ["an unknown codec", { ...minimal, codec: "nope" }, /codec/],
      ["an unknown base", { ...eu, extends: "nope" }, /unknown deployment "nope"/],
      ["a value that is not an object", "typesafe", /expected an object/],
      ["limits that are not an object", { ...eu, limits: "unknown" }, /limits/],
      ["a record without its own version", { id: "eu", extends: "typesafe", baseUrl: "https://eu.example.com" }, /its own "version"/],
      ["a record without its own id", { extends: "typesafe", version: "2" }, /its own "id"/]
    ] as const
  ) {
    it(`rejects ${what}`, () => {
      const e = Result.getOrThrow(Result.flip(Deployment.decode(record)))
      assert.strictEqual(e._tag, "DeploymentDataError")
      assert.match(e.message, message)
    })
  }

  it.effect("loads a JSON file and calls the endpoint it names", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const requests = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(requests[0]!.url, "https://eu.example.com/v1/systemone")
      assert.strictEqual(requests.length, 2) // three questions, two per call
      assert.strictEqual(r.deployment, "typesafe-eu@1")
    }).pipe(
      Effect.provide(
        Engine.layerConfig(Deployment.load("eu.json").pipe(Effect.map((d) => Provider.fromDeployment(d)))).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{ status: 200, body: typesafeTriage }]))
        )
      ),
      files({ "eu.json": JSON.stringify(eu) }),
      env({ TYPESAFE_API_KEY: "k" })
    ))

  it.effect("a file that is not JSON fails with the path", () =>
    Effect.gen(function*() {
      const e = yield* Effect.flip(Deployment.load("broken.json"))
      assert.strictEqual(e._tag, "DeploymentDataError")
      assert.include(e.message, "broken.json")
    }).pipe(files({ "broken.json": "{" })))
})

describe("Provider.fromConfig", () => {
  it.effect("reads the operational settings from the environment", () =>
    Effect.gen(function*() {
      const p = yield* Provider.fromConfig(Deployment.typesafe)
      assert.strictEqual(p.model, "jev-preview")
      assert.strictEqual(p.deployment.baseUrl, "http://localhost:1")
      assert.strictEqual(Duration.toMillis(p.timeout), 5000)
      assert.strictEqual(p.retry.times, 0)
      assert.strictEqual(p.concurrency, 9)
    }).pipe(env({
      TYPESAFE_DEFAULT_MODEL: "jev-preview",
      TYPESAFE_BASE_URL: "http://localhost:1",
      TYPESAFE_TIMEOUT: "5 seconds",
      TYPESAFE_RETRY_TIMES: "0",
      TYPESAFE_CONCURRENCY: "9"
    })))

  it.effect("without variables it equals the preset; explicit options win", () =>
    Effect.gen(function*() {
      const preset = Provider.typesafe({ apiKey: Redacted.make("k") })
      const p = yield* Provider.fromConfig(Deployment.typesafe, { apiKey: Redacted.make("k") })
      assert.deepStrictEqual([p.model, p.timeout, p.retry, p.concurrency], [preset.model, preset.timeout, preset.retry, preset.concurrency])
      const explicit = yield* Provider.fromConfig(Deployment.typesafe, { model: "jev-latest", retry: { times: 1 } }).pipe(
        env({ TYPESAFE_DEFAULT_MODEL: "jev-preview", TYPESAFE_RETRY_TIMES: "5" })
      )
      assert.deepStrictEqual([explicit.model, explicit.retry.times], ["jev-latest", 1])
    }).pipe(env({})))

  it.effect("an undeclared model is a typed failure", () =>
    Effect.gen(function*() {
      const e = yield* Effect.flip(Provider.fromConfig(Deployment.typesafe))
      assert.strictEqual(e._tag, "ProviderError")
    }).pipe(env({ TYPESAFE_DEFAULT_MODEL: "no-such-model" })))

  it.effect("an option given as undefined keeps the configured value", () =>
    Effect.gen(function*() {
      const p = yield* Provider.fromConfig(Deployment.typesafe, { model: undefined, timeout: undefined, concurrency: undefined, baseUrl: undefined, retry: { times: undefined } as never })
      assert.deepStrictEqual(
        [p.model, Duration.toMillis(p.timeout), p.concurrency, p.deployment.baseUrl, p.retry.times],
        ["jev-preview", 5000, 9, "http://localhost:1", 1]
      )
    }).pipe(env({
      TYPESAFE_DEFAULT_MODEL: "jev-preview",
      TYPESAFE_BASE_URL: "http://localhost:1",
      TYPESAFE_TIMEOUT: "5 seconds",
      TYPESAFE_RETRY_TIMES: "1",
      TYPESAFE_CONCURRENCY: "9"
    })))

  it("a preset's recommended timeout survives an undefined option", () => {
    assert.deepStrictEqual(Provider.fastino({ timeout: undefined }).timeout, Provider.fastino().timeout)
  })

  for (const [name, value] of [["RETRY_TIMES", "abc"], ["RETRY_TIMES", "-1"], ["CONCURRENCY", "0"], ["TIMEOUT", "soon"]] as const) {
    it.effect(`rejects TYPESAFE_${name}=${value}`, () =>
      Effect.gen(function*() {
        const e = yield* Effect.flip(Provider.fromConfig(Deployment.typesafe))
        assert.strictEqual(e._tag, "ConfigError")
        assert.include(e.message, name)
      }).pipe(env({ [`TYPESAFE_${name}`]: value })))
  }
})

it("a URL placeholder named like an Object member still needs a value", () => {
  const d = Deployment.with(Deployment.typesafe, { baseUrl: "https://example.com/{constructor}" })
  assert.throws(() => Provider.make(d), /constructor/)
})

describe("a model that another endpoint of the provider serves", () => {
  it.effect("is refused, not sent to the wrong endpoint", () =>
    Effect.gen(function*() {
      const e = yield* Effect.flip(Provider.fromConfig(Deployment.respan))
      assert.strictEqual(e._tag, "ProviderError")
      assert.include(e.message, "respan + span-02")
    }).pipe(env({ RESPAN_DEFAULT_MODEL: "span-02" })))

  it.effect("is refused even when a capability catalogue lists the pair", () =>
    Effect.gen(function*() {
      const e = yield* Effect.flip(Provider.fromConfig(Deployment.respan, { capabilities: Capabilities.builtIn }))
      assert.strictEqual(e._tag, "ProviderError")
    }).pipe(env({ RESPAN_DEFAULT_MODEL: "span-02" })))

  it("a model that no built-in deployment knows is still accepted from a catalogue", () => {
    const p = Provider.respan({ model: "span-new", capabilities: [Capabilities.declare(Deployment.respan, "span-new")] })
    assert.strictEqual(p.model, "span-new")
  })

  it.effect("is accepted by the deployment that serves it", () =>
    Effect.gen(function*() {
      const p = yield* Provider.fromConfig(Deployment.respanSpan02)
      assert.deepStrictEqual([p.model, p.deployment.path], ["span-02", Deployment.respanSpan02.path])
    }).pipe(env({ RESPAN_DEFAULT_MODEL: "span-02" })))
})

describe("the README", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8")
  const records = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!)).filter((r) => "extends" in r)

  it("shows a deployment record that decodes", () => {
    assert.strictEqual(records.length, 1)
    for (const record of records) assert.strictEqual(Result.getOrThrow(Deployment.decode(record)).id, record.id)
  })
})
