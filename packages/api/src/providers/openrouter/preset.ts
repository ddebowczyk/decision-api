import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * OpenRouter System One gateway. Key from `OPENROUTER_API_KEY`.
 * Defaults to `typesafe/jev-1.13`; pass `model` to route to any OpenRouter
 * System One decision model.
 *
 * @since 0.4.0
 */
export const openrouter = (options: Options = {}): Provider =>
  make(Deployment.openrouter, { apiKey: Config.Redacted("OPENROUTER_API_KEY"), ...options })
