/**
 * Pure planning: a prepared decision and a deployment snapshot in, an
 * immutable plan of encoded calls out. No clocks, ids, randomness or I/O.
 *
 * Grouping: a joint definition is one atomic call and needs a joint
 * deployment. An independent definition shares calls on an independent
 * deployment; on a joint one it needs `split-for-isolation`, one question per
 * call. Lowerings apply only when allowed by name, and every applied lowering
 * is recorded. Limits are checked on each final encoded call.
 *
 * @since 0.1.0
 */
import { Array as Arr, Result, Schema } from "effect"
import * as Codec from "../wire/Codec.ts"
import type * as Decision from "../domain/Decision.ts"
import * as Deployment from "../providers/deployment.ts"
import { withoutFrames } from "../domain/ErrorFrames.ts"
import * as Identity from "../domain/Identity.ts"
import type { Json, JsonObject } from "../wire/Json.ts"
import * as Question from "../domain/Question.ts"
import * as Capabilities from "../providers/Capabilities.ts"
import * as ContextLimits from "./ContextLimits.ts"
import * as RequestFeatures from "./RequestFeatures.ts"
import { batchCalls } from "./BatchCalls.ts"
import { codecFor } from "./Codecs.ts"
import { type AppliedLowering, type Draft, lower, type Lowering, questionsOf } from "./Lowerings.ts"
import { PlanErrorReason, type Refusal, refuse } from "./Refusal.ts"

export { codecFor } from "./Codecs.ts"
export type { AppliedLowering, Lowering } from "./Lowerings.ts"
export { PlanErrorReason } from "./Refusal.ts"

/** @since 0.1.0 */
export interface Options {
  readonly capabilities?: Capabilities.Catalog | undefined
  /** Defaults to the deployment's `defaultModel`. */
  readonly model?: string | undefined
  readonly allow?: ReadonlyArray<Lowering> | undefined
  /**
   * Question ids on the wire. `"caller"` (default) sends the definition's
   * ids. `"neutral"` sends `q0`, `q1`, … by position in the definition, so
   * the caller's ids never reach the provider; answers, origins and the
   * ledger keep the caller's ids. Part of the plan fingerprint.
   */
  readonly wireIds?: WireIds | undefined
}

/**
 * How question ids appear on the wire; see `Options.wireIds`.
 *
 * @since 0.2.0
 */
export type WireIds = "caller" | "neutral"

/** @since 0.1.0 */
export interface Call {
  readonly callId: string
  readonly index: number
  /** The caller's question ids; `spec.questions[i].id` is the wire id of `questionIds[i]`. */
  readonly questionIds: ReadonlyArray<string>
  readonly spec: Codec.CallSpec
  /** The exact body that will be sent. Encoded each time it is read, so a plan does not repeat the state per call. */
  readonly body: string
  readonly headers?: Readonly<Record<string, string>>
  readonly context?: ContextLimits.Check
  /** UTF-8 length of `body`. */
  readonly bytes: number
}

/** @since 0.1.0 */
export interface DecisionPlan {
  readonly capabilities: Capabilities.Declaration
  readonly _tag: "DecisionPlan"
  readonly definition: string
  readonly definitionId: string
  readonly inputId: string
  readonly deployment: string
  readonly provider: string
  readonly model: string
  readonly codec: string
  readonly request?: JsonObject
  readonly lowerings: ReadonlyArray<AppliedLowering>
  /** How question ids appear on the wire. @since 0.2.0 */
  readonly wireIds: WireIds
  readonly calls: ReadonlyArray<Call>
  /** `exe1:` identity of what is asked, where and how. */
  readonly fingerprint: string
  /** Limits and tolerances that are unknown or assumed for this deployment. */
  readonly warnings: ReadonlyArray<string>
}

/**
 * The decision cannot be sent to this deployment as asked. `hint` says what
 * would make it plannable.
 *
 * @since 0.1.0
 */
export class PlanError extends Schema.TaggedError<PlanError>()("PlanError", {
  definition: Schema.String,
  deployment: Schema.String,
  reason: PlanErrorReason,
  message: Schema.String,
  hint: Schema.String
}) {}

