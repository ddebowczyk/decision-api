import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core } from "../deployment-defaults.ts"

/**
 * OpenRouter System One gateway (`POST https://openrouter.ai/api/v1/systemone`).
 * Routes to multiple upstream decision models; limits and upstream grouping
 * vary by selected model. Defaults to `typesafe/jev-1.13`.
 *
 * @since 0.4.0
 */
export const openrouter: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "openrouter",
  version: "2026-12-19",
  provider: "openrouter",
  codec: "system-one",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://openrouter.ai/api",
  path: "/v1/systemone",
  defaultModel: "typesafe/jev-1.13",
  pinnedModels: [
    "typesafe/jev-1.13",
    "typesafe/jev-1.14",
    "inception/mercury-decide",
    "inception/mercury-decide:free",
    "liquid/d1",
    "liquid/d1-ultra",
    "microsoft/microsoft-decision-1",
    "cloudflare/clef",
    "cloudflare/clef-flash",
    "nace-ai/drex-v1.5",
    "nace-ai/drex-v2.0",
    "upstage/solar-decide"
  ],
  aliases: { "jev-latest": null },
  grouping: "independent",
  groupingSource: "documented",
  primitives: core("unknown", "unknown"),
  structuredDescriptions: true,
  structuredState: true,
  booleanCriteria: true,
  limits: {
    questionsPerCall: "unknown",
    bodyBytes: "unknown",
    requestTokens: "unknown",
    stateChars: "unknown"
  },
  tolerance: ASSUMED_TOLERANCE,
  toleranceSource: "assumed",
  retryableStatuses: [429, 500, 502, 503, 504],
  verification: "live-tested",
  sources: [
    "https://openrouter.ai/docs/guides/community/typesafe-sdk",
    "https://openrouter.ai/rankings/decisions"
  ]
}
