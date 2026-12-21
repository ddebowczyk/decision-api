/**
 * JSON value types shared by definitions, wire bodies and identities.
 *
 * @since 0.1.0
 */
import { Option } from "effect"
import { stringify } from "./Wire.ts"

/** @since 0.1.0 */
export type Json = string | number | boolean | null | JsonArray | JsonObject

/** @since 0.1.0 */
export interface JsonArray extends ReadonlyArray<Json> {}

/** @since 0.1.0 */
export interface JsonObject {
  readonly [key: string]: Json
}

/** @since 0.1.0 */
export const isJsonObject = (u: unknown): u is JsonObject =>
  typeof u === "object" && u !== null && !Array.isArray(u)

/** An own field of a string-keyed object. @internal */
export const fieldOf = <A>(fields: { readonly [key: string]: A }, key: string): Option.Option<A> =>
  Object.hasOwn(fields, key) ? Option.some(fields[key] as A) : Option.none()

/**
 * A copy that its former owner cannot change. A decision reads its state on
 * every attempt, so it must not share it with the caller. Goes through text
 * because `structuredClone` refuses the proxies that state libraries use.
 *
 * @throws on what JSON cannot hold: non-finite numbers, functions, cycles.
 * @internal
 */
export const ownCopy = (json: Json): Json => typeof json === "object" && json !== null ? JSON.parse(stringify(json)) : json
