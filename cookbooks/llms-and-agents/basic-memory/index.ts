/**
 * Simple memory system: decide which turns are worth storing and inject them later.
 * Original: https://docs.typesafe.ai/cookbooks/basic_memory
 * Run: `just cookbook llms-and-agents/basic-memory`
 */
import { Effect, Option, Ref, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const MemoryWorthiness = Decision.make("memory-worthiness", {
  revision: "1",
  input: Schema.Struct({ userMessage: Schema.String, assistantReply: Schema.String }),
  questions: [
    ["remember", Q.boolean("Does this exchange contain a durable user preference, fact, or constraint worth remembering?")],
    ["category", Q.choice("What kind of memory is this?", ["preference", "fact", "constraint", "ephemeral"])]
  ]
})

interface MemoryEntry {
  readonly category: string
  readonly content: string
}

const program = Effect.gen(function*() {
  const store = yield* Ref.make<ReadonlyArray<MemoryEntry>>([])
  const turns = [
    { userMessage: "Always format TypeScript examples using Effect TS 4.1+.", assistantReply: "Noted, I will use Effect TS 4.1+." },
    { userMessage: "What is 2 + 2?", assistantReply: "4." },
    { userMessage: "Our production cluster runs in eu-central-1.", assistantReply: "Got it — eu-central-1." }
  ]

  for (const turn of turns) {
    const r = yield* Engine.decide(MemoryWorthiness, turn)
    const prob = Option.getOrElse(answeredValue(r.answers.remember), () => 0)
    const category = Option.getOrElse(answeredValue(r.answers.category), () => "ephemeral")
    if (prob >= 0.75 && category !== "ephemeral") {
      yield* Ref.update(store, (xs) => [...xs, { category, content: turn.userMessage }])
    }
  }

  return { storedMemories: yield* Ref.get(store) }
})

const offline = localEngine(({ questionId, input }) => {
  const msg = (input as { readonly userMessage: string }).userMessage.toLowerCase()
  if (questionId === "remember") return msg.includes("2 + 2") ? 0.04 : 0.95
  if (msg.includes("format")) return "preference"
  if (msg.includes("eu-central")) return "fact"
  return "ephemeral"
})

runCookbook(program, offline)