const hasCriteria = (q: Question.Any): boolean =>
  Question.match(q, { boolean: ({ criteria }) => criteria !== undefined, choice: () => false, score: () => false, other: () => false })

/** Built-in models that locate boxes, for the hint. */
const boxModels = (): string =>
  Arr.dedupe(Capabilities.builtIn.filter((d) => RequestFeatures.available(d, "box")).map((d) => d.model)).join(", ")

/** Fail unless the deployment can answer this question as asked. */
const checkQuestion = (
  [id, q]: Decision.Entry,
  hasImages: boolean,
  deployment: Deployment.Snapshot,
  capabilities: Capabilities.Declaration
): Result.Result<void, Refusal> => {
  if (q.kind === "box" && !(hasImages && codecFor(deployment).box && RequestFeatures.available(capabilities, "box"))) {
    return refuse("unsupported", `question "${id}" requires an image and a model that can locate boxes`, `Send an image to one of: ${boxModels()}`)
  }
  const problems = Deployment.fits(deployment, q)
  if (problems.length > 0) {
    return refuse("unsupported", `question "${id}": ${problems.join("; ")}`, "Use a deployment that supports this question, or change the definition")
  }
  if (!deployment.booleanCriteria && hasCriteria(q)) {
    return refuse("unsupported", `question "${id}": ${deployment.id} does not accept boolean criteria`, `Fold the criteria into the instructions of "${id}"`)
  }
  return Result.void
}

/** The definition as asked, before any lowering. The deployment must be able to group questions as the definition needs. */
const draftOf = ({ definition: { mode, questions }, input }: Decision.Prepared, target: Deployment.Snapshot, wireIds: WireIds): Result.Result<Draft, Refusal> => {
  if (target.grouping === "unknown") {
    return refuse("unknown-grouping", "question grouping semantics are unknown", "Use a snapshot whose grouping is documented or tested")
  }
  if (mode === "joint" && target.grouping !== "joint") {
    return refuse("joint-unsupported", `${target.id} answers questions independently`, "Use a deployment with joint grouping such as Perplexity, or make the definition independent")
  }
  const asked = questions.map(([id, question], i) => ({ id, wire: { id: wireIds === "neutral" ? `q${i}` : id, question } }))
  return Result.succeed({ state: input, groups: [asked], splittable: mode === "independent" })
}

const checkSpec = (codec: Codec.Codec, spec: Codec.CallSpec, target: Deployment.Snapshot): Result.Result<void, Refusal> => {
  const constraints = codec.preflight?.(spec) ?? []
  if (constraints.length > 0) {
    return refuse("provider-constraint", constraints.map((c) => c.problem).join("; "), Arr.dedupe(constraints.map((c) => c.hint)).join("; "))
  }
  const tooLong = ContextLimits.stateProblem(spec.state, target.limits.stateChars)
  return tooLong === undefined ? Result.void : refuse("too-large", tooLong, "Shorten the state")
}

const buildWarnings = (
  out: ReadonlyArray<{ readonly context: ContextLimits.Check }>,
  deployment: Deployment.Snapshot,
  key: string
): ReadonlyArray<string> => [
  ...(out.some((call) => call.context.requestEstimate !== undefined)
    ? ["Context sizing uses a UTF-8 byte heuristic and is not a provider token count"] : []),
  ...(out.some((call) => call.context.imageTokensUnknown)
    ? ["Image token cost is unknown and excluded from context estimates"] : []),
  ...(deployment.mayTruncateState ? ["Provider may truncate text state when context is exceeded"] : []),
  ...Object.entries(deployment.limits).filter(([, l]) => l === "unknown").map(([n]) => `${n} limit unknown for ${key}`),
  ...(deployment.toleranceSource === "assumed" ? [`probability tolerance ${deployment.tolerance} is assumed for ${key}`] : [])
]

/**
 * Plan a prepared decision for a deployment.
 *
 * @since 0.1.0
 */
