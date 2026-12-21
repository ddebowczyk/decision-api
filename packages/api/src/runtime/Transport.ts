/**
 * One HTTP attempt for one planned call. No retries here: the engine owns
 * retry. Statuses become `AiError` reasons with the provider's own message,
 * request id and `Retry-After`; credentials are `Redacted` and never logged.
 *
 * @since 0.1.0
 */
import { Array as Arr, Clock, DateTime, Duration, Effect, Match, Option, Predicate, Record, Redacted, Result, Schema } from "effect"
import * as AiError from "effect/ai/AiError"
import { Headers, HttpClient, HttpClientRequest } from "effect/http"
import runtime from "../catalog/runtime.json" with { type: "json" }
import { releaseFrames } from "../domain/ErrorFrames.ts"
import { defaultTimeout } from "../providers/core.ts"
import * as Deployment from "../providers/deployment.ts"
import { fieldOf, isJsonObject, type JsonObject } from "../wire/Json.ts"
import type * as Planner from "../planning/Planner.ts"

/** @since 0.1.0 */
export interface Options {
  /** Sent as the deployment's `auth` scheme says. `undefined` for local servers without auth. */
  readonly apiKey: Redacted.Redacted<string> | undefined
  /** Extra headers that do not change semantics, e.g. a long-context opt-in. */
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly timeout?: Duration.Input | undefined
}

/**
 * A successful exchange: the parsed JSON body and what the provider said
 * about the request.
 *
 * @since 0.1.0
 */
export interface Exchange {
  readonly status: number
  readonly body: unknown
  readonly requestId: string | null
  /** `x-ratelimit-*` headers, verbatim. */
  readonly rateLimit: Readonly<Record<string, string>>
}

const { maxRawErrorChars, rateLimitHeaderPrefix, requestIdHeaders } = runtime.transport

/** A string field of an object. */
const textAt = (fields: JsonObject, key: string): Option.Option<string> => Option.filter(fieldOf(fields, key), Predicate.isString)
const objectAt = (fields: JsonObject, key: string): Option.Option<JsonObject> => Option.filter(fieldOf(fields, key), isJsonObject)
const listAt = (fields: JsonObject, key: string): Option.Option<ReadonlyArray<JsonObject>> =>
  Option.map(Option.filter(fieldOf(fields, key), Array.isArray), (items) => items.filter(isJsonObject))

const prefixed = (kind: Option.Option<string>, message: string): string =>
  Option.match(kind, { onNone: () => message, onSome: (k) => `${k}: ${message}` })

/** `message` under `at`, after the first text found under one of `kinds`. */
const messageIn = (fields: JsonObject, at: string, ...kinds: ReadonlyArray<string>): Option.Option<string> =>
  Option.map(textAt(fields, at), (message) => prefixed(Option.firstSomeOf(kinds.map((kind) => textAt(fields, kind))), message))

const validationIssue = (issue: JsonObject): string =>
  `${Array.isArray(issue["loc"]) ? issue["loc"].join(".") : "?"}: ${String(issue["msg"])}`

const codedError = (e: JsonObject): string => (e["code"] === undefined ? String(e["message"]) : `${String(e["code"])}: ${String(e["message"])}`)

/** The known error envelopes, tried in order. */
const errorMessage = (body: JsonObject): Option.Option<string> =>
  Option.firstSomeOf([
    textAt(body, "detail"),
    Option.flatMap(objectAt(body, "detail"), (detail) => messageIn(detail, "message", "error_type")),
    Option.map(listAt(body, "detail"), (issues) => issues.map(validationIssue).join("; ")),
    messageIn(body, "error", "code"),
    Option.flatMap(objectAt(body, "error"), (error) => messageIn(error, "message", "type", "code", "status")),
    // Cloudflare v4: `errors: [{ code, message }]`.
    Option.map(Option.filter(listAt(body, "errors"), Arr.isReadonlyArrayNonEmpty), (errors) => errors.map(codedError).join("; ")),
    // Top-level `{ code, message }`, e.g. Fastino billing denials.
    messageIn(body, "message", "code")
  ])

/** The provider's own message from its error body, across the known envelopes. */
export const describeErrorBody = (body: unknown): string | undefined =>
  isJsonObject(body) ? Option.getOrUndefined(errorMessage(body)) : undefined

