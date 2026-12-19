import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * Google Gemini Decisions (`gemini-decision-2`, `gemini-decision-1`).
 * Key from `GEMINI_API_KEY` (or `GOOGLE_API_KEY`). Object input needs
 * `allow: ["stringify-state"]`.
 *
 * @since 0.4.0
 */
export const gemini = (options: Options = {}): Provider =>
  make(Deployment.gemini, {
    apiKey: Config.Redacted("GEMINI_API_KEY").pipe(Config.orElse(() => Config.Redacted("GOOGLE_API_KEY"))),
    ...options
  })
