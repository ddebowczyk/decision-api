import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, core, exact } from "../deployment-defaults.ts"

/**
 * Google Gemini Decisions API (`gemini-decision-2` and `gemini-decision-1`,
 * v1beta). Independent parallel scoring over text and inline media; structured
 * state and structured descriptions need `stringify-state` /
 * `stringify-description`.
 *
 * @since 0.4.0
 */
export const gemini: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "gemini",
  version: "2026-12-19",
  provider: "gemini",
  codec: "gemini-decisions",
  envelope: "none",
  auth: { scheme: "header", name: "x-goog-api-key" },
  baseUrl: "https://generativelanguage.googleapis.com",
  path: "/v1beta/decisions",
  defaultModel: "gemini-decision-2",
  pinnedModels: ["gemini-decision-1", "gemini-decision-2"],
  aliases: {},
  grouping: "independent",
  groupingSource: "documented",
  primitives: core(exact(255), exact(255)),
  structuredDescriptions: false,
  structuredState: false,
  booleanCriteria: true,
  limits: {
    questionsPerCall: exact(1000),
    bodyBytes: "unknown",
    requestTokens: exact(262_144),
    stateChars: "unknown"
  },
  tolerance: ASSUMED_TOLERANCE,
  toleranceSource: "assumed",
  retryableStatuses: [429, 500, 502, 503, 504],
  verification: "documented",
  sources: [
    "https://ai.google.dev/gemini-api/docs/decisions",
    "https://ai.google.dev/api/decisions"
  ]
}
