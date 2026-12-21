/**
 * One constructor per built-in provider. Endpoints, models, limits and the
 * variables that hold credentials come from `src/catalog/deployments`; each
 * record's `description` documents the provider. Every option can be given
 * explicitly, and `fromConfig` reads the operational ones from configuration.
 *
 * @since 0.1.0
 */
import { Array as Arr, Option } from "effect"
import { fromDeployment, type Options, type Provider } from "./core.ts"
import * as Deployment from "./deployments.ts"

export { defaultRetry, defaultTimeout, fromConfig, fromDeployment, make, param, ProviderError } from "./core.ts"
export type { Credential, Options, Param, Provider, Retry } from "./core.ts"

const preset = (deployment: Deployment.Snapshot) => (options: Options = {}): Provider => fromDeployment(deployment, options)

/** The first deployment that declares the requested model, else the first one. */
const presetByModel = (...deployments: readonly [Deployment.Snapshot, ...ReadonlyArray<Deployment.Snapshot>]) => (options: Options = {}): Provider =>
  fromDeployment(
    Arr.findFirst(deployments, (d) => options.model !== undefined && Deployment.models(d).includes(options.model)).pipe(
      Option.getOrElse(() => deployments[0])
    ),
    options
  )

/** Local server; no key unless given. @since 0.1.0 */
export const basal = preset(Deployment.basal)

/** Keyless by default; pass `apiKey` for workspace limits. Object input needs `allow: ["stringify-state"]`. @since 0.1.0 */
export const classifierDev = preset(Deployment.classifierDev)

/** `model` picks the snapshot. Questions are joint: independent definitions need `allow: ["split-for-isolation"]`. @since 0.1.0 */
export const clef = presetByModel(Deployment.clef, Deployment.clefFlash)

/** Structured descriptions need `allow: ["stringify-description"]`. @since 0.1.0 */
export const fastino = preset(Deployment.fastino)

/** Object input needs `allow: ["stringify-state"]`. @since 0.4.0 */
export const gemini = preset(Deployment.gemini)

/** @since 0.4.0 */
export const inception = preset(Deployment.inception)

/**
 * Self-hosted; no key unless given. `isolate` says how the server runs:
 * `"nouls"` (upstream default, choice and score joint) or `"all"` (independent).
 *
 * @example
 * Provider.jeff({ baseUrl: "http://127.0.0.1:8091", isolate: "all" })
 *
 * @since 0.1.0
 */
export const jeff = ({ isolate, ...options }: Options & { readonly isolate?: "nouls" | "all" } = {}): Provider =>
  fromDeployment(isolate === "all" ? Deployment.jeffIsolated : Deployment.jeff, options)

/** Self-hosted; no key unless given. @since 0.1.0 */
export const laya = preset(Deployment.laya)

/** `mode: "native"` uses the batch endpoint, which can abstain. @since 0.1.0 */
export const levanto = ({ mode, reasoning, ...options }: Options & {
  readonly mode?: "system-one" | "native"
  readonly reasoning?: Deployment.Reasoning
} = {}): Provider => {
  const deployment = mode === "native" ? Deployment.levantoNative : Deployment.levanto
  return fromDeployment(reasoning === undefined ? deployment : Deployment.with(deployment, { request: { reasoning } }), options)
}

/** @since 0.4.0 */
export const liquid = preset(Deployment.liquid)

/** Request `model` is your Foundry deployment name. Needs the Foundry resource name, or `baseUrl`. @since 0.4.0 */
export const microsoft = preset(Deployment.microsoft)

/** Accepts string, structured JSON (`input_json`) and image inputs. @since 0.1.0 */
export const openai = preset(Deployment.openai)

/** Pass `model` to route to any System One decision model the gateway serves. @since 0.4.0 */
export const openrouter = preset(Deployment.openrouter)

/** Questions are joint: independent definitions need `allow: ["split-for-isolation"]`. @since 0.1.0 */
export const perplexity = preset(Deployment.perplexity)

/** The model picks the operation: behaviours over a conversation span (`Respan.Span`), or System One. @since 0.1.0 */
export const respan = presetByModel(Deployment.respan, Deployment.respanSpan02)

/** @since 0.4.0 */
export const subq = preset(Deployment.subq)

/**
 * TypeSafe Jev. `longContext` sends the documented opt-in header and raises
 * the context limits.
 *
 * @example
 * Provider.typesafe()                          // the catalogue's default model
 * Provider.typesafe({ model: "jev-preview" })  // an alias
 *
 * @since 0.1.0
 */
export const typesafe = ({ longContext, ...options }: Options & { readonly longContext?: boolean } = {}): Provider =>
  fromDeployment(longContext === true ? Deployment.withLongContext(Deployment.typesafe) : Deployment.typesafe, options)