/** The body inside the deployment's envelope, or the provider's message when the envelope reports failure. */
const unwrap = (envelope: Deployment.Envelope, body: unknown): Result.Result<unknown, string> => {
  if (envelope === "none") return Result.succeed(body)
  return isJsonObject(body) && body["success"] === true
    ? Result.succeed(body["result"])
    : Result.fail(describeErrorBody(body) ?? "Cloudflare envelope without success: true")
}

/** `Retry-After` as seconds or an HTTP date; else `retry-after-ms` (Jeff). */
const retryAfter = (headers: Readonly<Record<string, string | undefined>>, nowMillis: number): Duration.Duration | undefined => {
  const header = headers["retry-after"]
  if (header === undefined) {
    const millis = Number(headers["retry-after-ms"] ?? Number.NaN)
    return Number.isFinite(millis) && millis >= 0 ? Duration.millis(millis) : undefined
  }
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) return Duration.seconds(seconds)
  return DateTime.make(header).pipe(
    Option.map((dt) => Duration.millis(Math.max(0, DateTime.toEpochMillis(dt) - nowMillis))),
    Option.getOrUndefined
  )
}

const reasonFor = (status: number, description: string | undefined, metadata: AiError.ProviderMetadata, wait: Duration.Duration | undefined): AiError.AiErrorReason => {
  const common = { metadata, ...(description !== undefined ? { description } : {}) }
  return Match.value(status).pipe(
    Match.when(Match.is(400, 413, 415, 422), () => new AiError.InvalidRequestError(common)),
    Match.when(402, () => new AiError.QuotaExhaustedError({ metadata: description !== undefined ? { ...metadata, description } : metadata })),
    Match.when(401, () => new AiError.AuthenticationError({ kind: "InvalidKey", ...common })),
    Match.when(403, () => new AiError.AuthenticationError({ kind: "InsufficientPermissions", ...common })),
    // 425 Too Early: the model is warming (Fastino). RateLimitError is the reason that carries Retry-After.
    Match.when(Match.is(425, 429), () =>
      new AiError.RateLimitError({ metadata: description !== undefined ? { ...metadata, description } : metadata, ...(wait !== undefined ? { retryAfter: wait } : {}) })
    ),
    Match.orElse((s) =>
      s >= 500
        ? new AiError.InternalProviderError({ metadata, description: description ?? `HTTP ${s}` })
        : new AiError.UnknownError(common)
    )
  )
}

/** One field of the metadata this module puts on every error from a response. */
const metadataAt = (error: AiError.AiError, key: "status" | "requestId"): unknown =>
  Predicate.hasProperty(error.reason, "metadata") && Predicate.hasProperty(error.reason.metadata, key)
    ? error.reason.metadata[key]
    : undefined

/** The HTTP status an `AiError` came from, when it came from a response. @since 0.1.0 */
export const statusOf = (error: AiError.AiError): number | undefined => {
  const status = metadataAt(error, "status")
  return typeof status === "number" ? status : undefined
}

/** The provider's request id from a failed response, when it sent one. @since 0.1.0 */
export const requestIdOf = (error: AiError.AiError): string | null => {
  const requestId = metadataAt(error, "requestId")
  return typeof requestId === "string" ? requestId : null
}

/**
 * Whether a failed attempt may be retried on this deployment: transport
 * failures, timeouts and the statuses the deployment documents as transient.
 *
 * @since 0.1.0
 */
export const isRetryable = (deployment: Deployment.Snapshot, error: AiError.AiError): boolean => {
  if (error.reason._tag === "NetworkError") return error.reason.reason === "TransportError"
  const status = statusOf(error)
  return status !== undefined && deployment.retryableStatuses.includes(status)
}

/**
 * The URL of one call: base URL plus path, with `{model}` replaced by the
 * URL-encoded model.
 *
 * @since 0.1.0
 */
export const urlOf = (deployment: Deployment.Snapshot, model: string): string =>
  `${deployment.baseUrl}${deployment.path.replaceAll("{model}", encodeURIComponent(model))}`

