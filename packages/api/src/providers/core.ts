/**
 * A provider: a deployment snapshot plus how this application talks to it —
 * model, credentials, permitted lowerings, headers, timeout and retry.
 * Credentials default to `Config.Redacted` of the provider's usual variable
 * and are read when the engine layer is built.
 *
 * @since 0.1.0
 */
import { Array as Arr, Config, Duration, Effect, Option, Record, type Redacted, Result, Schema, Struct } from "effect"
import defaults from "../catalog/defaults.json" with { type: "json" }
import * as Deployment from "./deployment.ts"
import * as Capabilities from "./Capabilities.ts"
import type { Lowering, WireIds } from "../planning/Planner.ts"

/**
 * Retry for one call. `times` counts retries after the first attempt.
 * Delays grow exponentially from `base`, are jittered and capped at `max`;
 * a provider's `Retry-After` wins when it is longer.
 *
 * @since 0.1.0
 */
export interface Retry {
  readonly times: number
  readonly base: Duration.Duration
  readonly max: Duration.Duration
}

/** @since 0.1.0 */
export type Credential = Config.Config<Redacted.Redacted<string>> | Redacted.Redacted<string>

/**
 * A value for a `{name}` placeholder in the deployment's base URL: a literal,
 * or a `Config` read when the engine layer is built.
 *
 * @since 0.1.0
 */
export type Param = Config.Config<string> | string

/** A required, non-empty URL parameter from configuration. @since 0.1.0 */
export const param = (name: string): Config.Config<string> => Config.NonEmptyString(name)

/**
 * A provider that cannot be built as configured, e.g. a URL placeholder with
 * no value. Thrown by the constructors, like `DefinitionError`.
 *
 * @since 0.1.0
 */
export class ProviderError extends Schema.TaggedError<ProviderError>()("ProviderError", {
  provider: Schema.String,
  message: Schema.String,
  hint: Schema.String
}) {}

/** @since 0.1.0 */
export interface Provider {
  readonly _tag: "Provider"
  readonly deployment: Deployment.Snapshot
  readonly capabilities: Capabilities.Declaration
  readonly model: string
  readonly allow: ReadonlyArray<Lowering>
  readonly apiKey: Credential | undefined
  /** Values for the base URL's `{name}` placeholders. */
  readonly urlParams: Readonly<Record<string, Param>>
  readonly headers: Readonly<Record<string, string>>
  readonly timeout: Duration.Duration
  readonly retry: Retry
  /** Calls of one decision sent at once. */
  readonly concurrency: number
  /** Question ids on the wire (`Planner.Options.wireIds`); `"caller"` when absent. @since 0.2.0 */
  readonly wireIds?: WireIds | undefined
}

/** @since 0.1.0 */
export interface Options {
  /** Exact provider + model declarations, overriding static defaults. */
  readonly capabilities?: Capabilities.Catalog | undefined
  readonly model?: string | undefined
  /** Replaces the deployment's base URL, e.g. a local server or a regional endpoint. @since 0.5.0 */
  readonly baseUrl?: string | undefined
  readonly allow?: ReadonlyArray<Lowering> | undefined
  readonly apiKey?: Credential | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly urlParams?: Readonly<Record<string, Param>> | undefined
  readonly timeout?: Duration.Input | undefined
  readonly retry?: Partial<{ readonly times: number; readonly base: Duration.Input; readonly max: Duration.Input }> | undefined
  readonly concurrency?: number | undefined
  /** `"neutral"` sends `q0`, `q1`, … instead of the definition's question ids. @since 0.2.0 */
  readonly wireIds?: WireIds | undefined
}

/** From `catalog/defaults.json`: two retries, 250 ms doubling, capped at 10 s. @since 0.1.0 */
export const defaultRetry: Retry = {
  times: defaults.provider.retry.times,
  base: Duration.millis(defaults.provider.retry.baseMillis),
  max: Duration.millis(defaults.provider.retry.maxMillis)
}

/** @since 0.5.0 */
export const defaultTimeout: Duration.Duration = Duration.millis(defaults.provider.timeoutMillis)

const placeholders = (url: string): ReadonlyArray<string> => [...url.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]!)

const resolveCapabilities = (d: Deployment.Snapshot, model: string, catalog?: Capabilities.Catalog): Result.Result<Capabilities.Declaration, ProviderError> => {
  const target = `${d.provider} + ${model}`
  return Result.fromOption(Option.fromUndefinedOr(Capabilities.resolve(d, model, catalog)), () => `No capabilities declared for ${target}`).pipe(
    Result.flatMap((entry) => Result.mapError(Capabilities.check(entry), (e) => `Invalid capabilities for ${target}: ${e.message}`)),
    Result.mapError((message) =>
      new ProviderError({ provider: d.provider, message, hint: "Use the deployment that serves this model, or add an exact provider + model Declaration to the capabilities option" }))
  )
}

/**
 * A provider for any deployment snapshot. Throws `ProviderError` when the
 * base URL has a placeholder without a value in `urlParams`.
 *
 * @since 0.1.0
 */
