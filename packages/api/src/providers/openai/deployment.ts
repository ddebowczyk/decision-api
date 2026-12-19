import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core, exact } from "../deployment-defaults.ts"

/**
 * OpenAI Decisions (`gpt-6-luna`). Ordered questions; string, structured JSON
 * (`input_json`), and image (`input_image`) inputs. Descriptions are plain
 * text, so structured descriptions need `stringify-description`. Grouping is
 * independent per the guide.
 *
 * @since 0.1.0
 */
export const openai: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "openai",
  version: "2026-12-19",
  provider: "openai",
  codec: "openai-decisions",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://api.openai.com",
  path: "/v1/decisions",
  defaultModel: "gpt-6-luna",
  aliases: {},
  grouping: "independent",
  groupingSource: "documented",
  primitives: core(exact(255), exact(10)),
  structuredDescriptions: false,
  structuredState: true,
  booleanCriteria: false,
  limits: { questionsPerCall: exact(400), bodyBytes: "unknown", requestTokens: "unknown", stateChars: exact(10_485_760) },
  tolerance: ASSUMED_TOLERANCE,
  toleranceSource: "assumed",
  retryableStatuses: [429, 500, 502, 503, 504],
  verification: "live-tested",
  sources: [
    "https://developers.openai.com/api/docs/guides/decisions",
    "https://developers.openai.com/api/reference/resources/decisions/methods/create"
  ]
}