export const plan = (
  prepared: Decision.Prepared,
  deployment: Deployment.Snapshot,
  options: Options = {}
): Result.Result<DecisionPlan, PlanError> =>
  Result.gen(function*() {
    const def = prepared.definition
    const key = Deployment.key(deployment)
    const model = options.model ?? deployment.defaultModel
    const wireIds: WireIds = options.wireIds ?? "caller"

    // 1. What this provider + model can do.
    const capabilities = Capabilities.resolve(deployment, model, options.capabilities)
    if (capabilities === undefined) {
      return yield* refuse("unsupported", `no capabilities declared for ${deployment.provider} + ${model}`, "Pass an exact provider + model Declaration in capabilities")
    }
    yield* Capabilities.check(capabilities).pipe(Result.orElse((e) =>
      refuse("provider-constraint", `invalid capabilities: ${e.message}`, "Validate metadata with Capabilities.decode and use positive integer limits")))
    const target = Capabilities.apply(deployment, capabilities)

    // 2. What to send, changed only as the caller allows.
    const hasImages = (prepared.images ?? []).length > 0
    yield* Result.all(def.questions.map((entry) => checkQuestion(entry, hasImages, target, capabilities)))
    const asked = yield* draftOf(prepared, target, wireIds)
    const { applied: lowerings, draft } = yield* lower(asked, target, new Set(options.allow))

    // 3. Encode, check and split into calls.
    const codec = codecFor(target)
    const { headers, spec: features, summary: request } = yield* RequestFeatures.select(prepared, target, capabilities, codec)
    const base = { model, state: draft.state, ...features }
    yield* checkSpec(codec, { ...base, questions: questionsOf(draft).map(({ wire }) => wire) }, target)
    const calls = yield* batchCalls({ deployment: target, codec, base, headers, groups: draft.groups, splittable: draft.splittable })

    // 4. Identity, call ids, warnings.
    const requested = Object.keys(request).length > 0 ? { request } : {}
    const fingerprint = Identity.execution({
      definition: prepared.definitionId,
      input: prepared.inputId,
      provider: target.provider,
      deployment: key,
      model,
      capabilities: Capabilities.fingerprint(capabilities),
      ...requested,
      lowerings: [...lowerings.map((l) => l.name), ...(wireIds === "neutral" ? ["neutral-ids"] : [])]
    })
    return {
      _tag: "DecisionPlan" as const,
      capabilities,
      definition: def.name,
      definitionId: prepared.definitionId,
      inputId: prepared.inputId,
      deployment: key,
      provider: target.provider,
      model,
      codec: `${codec.id}@${codec.version}`,
      ...requested,
      lowerings,
      wireIds,
      calls: calls.map((c, index) => ({
        ...c,
        index,
        callId: `call-${Identity.sha256(`${fingerprint}:${index}`).slice(0, 12)}-${index}`,
        get body() {
          return Codec.bodyOf(codec, c.spec)
        }
      })),
      fingerprint,
      warnings: buildWarnings(calls, target, key)
    }
  }).pipe(Result.mapError(({ hint, problem, reason }) => {
    const [definition, key] = [prepared.definition.name, Deployment.key(deployment)]
    return withoutFrames(new PlanError({ definition, deployment: key, reason, message: `${definition} on ${key}: ${problem}`, hint }))
  }))

/**
 * A JSON description of a plan. Bodies contain the input, so they are left
 * out unless asked for.
 *
 * @since 0.1.0
 */
export const preview = (p: DecisionPlan, options: { readonly bodies?: boolean } = {}): Json => ({
  capabilities: JSON.parse(JSON.stringify(p.capabilities)),
  definition: p.definition,
  definitionId: p.definitionId,
  inputId: p.inputId,
  deployment: p.deployment,
  provider: p.provider,
  model: p.model,
  codec: p.codec,
  ...(p.request === undefined ? {} : { request: p.request }),
  fingerprint: p.fingerprint,
  lowerings: p.lowerings.map((l) => ({ name: l.name, questionIds: [...l.questionIds] })),
  wireIds: p.wireIds,
  warnings: [...p.warnings],
  calls: p.calls.map((c) => ({
    callId: c.callId,
    questionIds: [...c.questionIds],
    bytes: c.bytes,
    ...(c.context?.requestEstimate === undefined ? {} : { context: { ...c.context } }),
    ...(c.headers === undefined ? {} : { requestHeaders: { ...c.headers } }),
    ...(options.bodies === true ? { body: c.body } : {})
  }))
})
