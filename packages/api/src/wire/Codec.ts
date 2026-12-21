/**
 * The codec contract: encode one call, decode its response into canonical
 * candidates. Codecs are pure and synchronous; validation happens after
 * decoding, with the deployment's tolerance.
 *
 * @since 0.1.0
 */
import { Data, identity, Number as Number_, Option, Result, Schema } from "effect"
import type { Reasoning } from "../providers/deployment.ts"
import type * as Image from "../domain/Image.ts"
import type * as Answer from "../domain/Answer.ts"
import { fieldOf, isJsonObject, type Json, type JsonObject } from "./Json.ts"
import type * as Question from "../domain/Question.ts"
import type * as Validate from "../domain/Validate.ts"
import * as Wire from "./Wire.ts"

/**
 * One call as the codec sees it, after lowerings. `id` is the wire id.
 *
 * @since 0.1.0
 */
export interface CallSpec {
  readonly model: string
  readonly state: Json
  readonly images?: ReadonlyArray<Image.Prepared>
  readonly reasoning?: Reasoning
  readonly questions: ReadonlyArray<{ readonly id: string; readonly question: Question.Any }>
}

/**
 * Token counts as reported. A missing count stays `undefined`; it is never
 * guessed as zero.
 *
 * @since 0.1.0
 */
export interface Usage {
  readonly inputTokens: number | undefined
  readonly outputTokens: number | undefined
  readonly totalTokens: number | undefined
  readonly fields: JsonObject
}

/** @since 0.1.0 */
export type DecodedAnswer =
  | { readonly _tag: "Candidate"; readonly candidate: Validate.Candidate; readonly native: Answer.Native }
  | { readonly _tag: "Abstained"; readonly reason: string; readonly native: Answer.Native }
  | { readonly _tag: "Refused"; readonly reason: string | null; readonly native: Answer.Native }
  | { readonly _tag: "Malformed"; readonly problem: string; readonly native: Answer.Native }

/** Constructors for what a codec found for one question. @since 0.5.0 */
export const DecodedAnswer = Data.taggedEnum<DecodedAnswer>()

/** @since 0.1.0 */
export interface Decoded {
  /** The `model` field of the response, verbatim; `null` when absent. */
  readonly reportedModel: string | null
  /** By wire id. A question with no entry was not answered. */
  readonly answers: ReadonlyMap<string, DecodedAnswer>
  readonly usage: Usage
}

/**
 * The whole response envelope is unusable. Per-question problems are
 * `Malformed` answers instead.
 *
 * @since 0.1.0
 */
export class CodecError extends Schema.TaggedError<CodecError>()("CodecError", {
  codec: Schema.String,
  message: Schema.String
}) {}

/**
 * Why a call cannot be sent in this wire format, and what would fix it.
 *
 * @since 0.1.0
 */
export interface Problem {
  readonly problem: string
  readonly hint: string
}

/** @since 0.1.0 */
export interface Codec {
  readonly id: string
  readonly version: string
  /**
   * Constraints of the wire format the deployment snapshot cannot express
   * (e.g. a required state shape). The planner runs it on every call and
   * fails with `provider-constraint`. Pure; empty when the call is fine.
   */
  readonly preflight?: ((spec: CallSpec) => ReadonlyArray<Problem>) | undefined
  /** Whether the codec can carry box questions. @since 0.5.0 */
  readonly box?: true
  readonly nativeAbstention?: true
  readonly reasoning?: true
  readonly images?: {
    readonly headers?: Readonly<Record<string, string>>
    readonly estimateTokens?: (images: ReadonlyArray<Image.Prepared>) => number
    readonly preflight: (images: ReadonlyArray<Image.Prepared>) => ReadonlyArray<Problem>
  }
  readonly encode: (spec: CallSpec) => Wire.Value
  readonly decode: (spec: CallSpec, body: unknown) => Result.Result<Decoded, CodecError>
}

/** No usage reported. @since 0.1.0 */
export const unknownUsage: Usage = { inputTokens: undefined, outputTokens: undefined, totalTokens: undefined, fields: {} }

/** @internal */
export const finiteOrUndefined = (u: unknown): number | undefined =>
  typeof u === "number" && Number.isFinite(u) ? u : undefined

/** The request body of a call, as sent. @internal */
export const bodyOf = (codec: Codec, spec: CallSpec): string => Wire.stringify(codec.encode(spec))

