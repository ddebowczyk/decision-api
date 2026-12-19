import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * OpenAI Decisions (`gpt-6-luna`). Key from `OPENAI_API_KEY`. Accepts string,
 * structured JSON object/array-of-objects (`input_json`), and image inputs.
 *
 * @since 0.1.0
 */
export const openai = (options: Options = {}): Provider =>
  make(Deployment.openai, { apiKey: Config.Redacted("OPENAI_API_KEY"), ...options })