const authenticate = ({ auth }: Deployment.Snapshot, apiKey: Redacted.Redacted<string> | undefined) =>
(request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest => {
  if (apiKey === undefined) return request
  return auth.scheme === "bearer"
    ? HttpClientRequest.bearerToken(request, apiKey)
    : HttpClientRequest.setHeader(request, auth.name, Redacted.value(apiKey))
}

/** Keeps the deployment's own credential header out of traces, which redact only the common names. */
const redactAuth = ({ auth }: Deployment.Snapshot) =>
  Effect.updateService(Headers.CurrentRedactedNames, (names) => auth.scheme === "bearer" ? names : [...names, auth.name])

const parseJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

const isSuccess = (status: number): boolean => status >= 200 && status < 300

/**
 * Send one planned call. The timeout covers the whole exchange, the response
 * body included.
 *
 * @since 0.1.0
 */
export const send = Effect.fn("Transport.send")(function*(
  deployment: Deployment.Snapshot,
  call: Planner.Call,
  options: Options
) {
  const url = urlOf(deployment, call.spec.model)
  const timeout = options.timeout === undefined ? defaultTimeout : Duration.fromInputUnsafe(options.timeout)
  const failure = (reason: AiError.AiErrorReason) => AiError.make({ module: deployment.provider, method: "decide", reason })
  const network = (description: string) => failure(new AiError.NetworkError({ reason: "TransportError", method: "POST", url, description }))
  yield* Effect.annotateCurrentSpan({ "decision.deployment": Deployment.key(deployment), "decision.call": call.callId, "http.request.body.size": call.bytes })
  const request = HttpClientRequest.post(url).pipe(
    HttpClientRequest.bodyText(call.body, "application/json"),
    HttpClientRequest.setHeaders(options.headers ?? {}),
    HttpClientRequest.setHeaders(call.headers ?? {}),
    authenticate(deployment, options.apiKey)
  )
  const client = yield* HttpClient.HttpClient
  const { headers, status, text } = yield* Effect.gen(function*() {
    const response = yield* client.execute(request)
    // An error status already says what happened; losing its body only loses the message.
    const body = isSuccess(response.status) ? response.text : Effect.orElseSucceed(response.text, () => "")
    const headers: Readonly<Record<string, string>> = response.headers
    return { headers, status: response.status, text: yield* body }
  }).pipe(
    redactAuth(deployment),
    Effect.mapError((e) => network(e.message)),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(network(`no complete response within ${Duration.format(timeout)}`))
    })
  )
  const requestId = Option.getOrNull(Option.firstSomeOf(requestIdHeaders.map((name) => fieldOf(headers, name))))
  yield* Effect.annotateCurrentSpan({ "http.response.status_code": status, ...(requestId !== null ? { "decision.request_id": requestId } : {}) })
  const json = parseJson(text)
  if (isSuccess(status)) {
    const body = yield* json.pipe(
      Result.mapError(() => "response body is not JSON"),
      Result.flatMap((parsed) => unwrap(deployment.envelope, parsed)),
      Result.mapError((description) => failure(new AiError.InvalidOutputError({ description, metadata: { status, requestId } }))),
      Effect.fromResult
    )
    return { status, body, requestId, rateLimit: Record.filter(headers, (_, name) => name.startsWith(rateLimitHeaderPrefix)) } satisfies Exchange
  }
  yield* Effect.logDebug("decision provider error").pipe(
    Effect.annotateLogs({ deployment: Deployment.key(deployment), status, requestId: requestId ?? "" })
  )
  const body = Option.filter(Result.getSuccess(json), isJsonObject)
  const providerErrorType = body.pipe(Option.flatMap((b) => objectAt(b, "detail")), Option.flatMap((d) => textAt(d, "error_type")))
  const metadata: AiError.ProviderMetadata = {
    status,
    requestId,
    ...Option.match(providerErrorType, { onNone: () => ({}), onSome: (type) => ({ providerErrorType: type }) })
  }
  const rawText = Result.isFailure(json) && text.length > 0 && text.length <= maxRawErrorChars ? text : undefined
  const description = Option.getOrElse(Option.flatMap(body, errorMessage), () => rawText)
  const now = yield* Clock.currentTimeMillis
  return yield* failure(reasonFor(status, description, metadata, retryAfter(headers, now)))
}, releaseFrames)