/** Nothing native was reported. @internal */
export const noNative: Answer.Native = { confidence: undefined, fields: {} }

/** The answer's own fields, with its `confidence` when that is a number. @internal */
export const nativeOf = (fields: JsonObject): Answer.Native => ({ confidence: finiteOrUndefined(fields["confidence"]), fields })

/** @internal */
export const malformed = (problem: string, native: Answer.Native = noNative): DecodedAnswer =>
  DecodedAnswer.Malformed({ problem, native })

/** P(yes) as a boolean candidate, or a malformed answer naming the field. @internal */
export const probabilityOfTrue = (p: unknown, field: string, native: Answer.Native): DecodedAnswer =>
  typeof p === "number"
    ? DecodedAnswer.Candidate({ candidate: { probabilities: [["true", p], ["false", 1 - p]] }, native })
    : malformed(`${field} is not a number`, native)

/** A label with an optional distribution, or a malformed answer. @internal */
export const chosenLabel = (label: unknown, probabilities: Validate.Candidate["probabilities"], native: Answer.Native): DecodedAnswer =>
  label === undefined || typeof label === "string"
    ? DecodedAnswer.Candidate({ candidate: { label, probabilities }, native })
    : malformed("choice is not a string", native)

/** The label of the level a provider names by index; `#<index>` when there is none. @internal */
export const levelLabel = (levels: ReadonlyArray<Question.Option<string>>) => (index: string): string =>
  levels[Number(index)]?.label ?? `#${index}`

/** `{ <outcome>: probability }` as entries; a non-number becomes `NaN`, which validation rejects. @internal */
export const probabilityEntries = (u: unknown, outcomeOf: (key: string) => string = identity): Validate.Candidate["probabilities"] => {
  if (!isJsonObject(u)) return undefined
  // Reads each value once by key; `Object.entries` would allocate every pair twice.
  return Object.keys(u).map((key) => {
    const p = u[key]
    return [outcomeOf(key), typeof p === "number" ? p : Number.NaN] as const
  })
}

/** Token counts read from the named fields of a usage object. @internal */
export const usageOf = (
  fields: { readonly [k: string]: unknown } | undefined,
  names: { readonly input: string; readonly output: string; readonly total: string }
): Usage =>
  fields === undefined ? unknownUsage : {
    inputTokens: finiteOrUndefined(fields[names.input]),
    outputTokens: finiteOrUndefined(fields[names.output]),
    totalTokens: finiteOrUndefined(fields[names.total]),
    fields: fields as JsonObject
  }

/** Field names shared by most providers. @internal */
export const TOKEN_FIELDS = { input: "input_tokens", output: "output_tokens", total: "total_tokens" } as const

/** Decode a response envelope with a schema, as a `CodecError` when it does not fit. @internal */
export const envelopeDecoder = <A>(codec: string, schema: Schema.Codec<A, any>) => {
  const decode = Schema.decodeUnknownResult(schema)
  return (body: unknown): Result.Result<A, CodecError> =>
    Result.mapError(decode(body), (e) => new CodecError({ codec, message: e.message }))
}

/** Answers by wire id; questions decoded to `None` count as unanswered. @internal */
export const answersOf = (
  spec: CallSpec,
  decode: (entry: CallSpec["questions"][number], index: number) => Option.Option<DecodedAnswer>
): Decoded["answers"] =>
  new Map(spec.questions.flatMap((entry, index) =>
    Option.match(decode(entry, index), { onNone: () => [], onSome: (answer) => [[entry.id, answer] as const] })
  ))

/** An own field of a response object. @internal */
export const field = (fields: { readonly [k: string]: unknown } | undefined, key: string): Option.Option<unknown> =>
  fields === undefined ? Option.none() : fieldOf(fields, key)

/**
 * The planner only sends what a codec can write, so reaching this is a bug in
 * the library, not a condition to handle.
 * @internal
 */
export const unencodable = (codec: string, what: string): never => {
  throw new TypeError(`${codec}: cannot encode ${what}; the planner should have rejected it`)
}

/** An image as a `data:` URL. @internal */
export const dataUrl = (image: Image.Prepared): string => `data:image/${image.format};base64,${image.dataBase64}`

/** Total decoded size of the images. @internal */
export const totalBytes = (images: ReadonlyArray<Image.Prepared>): number => Number_.sumAll(images.map((image) => image.bytes))
