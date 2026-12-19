import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, type Options, type Provider } from "../core.ts"

/**
 * RESPAN Decisions. Key from `RESPAN_API_KEY`.
 * - Default (`span-01-free` / `span-01-pro`): boolean behaviors over a
 *   conversation span (`Respan.Span`) via `/api/v1/scores`.
 * - `model: "span-02"`: System One (`noul`, `choice`, `score`) over text or
 *   JSON state via `/api/v1/decisions`.
 *
 * @since 0.1.0
 */
export const respan = (options: Options = {}): Provider =>
  make(
    options.model === "span-02" ? Deployment.respanSpan02 : Deployment.respan,
    { apiKey: Config.Redacted("RESPAN_API_KEY"), ...options }
  )
