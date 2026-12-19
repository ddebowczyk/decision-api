import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * Subquadratic SubQ Snap (`subq-snap-1.3`). Key from `SUBQ_API_KEY`.
 *
 * @since 0.4.0
 */
export const subq = (options: Options = {}): Provider =>
  make(Deployment.subq, { apiKey: Config.Redacted("SUBQ_API_KEY"), ...options })
