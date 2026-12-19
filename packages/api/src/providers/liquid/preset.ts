import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * Liquid AI hosted decision models (`d1`, `d1-ultra`). Key from `LIQUID_API_KEY`.
 *
 * @since 0.4.0
 */
export const liquid = (options: Options = {}): Provider =>
  make(Deployment.liquid, { apiKey: Config.Redacted("LIQUID_API_KEY"), ...options })
