import type { Snapshot } from "../deployment.ts"
import { ASSUMED_TOLERANCE, bearer, core } from "../deployment-defaults.ts"

/**
 * Microsoft Foundry Decision models (`microsoft-decision-1.1`, `microsoft-decision-1`).
 * Uses `https://{resource}.services.ai.azure.com/providers/microsoft/v1/systemone`
 * (or pass `baseUrl` directly). Request `model` is your Foundry deployment name.
 *
 * @since 0.4.0
 */
export const microsoft: Snapshot = {
  _tag: "DeploymentSnapshot",
  id: "microsoft",
  version: "2026-12-19",
  provider: "microsoft",
  codec: "system-one",
  envelope: "none",
  auth: bearer,
  baseUrl: "https://{resource}.services.ai.azure.com",
  path: "/providers/microsoft/v1/systemone",
  defaultModel: "microsoft-decision-1.1",
  pinnedModels: ["microsoft-decision-1", "microsoft-decision-1.1"],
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
    "https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision",
    "https://commandline.microsoft.com/microsoft-decision-1-model-foundry/"
  ]
}
