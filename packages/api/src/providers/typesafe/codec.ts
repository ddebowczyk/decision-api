import limits from "../../catalog/wire/typesafe.json" with { type: "json" }
import type * as Image from "../../domain/Image.ts"
import * as Identity from "../../domain/Identity.ts"
import type { Codec } from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"
import * as Wire from "../../wire/Wire.ts"

const { maxImageBytes, maxImageSide, minImageSide } = limits

const sideFits = (pixels: number): boolean => pixels >= minImageSide && pixels <= maxImageSide
const fits = (image: Image.Prepared): boolean => image.bytes <= maxImageBytes && sideFits(image.width) && sideFits(image.height)

/** Jev reads images from a request-level `assets` table, referenced by name in the state. */
const assetOf = (image: Image.Prepared, index: number) =>
  [
    `__image_${Identity.sha256(image.dataBase64)}_${index}__`,
    { type: "image", format: image.format, data_base64: image.dataBase64 }
  ] as const

export const codec: Codec = {
  ...SystemOne.codec,
  id: "typesafe-system-one",
  box: true,
  images: {
    headers: limits.imageHeaders,
    preflight: (images) => images.flatMap((image, index) =>
      fits(image) ? [] : [{
        problem: `image ${index + 1} exceeds Jev's size or dimension bounds`,
        hint: `Use a PNG or JPEG up to ${maxImageBytes} bytes with each side between ${minImageSide} and ${maxImageSide} pixels`
      }]
    )
  },
  encode: (spec) => {
    if (!spec.images?.length) return SystemOne.encode(spec)
    const assets = spec.images.map(assetOf)
    return SystemOne.encode(
      { ...spec, state: [...assets.map(([reference]) => reference), spec.state] },
      [["assets", Wire.obj(assets)]]
    )
  }
}
