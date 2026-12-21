/**
 * Schemas of the deployment catalogue. The JSON records in `src/catalog` and
 * records supplied by an application are decoded with the same rules: unknown
 * keys, bad limits and unknown codecs are rejected.
 *
 * @since 0.5.0
 */
import { Schema } from "effect"

/** Wire formats this library implements; a record can only name one of these. */
export const CodecId = Schema.Literals([
  "system-one", "typesafe-system-one", "clef-system-one", "inception-system-one", "liquid-system-one",
  "levanto-system-one", "levanto-native-batch", "openai-decisions", "gemini-decisions", "respan", "classifier-dev"
])

export const Verification = Schema.Literals(["documented", "replay-tested", "live-tested", "unknown"])

const count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))
const positiveInteger = Schema.Number.check(Schema.isFinite(), Schema.isInt(), Schema.isGreaterThan(0))

export const Limit = Schema.Union([
  Schema.Literal("unknown"),
  Schema.Struct({
    value: positiveInteger,
    evidence: Schema.Literals(["exact", "conservative-bound", "estimate"]),
    note: Schema.optionalKey(Schema.String)
  })
])

const Primitive = Schema.Struct({ kind: Schema.NonEmptyString, version: Schema.NonEmptyString, minOutcomes: count, maxOutcomes: Limit })

const Support = Schema.Literals(["supported", "unsupported", "unknown"])

const Feature = Schema.Struct({ support: Support, adapterSupport: Support, constraints: Schema.optionalKey(Schema.JsonObject) })

export const Features = Schema.Record(Schema.String, Feature)

/** What a model can do: shared by deployment records and capability declarations. */
export const CapabilityValues = Schema.Struct({
  grouping: Schema.Literals(["independent", "joint", "unknown"]),
  groupingSource: Verification,
  primitives: Schema.Array(Primitive),
  structuredDescriptions: Schema.Boolean,
  structuredState: Schema.Boolean,
  booleanCriteria: Schema.Boolean,
  limits: Schema.Struct({
    questionsPerCall: Limit,
    bodyBytes: Limit,
    requestTokens: Limit,
    questionTokens: Schema.optionalKey(Limit),
    stateChars: Limit
  }),
  tolerance: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  toleranceSource: Schema.Literals(["documented", "assumed"]),
  retryableStatuses: Schema.Array(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(100), Schema.isLessThanOrEqualTo(599)))
})

const strings = Schema.Array(Schema.String)
const stringMap = Schema.Record(Schema.String, Schema.String)

export const SnapshotSchema = Schema.Struct({
  _tag: Schema.Literal("DeploymentSnapshot"),
  id: Schema.NonEmptyString,
  description: Schema.optionalKey(Schema.String),
  version: Schema.NonEmptyString,
  provider: Schema.NonEmptyString,
  codec: CodecId,
  envelope: Schema.Literals(["none", "cloudflare"]),
  auth: Schema.Union([
    Schema.Struct({ scheme: Schema.Literal("bearer") }),
    Schema.Struct({ scheme: Schema.Literal("header"), name: Schema.NonEmptyString })
  ]),
  baseUrl: Schema.NonEmptyString,
  path: Schema.String,
  defaultModel: Schema.NonEmptyString,
  request: Schema.optionalKey(Schema.Struct({
    longContext: Schema.optionalKey(Schema.Literal(true)),
    reasoning: Schema.optionalKey(Schema.Literals(["off", "auto", "on"]))
  })),
  mayTruncateState: Schema.optionalKey(Schema.Literal(true)),
  pinnedModels: Schema.optionalKey(strings),
  aliases: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
  ...CapabilityValues.fields,
  verification: Verification,
  sources: strings,
  notes: Schema.optionalKey(strings),
  features: Schema.optionalKey(Features),
  featureSources: Schema.optionalKey(strings),
  models: Schema.optionalKey(Schema.Record(
    Schema.String,
    Schema.Struct({ features: Schema.optionalKey(Features), primitives: Schema.optionalKey(Schema.Array(Primitive)) })
  )),
  longContext: Schema.optionalKey(Schema.Struct({
    headers: stringMap,
    limits: Schema.Struct({ requestTokens: Limit, questionTokens: Limit })
  })),
  env: Schema.optionalKey(Schema.Struct({
    prefix: Schema.NonEmptyString,
    apiKey: Schema.optionalKey(strings),
    urlParams: Schema.optionalKey(stringMap)
  })),
  timeoutMillis: Schema.optionalKey(positiveInteger)
})
