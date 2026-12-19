import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * Inception Mercury Decide. Key from `INCEPTION_API_KEY`.
 *
 * @since 0.4.0
 */
export const inception = (options: Options = {}): Provider =>
  make(Deployment.inception, { apiKey: Config.Redacted("INCEPTION_API_KEY"), ...options })
