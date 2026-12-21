import type { Codec } from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"

export const codec: Codec = {
  ...SystemOne.codec,
  id: "liquid-system-one",
  images: { preflight: () => [] },
  encode: SystemOne.encodeWithImages
}
