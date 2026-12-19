import { Config } from "effect"
import * as Deployment from "./deployment.ts"
import { make, param, type Options, type Provider } from "../core.ts"

/**
 * Microsoft Foundry Decision (`microsoft-decision-1.1`, `microsoft-decision-1`).
 * Token from `AZURE_API_KEY` (or `MICROSOFT_FOUNDRY_API_KEY` / `AZURE_ENTRA_TOKEN`),
 * Foundry resource name from `AZURE_FOUNDRY_RESOURCE` (or pass `baseUrl` directly).
 *
 * @since 0.4.0
 */
export const microsoft = (options: Options & { readonly baseUrl?: string | undefined } = {}): Provider => {
  const { baseUrl, ...rest } = options
  const deployment = baseUrl === undefined ? Deployment.microsoft : { ...Deployment.microsoft, baseUrl }
  return make(deployment, {
    apiKey: Config.Redacted("AZURE_API_KEY").pipe(
      Config.orElse(() => Config.Redacted("MICROSOFT_FOUNDRY_API_KEY")),
      Config.orElse(() => Config.Redacted("AZURE_ENTRA_TOKEN"))
    ),
    ...rest,
    ...(baseUrl === undefined
      ? { urlParams: { resource: param("AZURE_FOUNDRY_RESOURCE"), ...rest.urlParams } }
      : {})
  })
}
