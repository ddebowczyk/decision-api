/**
 * Images sent with a decision's state: checked and measured before planning.
 *
 * @since 0.4.0
 */
import { Option, Result, Schema } from "effect"
import { Base64 } from "effect/encoding"

const InputSchema = Schema.Struct({ format: Schema.Literals(["png", "jpeg"]), dataBase64: Schema.String })

/** An image carried alongside the state, in caller-supplied order. */
export interface Input extends Schema.Schema.Type<typeof InputSchema> {}

const isInput = Schema.is(InputSchema)

export interface Prepared extends Input {
  readonly bytes: number
  readonly width: number
  readonly height: number
}

/** The bytes given are not a usable PNG or JPEG. @since 0.5.0 */
export class InvalidImage extends Schema.TaggedError<InvalidImage>()("InvalidImage", {
  message: Schema.String,
  hint: Schema.String
}) {}

interface Size {
  readonly width: number
  readonly height: number
}

const PNG_SIGNATURE = 0x89504e470d0a1a0an
const PNG_IHDR = 0x49484452

const pngSize = (data: DataView): Option.Option<Size> =>
  data.byteLength >= 24 && data.getBigUint64(0) === PNG_SIGNATURE && data.getUint32(12) === PNG_IHDR
    ? Option.some({ width: data.getUint32(16), height: data.getUint32(20) })
    : Option.none()

const JPEG = { prefix: 0xff, start: 0xd8, end: 0xd9, scan: 0xda } as const

/** SOF0..SOF15 hold the frame size, except the three codes in that range used for tables. */
const isFrameHeader = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

const jpegSize = (data: DataView): Option.Option<Size> => {
  const size = data.byteLength
  if (size < 2 || data.getUint8(0) !== JPEG.prefix || data.getUint8(1) !== JPEG.start) return Option.none()
  let offset = 2
  while (offset + 4 <= size && data.getUint8(offset) === JPEG.prefix) {
    while (offset < size && data.getUint8(offset) === JPEG.prefix) offset++
    if (offset + 3 > size) break
    const marker = data.getUint8(offset++)
    const length = data.getUint16(offset)
    if (marker === JPEG.scan || marker === JPEG.end || length < 2 || offset + length > size) break
    if (length >= 8 && isFrameHeader(marker)) return Option.some({ width: data.getUint16(offset + 5), height: data.getUint16(offset + 3) })
    offset += length
  }
  return Option.none()
}

const sizeOf: { readonly [F in Input["format"]]: (data: DataView) => Option.Option<Size> } = { png: pngSize, jpeg: jpegSize }

const invalid = (message: string) => new InvalidImage({ message, hint: "Pass PNG or JPEG image bytes as canonical padded base64" })

/** Check the encoding and read the size from the image header. */
export const prepare = (input: Input): Result.Result<Prepared, InvalidImage> =>
  Result.gen(function*() {
    // The format often comes from an upload, so it is checked and not only typed. The data is never put in a message.
    if (!isInput(input)) return yield* Result.fail(invalid("an image needs a format of png or jpeg and its data as text"))
    const { dataBase64, format } = input
    const notCanonical = () => invalid("image data must be canonical padded base64")
    const bytes = yield* Result.mapError(Base64.decode(dataBase64), notCanonical)
    if (Base64.encode(bytes) !== dataBase64) return yield* Result.fail(notCanonical())
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const { height, width } = yield* Result.fromOption(sizeOf[format](header), () => invalid(`invalid ${format} image header`))
    if (width === 0 || height === 0) return yield* Result.fail(invalid("image dimensions must be positive"))
    return { format, dataBase64, bytes: bytes.length, width, height }
  })
