import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core } from "../deployment-defaults.ts"

/**
 * Liquid AI hosted d1 / d1-ultra (`POST https://api.liquid.ai/decisions/v1/systemone`).
 * Independent System One scoring with top-level `images` data URLs. Note:
 * Liquid bills each question as its own prompt including all supplied images.
 *
 * @since 0.4.0
 */
export const liquid: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "liquid",
  version: "2026-12-19",
  provider: "liquid",
  codec: "liquid-system-one",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://api.liquid.ai",
  path: "/decisions/v1/systemone",
  defaultModel: "d1",
  pinnedModels: ["d1", "d1-ultra"],
  aliases: {},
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
  verification: "documented",
  sources: [
    "https://docs.liquid.ai/lfm/models/d1",
    "https://docs.liquid.ai/lfm/models/decision-models"
  ]
}
