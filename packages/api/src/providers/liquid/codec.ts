import type { Codec } from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"

export const codec: Codec = {
  ...SystemOne.codec,
  id: "liquid-system-one",
  images: {
    preflight: () => []
  },
  encode: (spec) => SystemOne.encode(spec, spec.images?.length
    ? [["images", spec.images.map((image) => `data:image/${image.format};base64,${image.dataBase64}`)]]
    : [])
}
