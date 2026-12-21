import { Array as Arr, Result } from "effect"
import type { Entry, Prepared } from "../domain/Decision.ts"
import type { Declaration } from "../providers/Capabilities.ts"
import type { Snapshot } from "../providers/deployment.ts"
import type { Codec, CallSpec } from "../wire/Codec.ts"
import type { JsonObject } from "../wire/Json.ts"
import { type Refusal, refuse } from "./Refusal.ts"

export const available = (declaration: Declaration, name: string): boolean => {
  const feature = declaration.features[name]
  return feature?.support === "supported" && feature.adapterSupport === "supported"
}

interface Features {
  readonly spec: Pick<CallSpec, "images" | "reasoning">
  readonly headers: Readonly<Record<string, string>>
  readonly summary: JsonObject
}

const canAbstain = ([, question]: Entry): boolean => question.kind === "boolean" || question.kind === "choice"

/** The optional request features a decision and deployment ask for, or why they cannot be sent. */
export const select = (prepared: Prepared, deployment: Snapshot, declaration: Declaration, codec: Codec): Result.Result<Features, Refusal> =>
  Result.gen(function*() {
    const { questions } = prepared.definition
    if (prepared.requireNativeAbstention &&
      !(codec.nativeAbstention && available(declaration, "native-abstention") && questions.every(canAbstain))) {
      return yield* refuse(
        "unsupported",
        "native abstention is required for every question",
        "Use a native abstention deployment and boolean or choice questions"
      )
    }
    const reasoning = deployment.request?.reasoning
    if (reasoning !== undefined && !(codec.reasoning && available(declaration, "reasoning"))) {
      return yield* refuse(
        "unsupported",
        "reasoning mode is not supported by this provider, model and endpoint",
        "Use a deployment whose capabilities list the reasoning feature"
      )
    }
    const images = prepared.images ?? []
    const hasImages = images.length > 0
    if (hasImages && (codec.images === undefined || !available(declaration, "images"))) {
      return yield* refuse("unsupported", "this provider, model and endpoint cannot send images", "Select an image-capable deployment")
    }
    const problems = hasImages ? codec.images?.preflight(images) ?? [] : []
    if (Arr.isReadonlyArrayNonEmpty(problems)) {
      return yield* refuse("provider-constraint", problems.map((issue) => issue.problem).join("; "), problems[0].hint)
    }
    return {
      spec: { ...(hasImages ? { images } : {}), ...(reasoning === undefined ? {} : { reasoning }) },
      headers: {
        ...(deployment.request?.longContext ? deployment.longContext?.headers : {}),
        ...(hasImages ? codec.images?.headers : {})
      },
      summary: {
        ...deployment.request,
        ...(codec.nativeAbstention ? { nativeAbstention: true } : {}),
        ...(hasImages ? { images: images.length } : {}),
        ...(questions.some(([, question]) => question.kind === "box") ? { box: true } : {})
      }
    }
  })
