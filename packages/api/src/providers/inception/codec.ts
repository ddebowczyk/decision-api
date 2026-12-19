import type { CallSpec, Codec } from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"
import * as Wire from "../../wire/Wire.ts"

const MIB = 1024 * 1024
const MAX_IMAGES = 16
const MAX_IMAGE_BYTES = 10 * MIB

export const codec: Codec = {
  ...SystemOne.codec,
  id: "inception-system-one",
  images: {
    preflight: (images) =>
      images.length > MAX_IMAGES
        ? [{ problem: `Mercury Decide accepts at most ${MAX_IMAGES} images per request`, hint: "Send fewer images" }]
        : images.flatMap((image, index) =>
          image.bytes > MAX_IMAGE_BYTES
            ? [{ problem: `image ${index + 1} exceeds Mercury Decide's 10 MiB limit`, hint: "Use images up to 10 MiB each" }]
            : []
        )
  },
  encode: (spec) => {
    if (!spec.images?.length) return SystemOne.encode(spec)
    const parts: Array<Wire.Value> = typeof spec.state === "string"
      ? (spec.state.length > 0 ? [Wire.obj([["type", "text"], ["text", spec.state]])] : [])
      : [spec.state]
    for (const image of spec.images) {
      parts.push(Wire.obj([
        ["type", "image_url"],
        ["image_url", Wire.obj([["url", `data:image/${image.format};base64,${image.dataBase64}`]])]
      ]))
    }
    return SystemOne.encode({ ...spec, state: parts as unknown as CallSpec["state"] })
  }
}
