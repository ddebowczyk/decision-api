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

/** @since 0.1.0 */
export const isOrdered = (u: unknown): u is Ordered => typeof u === "object" && u !== null && OrderedTypeId in u

const writeArray = (arr: ReadonlyArray<Value>, sortPlain: boolean, out: Array<string>): void => {
  out.push("[")
  for (let i = 0; i < arr.length; i++) {
    if (i > 0) out.push(",")
    writeTo(arr[i]!, sortPlain, out)
  }
  out.push("]")
}

const writeOrdered = (entries: ReadonlyArray<readonly [string, Value]>, sortPlain: boolean, out: Array<string>): void => {
  out.push("{")
  for (let i = 0; i < entries.length; i++) {
    const [k, x] = entries[i]!
    if (i > 0) out.push(",")
    out.push(JSON.stringify(k), ":")
    writeTo(x, sortPlain, out)
  }
  out.push("}")
}

const writeSortedObject = (rec: Record<string, Value>, out: Array<string>): void => {
  out.push("{")
  const keys = Object.keys(rec).sort()
  let wrote = false
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    const x = rec[k]
    if (x === undefined) continue
    if (wrote) out.push(",")
    wrote = true
    out.push(JSON.stringify(k), ":")
    writeTo(x, true, out)
  }
  out.push("}")
}

const writePlainObject = (rec: Record<string, Value>, out: Array<string>): void => {
  out.push("{")
  let wrote = false
  for (const k in rec) {
    if (!Object.hasOwn(rec, k)) continue
    const x = rec[k]
    if (x === undefined) continue
    if (wrote) out.push(",")
    wrote = true
    out.push(JSON.stringify(k), ":")
    writeTo(x, false, out)
  }
  out.push("}")
}

const writeTo = (v: Value, sortPlain: boolean, out: Array<string>): void => {
  if (v === null) {
    out.push("null")
    return
  }
  if (typeof v === "string") {
    out.push(JSON.stringify(v))
    return
  }
  if (typeof v === "boolean") {
    out.push(v ? "true" : "false")
    return
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new TypeError(`Wire: non-finite number ${v} cannot be written as JSON`)
    out.push(JSON.stringify(v))
    return
  }
  if (Array.isArray(v)) {
    writeArray(v, sortPlain, out)
    return
  }
  if (isOrdered(v)) {
    writeOrdered(v.entries, sortPlain, out)
    return
  }
  if (sortPlain) {
    writeSortedObject(v as Record<string, Value>, out)
  } else {
    writePlainObject(v as Record<string, Value>, out)
  }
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
  const entries = isOrdered(v) ? v.entries : Object.entries(v as Record<string, Value>)
  return Object.fromEntries(entries.map(([k, x]) => [k, toJson(x)]))
}
