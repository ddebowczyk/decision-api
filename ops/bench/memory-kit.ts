/** What the memory soaks share: limits, a heap reading and an engine over canned replies. */
import { readFileSync } from "node:fs"
import { Effect, Layer, Redacted } from "../../packages/api/node_modules/effect/dist/index.js"
import { HttpClient, HttpClientResponse } from "../../packages/api/node_modules/effect/dist/http/index.js"
import { Engine } from "../../packages/api/src/index.ts"
import { Provider } from "../../packages/api/src/providers/index.ts"

export type ReplyName = "ok" | "busy" | "denied" | "junk" | "unanswered" | "silent"
export interface Row {
  readonly name: string
  readonly measured: number
  readonly limit: string
  readonly ok: boolean
}

export const limits = JSON.parse(readFileSync(new URL("./memory-limits.json", import.meta.url), "utf8"))

const collectGarbage = (globalThis as { readonly gc?: () => void }).gc
if (collectGarbage === undefined) throw new Error("memory-soak needs node --expose-gc")
/** Bytes in use after collection. Request and response bytes live in array buffers, outside `heapUsed`. */
export const bytesInUse = (): number => {
  collectGarbage()
  collectGarbage()
  const { arrayBuffers, heapUsed } = process.memoryUsage()
  return heapUsed + arrayBuffers
}

/** Requests made through any engine built here. */
export const traffic = { requests: 0 }

/** An HTTP client that answers from `replies` in turn and keeps nothing. */
export const client = (replies: ReadonlyArray<ReplyName>) => {
  let sent = 0
  return Layer.succeed(HttpClient.HttpClient, HttpClient.make((request) => {
    traffic.requests++
    const name = replies[sent++ % replies.length]!
    if (name === "silent") return Effect.never
    const { body, status } = limits.replies[name]
    return Effect.sync(() => HttpClientResponse.fromWeb(request, new Response(JSON.stringify(body), { status })))
  }))
}

export const engine = (replies: ReadonlyArray<ReplyName>, options = {}) => {
  const provider = Provider.typesafe({ apiKey: Redacted.make("synthetic"), retry: { times: 20, base: "1 millis", max: "1 millis" }, ...options })
  return Engine.layerFor(provider).pipe(Layer.provide(client(replies)))
}
