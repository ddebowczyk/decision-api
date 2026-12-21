import deployment from "../../catalog/deployments/clef.json" with { type: "json" }
import limits from "../../catalog/wire/clef.json" with { type: "json" }
import * as Codec from "../../wire/Codec.ts"
import * as SystemOne from "../../wire/SystemOne.ts"

const { maxImages } = deployment.features.images.constraints
const { maxImageBytes, maxImagePixels, maxTotalImageBytes, tokensPerImage } = limits

export const codec: Codec.Codec = {
  ...SystemOne.codec,
  id: "clef-system-one",
  images: {
    estimateTokens: (images) => images.length * tokensPerImage,
    preflight: (images) =>
      images.length > maxImages || Codec.totalBytes(images) > maxTotalImageBytes
        ? [{ problem: `Clef accepts at most ${maxImages} images and ${maxTotalImageBytes} bytes of decoded image data`, hint: "Send fewer or smaller images" }]
        : images.flatMap((image, index) =>
          image.bytes > maxImageBytes || image.width * image.height > maxImagePixels
            ? [{ problem: `image ${index + 1} exceeds Clef's image limits`, hint: `Use images up to ${maxImageBytes} bytes and ${maxImagePixels} pixels each` }]
            : []
        )
  },
  encode: SystemOne.encodeWithImages
}
