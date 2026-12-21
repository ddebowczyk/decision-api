/**
 * Order-preserving JSON for wire bodies and identities.
 *
 * JavaScript objects list integer-like keys first, so `{ billing, "10", "2" }`
 * serializes as `{"2","10","billing"}`. Providers that read option order from
 * an object's keys need the written order, so wire bodies use `Wire.obj`.
 *
 * @since 0.1.0
 */
import type { Json } from "./Json.ts"

const OrderedTypeId: unique symbol = Symbol.for("@decisions/api/Wire/Ordered")

/**
 * An object whose keys serialize in entry order.
 *
 * @since 0.1.0
 */
export interface Ordered {
  readonly [OrderedTypeId]: typeof OrderedTypeId
  readonly entries: ReadonlyArray<readonly [string, Value]>
}

/** @since 0.1.0 */
export type Value = Json | Ordered | ReadonlyArray<Value> | { readonly [key: string]: Value }

/**
 * Build an object that keeps its entry order when written.
 *
 * @since 0.1.0
 */
export const obj = (entries: ReadonlyArray<readonly [string, Value]>): Ordered => ({ [OrderedTypeId]: OrderedTypeId, entries })

const utf8 = new TextEncoder()

/** UTF-8 length of a text. @since 0.5.0 */
export const byteLength = (text: string): number => utf8.encode(text).length

/** The entries that have a value. @since 0.5.0 */
export const present = (entries: ReadonlyArray<readonly [string, Value | undefined]>): ReadonlyArray<readonly [string, Value]> =>
  entries.filter((entry): entry is readonly [string, Value] => entry[1] !== undefined)

/** @since 0.1.0 */
export const isOrdered = (u: unknown): u is Ordered => typeof u === "object" && u !== null && OrderedTypeId in u

/** `Array.isArray` does not narrow readonly arrays out of a union. */
const isList = (v: Value): v is ReadonlyArray<Value> => Array.isArray(v)

const writeArray = (items: ReadonlyArray<Value>, sortPlain: boolean, out: Array<string>): void => {
  out.push("[")
  for (let i = 0; i < items.length; i++) {
    if (i > 0) out.push(",")
    writeTo(items[i]!, sortPlain, out)
  }
  out.push("]")
}

/** Entries in the order given; those without a value are left out, as `JSON.stringify` does. */
const writeEntries = (entries: ReadonlyArray<readonly [string, Value | undefined]>, sortPlain: boolean, out: Array<string>): void => {
  out.push("{")
  let separator = ""
  for (const [key, value] of entries) {
    if (value === undefined) continue
    out.push(separator, JSON.stringify(key), ":")
    writeTo(value, sortPlain, out)
    separator = ","
  }
  out.push("}")
}

const byKey = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number => a < b ? -1 : a > b ? 1 : 0

const entriesOf = (v: Ordered | { readonly [key: string]: Value }, sortPlain: boolean): ReadonlyArray<readonly [string, Value]> => {
  if (isOrdered(v)) return v.entries
  const entries = Object.entries(v)
  return sortPlain ? entries.sort(byKey) : entries
}

/** One pass into one buffer: every request body and identity goes through here. */
const writeTo = (v: Value, sortPlain: boolean, out: Array<string>): void => {
  if (typeof v === "number" && !Number.isFinite(v)) throw new TypeError(`Wire: non-finite number ${v} cannot be written as JSON`)
  if (v === null || typeof v !== "object") out.push(JSON.stringify(v))
  else if (isList(v)) writeArray(v, sortPlain, out)
  else writeEntries(entriesOf(v, sortPlain), sortPlain, out)
}

const write = (v: Value, sortPlain: boolean): string => {
  const out: Array<string> = []
  writeTo(v, sortPlain, out)
  return out.join("")
}

/**
 * Write a wire body. Ordered objects keep entry order; plain objects keep
 * JavaScript's own key order, as `JSON.stringify` would.
 *
 * @throws TypeError on non-finite numbers.
 * @since 0.1.0
 */
export const stringify = (v: Value): string => write(v, false)

/**
 * Canonical form for hashing: plain-object keys sorted by UTF-16 code units
 * (as RFC 8785), ordered objects and arrays kept in order, numbers in
 * ECMAScript shortest form.
 *
 * @throws TypeError on non-finite numbers.
 * @since 0.1.0
 */
export const canonical = (v: Value): string => write(v, true)

/**
 * Convert to plain JSON for inspection. Ordered objects become plain objects,
 * so integer-like keys may move; use `stringify` for anything sent on the wire.
 *
 * @since 0.1.0
 */
export const toJson = (v: Value): Json => {
  if (v === null || typeof v !== "object") return v
  if (Array.isArray(v)) return v.map(toJson)
  const entries = isOrdered(v) ? v.entries : Object.entries(v)
  return Object.fromEntries(entries.map(([k, x]) => [k, toJson(x)]))
}
