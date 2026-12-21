export * from "./deployment.ts"
export { decode, DeploymentDataError, load } from "./snapshot-loader.ts"

import type { Snapshot } from "./deployment.ts"
import { builtIn } from "./snapshot-loader.ts"

export const typesafe = builtIn("typesafe")
export const levanto = builtIn("levanto")
export const basal = builtIn("basal")
export const perplexity = builtIn("perplexity")
export const openai = builtIn("openai")
export const gemini = builtIn("gemini")
export const openrouter = builtIn("openrouter")
export const inception = builtIn("inception")
export const subq = builtIn("subq")
export const liquid = builtIn("liquid")
export const microsoft = builtIn("microsoft")
export const respan = builtIn("respan")
export const respanSpan02 = builtIn("respan-span-02")
export const clef = builtIn("clef")
export const clefFlash = builtIn("clef-flash")
export const fastino = builtIn("fastino")
export const jeff = builtIn("jeff")
export const laya = builtIn("laya")
export const classifierDev = builtIn("classifier-dev")
export const levantoNative = builtIn("levanto-native")
export const jeffIsolated = builtIn("jeff-isolated")

/** Every built-in deployment, in catalogue order. @since 0.5.0 */
export const all: ReadonlyArray<Snapshot> = [
  typesafe,
  levanto,
  basal,
  perplexity,
  openai,
  gemini,
  openrouter,
  inception,
  subq,
  liquid,
  microsoft,
  respan,
  respanSpan02,
  clef,
  clefFlash,
  fastino,
  jeff,
  laya,
  classifierDev,
  levantoNative,
  jeffIsolated
]
