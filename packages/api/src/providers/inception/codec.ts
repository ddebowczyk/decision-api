import deployment from "../../catalog/deployments/inception.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"
import * as Wire from "../../wire/Wire.ts"

const { maxImageBytes, maxImages } = deployment.features.images.constraints

/** Mercury reads images as content parts after the text or JSON state. */
const contentParts = ({ images = [], state }: Codec.CallSpec): ReadonlyArray<Wire.Value> => [
  ...(typeof state !== "string" ? [state] : state.length > 0 ? [Wire.obj([["type", "text"], ["text", state]])] : []),
  ...images.map((image) => Wire.obj([["type", "image_url"], ["image_url", Wire.obj([["url", Codec.dataUrl(image)]])]]))
]

export const codec: Codec.Codec = {
  ...SystemOne.codec,
  id: "inception-system-one",
  images: {
    preflight: (images) =>
      images.length > maxImages
        ? [{ problem: `Mercury Decide accepts at most ${maxImages} images per request`, hint: "Send fewer images" }]
        : images.flatMap((image, index) =>
          image.bytes > maxImageBytes
            ? [{ problem: `image ${index + 1} exceeds Mercury Decide's ${maxImageBytes}-byte limit`, hint: "Send smaller images" }]
            : []
        )
  },
  encode: (spec) => SystemOne.encode(spec.images?.length ? { ...spec, state: contentParts(spec) } : spec)
}
