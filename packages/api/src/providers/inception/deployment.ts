import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core, exact } from "../deployment-defaults.ts"

const MIB = 1024 * 1024

/**
 * Inception Mercury Decide (`POST https://api.inceptionlabs.ai/v1/decisions`).
 * Independent System One scoring with structured state/descriptions, boolean
 * criteria, and up to 16 inline images inside `state` (20 MiB request cap).
 *
 * @since 0.4.0
 */
export const inception: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "inception",
  version: "2026-12-19",
  provider: "inception",
  codec: "inception-system-one",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://api.inceptionlabs.ai",
  path: "/v1/decisions",
  defaultModel: "mercury-decide",
  aliases: {},
  grouping: "independent",
  groupingSource: "documented",
  primitives: core(exact(255), exact(10)),
  structuredDescriptions: true,
  structuredState: true,
  booleanCriteria: true,
  limits: {
    questionsPerCall: "unknown",
    bodyBytes: exact(20 * MIB),
    requestTokens: "unknown",
    stateChars: "unknown"
  },
  tolerance: ASSUMED_TOLERANCE,
  toleranceSource: "assumed",
  retryableStatuses: [429, 500, 502, 503, 504],
  verification: "live-tested",
  sources: [
    "https://docs.inceptionlabs.ai/capabilities/decisions",
    "https://docs.inceptionlabs.ai/api-reference/decisions/create-a-decision"
  ]
}
