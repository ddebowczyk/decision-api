import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core, exact } from "../deployment-defaults.ts"

/**
 * Subquadratic SubQ Snap (`POST https://api.subq.ai/v1/systemone`).
 * Long-context (384K tokens) System One decision model supporting up to
 * 256 questions, 2,500 choice options, and 10 score levels per request.
 *
 * @since 0.4.0
 */
export const subq: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "subq",
  version: "2026-12-19",
  provider: "subq",
  codec: "system-one",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://api.subq.ai",
  path: "/v1/systemone",
  defaultModel: "subq-snap-1.3",
  aliases: { "subq-snap-latest": null },
  grouping: "independent",
  groupingSource: "documented",
  primitives: core(exact(2500), exact(10)),
  structuredDescriptions: true,
  structuredState: true,
  booleanCriteria: true,
  limits: {
    questionsPerCall: exact(256),
    bodyBytes: "unknown",
    requestTokens: exact(393_216),
    stateChars: "unknown"
  },
  tolerance: ASSUMED_TOLERANCE,
  toleranceSource: "assumed",
  retryableStatuses: [429, 500, 502, 503, 504],
  verification: "live-tested",
  sources: ["https://subq.ai"]
}
