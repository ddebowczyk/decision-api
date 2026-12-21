import { Option, Schema } from "effect"

/** Bounding box edges as fractions of the image dimensions. */
export interface Box {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

const Edge = Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))
const decodeEdges = Schema.decodeUnknownOption(Schema.Struct({ top: Edge, bottom: Edge, left: Edge, right: Edge }))

/** A box whose edges are in order and inside the image. */
export const decode = (value: unknown): Option.Option<Box> =>
  Option.filter(decodeEdges(value), (b) => b.top < b.bottom && b.left < b.right)