export const make = (snapshot: Deployment.Snapshot, options: Options = {}): Provider => {
  const deployment = options.baseUrl === undefined ? snapshot : Deployment.with(snapshot, { baseUrl: options.baseUrl })
  const model = options.model ?? deployment.defaultModel
  const capabilities = Result.getOrThrow(resolveCapabilities(deployment, model, options.capabilities))
  const urlParams = options.urlParams ?? {}
  const missing = placeholders(deployment.baseUrl).filter((name) => !Record.has(urlParams, name))
  if (missing.length > 0) {
    throw new ProviderError({
      provider: deployment.id,
      message: `${deployment.id}: base URL ${deployment.baseUrl} needs ${missing.join(", ")}`,
      hint: `Pass urlParams: { ${missing.map((m) => `${m}: Provider.param("<ENV_VAR>")`).join(", ")} } or a literal string`
    })
  }
  return {
    _tag: "Provider",
    deployment: Capabilities.apply(deployment, capabilities),
    capabilities,
    model,
    allow: options.allow ?? [],
    apiKey: options.apiKey,
    headers: options.headers ?? {},
    urlParams,
    timeout: Duration.fromInputUnsafe(options.timeout ?? defaultTimeout),
    retry: {
      times: options.retry?.times ?? defaultRetry.times,
      base: options.retry?.base !== undefined ? Duration.fromInputUnsafe(options.retry.base) : defaultRetry.base,
      max: options.retry?.max !== undefined ? Duration.fromInputUnsafe(options.retry.max) : defaultRetry.max
    },
    concurrency: options.concurrency ?? defaults.provider.concurrency,
    ...(options.wireIds !== undefined ? { wireIds: options.wireIds } : {})
  }
}

const credential = (names: ReadonlyArray<string>): Config.Config<Redacted.Redacted<string>> | undefined =>
  Arr.match(names, {
    onEmpty: () => undefined,
    onNonEmpty: ([first, ...rest]) =>
      rest.reduce((config, name) => Config.orElse(config, () => Config.Redacted(name)), Config.Redacted(first))
  })

/**
 * A provider for a deployment, reading its key and URL parameters from the
 * variables named in the record's `env`. All presets are this function over a
 * built-in record; use it for records loaded with `Deployment.load`.
 *
 * @since 0.5.0
 */
export const fromDeployment = (deployment: Deployment.Snapshot, options: Options = {}): Provider => {
  const urlParams = Record.map(
    Struct.pick(deployment.env?.urlParams ?? {}, placeholders(options.baseUrl ?? deployment.baseUrl)),
    param
  )
  return make(deployment, {
    apiKey: credential(deployment.env?.apiKey ?? []),
    ...options,
    timeout: options.timeout ?? deployment.timeoutMillis,
    urlParams: { ...urlParams, ...options.urlParams }
  })
}

const RetryTimes = Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))
/** Zero is rejected rather than quietly run as one call at a time. */
const Concurrency = Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1))

/**
 * Like `fromDeployment`, with the operational settings read from
 * configuration: `<PREFIX>_DEFAULT_MODEL`, `<PREFIX>_BASE_URL`,
 * `<PREFIX>_TIMEOUT` (e.g. `30 seconds`), `<PREFIX>_RETRY_TIMES` and
 * `<PREFIX>_CONCURRENCY`, where the prefix is the record's `env.prefix`.
 * Unset variables keep the catalogue's values; explicit options win.
 *
 * @example
 * Engine.layerConfig(Provider.fromConfig(Deployment.typesafe)) // TYPESAFE_DEFAULT_MODEL=jev-preview
 *
 * @since 0.5.0
 */
export const fromConfig = Effect.fn("Provider.fromConfig")(function*(deployment: Deployment.Snapshot, options: Options = {}) {
  const prefix = deployment.env?.prefix ?? deployment.id.toUpperCase().replaceAll("-", "_")
  const settings = yield* Config.all({
    model: Config.NonEmptyString(`${prefix}_DEFAULT_MODEL`).pipe(Config.withDefault(undefined)),
    baseUrl: Config.NonEmptyString(`${prefix}_BASE_URL`).pipe(Config.withDefault(undefined)),
    timeout: Config.Duration(`${prefix}_TIMEOUT`).pipe(Config.withDefault(deployment.timeoutMillis)),
    times: Config.schema(RetryTimes, `${prefix}_RETRY_TIMES`).pipe(Config.withDefault(defaultRetry.times)),
    concurrency: Config.schema(Concurrency, `${prefix}_CONCURRENCY`).pipe(Config.withDefault(undefined))
  })
  return yield* Effect.try({
    try: () =>
      fromDeployment(deployment, {
        ...options,
        model: options.model ?? settings.model,
        baseUrl: options.baseUrl ?? settings.baseUrl,
        timeout: options.timeout ?? settings.timeout,
        concurrency: options.concurrency ?? settings.concurrency,
        retry: { ...options.retry, times: options.retry?.times ?? settings.times }
      }),
    catch: (cause) =>
      cause instanceof ProviderError
        ? cause
        : new ProviderError({ provider: deployment.provider, message: String(cause), hint: "Check the provider options" })
  })
})
