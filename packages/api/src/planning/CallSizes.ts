/**
 * Sizes of the calls one request could be divided into, without encoding the
 * state for each. A call that asks one question is its frame (the call without
 * questions) plus that question's share, and a share does not depend on the
 * state. So the frame is encoded once, and each question once.
 */
import { Function } from "effect"
import { bodyOf, type CallSpec, type Codec } from "../wire/Codec.ts"
import { byteLength } from "../wire/Wire.ts"

type Base = Omit<CallSpec, "questions">
type Asked = CallSpec["questions"][number]

export interface CallSizes {
  readonly codec: Codec
  readonly base: Base
  /** UTF-8 bytes of the body that asks these questions, exactly as it would be sent. */
  readonly body: (questions: ReadonlyArray<Asked>) => number
  /** The same request without its images, whose bytes say nothing about tokens. */
  readonly textOnly: () => CallSizes
}

export const callSizes = (codec: Codec, base: Base): CallSizes => {
  const sizeOf = (spec: CallSpec): number => byteLength(bodyOf(codec, spec))
  const frameOf = Function.memoize((of: Base) => sizeOf({ ...of, questions: [] }))
  const blank: Base = { model: base.model, state: "" }
  const shareOf = Function.memoize((question: Asked) => sizeOf({ ...blank, questions: [question] }) - frameOf(blank))
  const textOnly = Function.memoize(({ images: _, ...text }: Base) => callSizes(codec, text))
  return {
    codec,
    base,
    // Shares are not added up for several questions: a codec may name a question by its position.
    body: (questions) => {
      const [first, ...rest] = questions
      return first !== undefined && rest.length === 0 ? frameOf(base) + shareOf(first) : sizeOf({ ...base, questions })
    },
    textOnly: () => textOnly(base)
  }
}
