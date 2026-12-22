/**
 * Intelliprompter: tick off a presenter's talking points as live transcript chunks arrive.
 * Original: https://docs.typesafe.ai/cookbooks/intelliprompter
 * Run: `just cookbook search-and-matching/intelliprompter`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const NOTES = [
  { id: "n1", text: "Introduce the zero-output-token architecture" },
  { id: "n2", text: "Show calibrated probabilities and confidence thresholds" },
  { id: "n3", text: "Demonstrate offline testing with FakeEngine" }
] as const

const program = Effect.gen(function*() {
  const transcriptChunks = [
    "Welcome everyone! Today we are looking at decision models that emit zero output tokens.",
    "Because every answer carries calibrated probabilities, your code can threshold confidence directly."
  ]
  const ticked = new Set<string>()
  let transcript = ""

  for (const chunk of transcriptChunks) {
    transcript = transcript.length === 0 ? chunk : `${transcript} ${chunk}`
    const remaining = NOTES.filter((n) => !ticked.has(n.id))
    if (remaining.length === 0) break

    const CheckNotes = Decision.make(`prompter-step-${ticked.size}`, {
      revision: "1",
      input: Schema.Struct({ transcript: Schema.String }),
      questions: remaining.map((n) => [n.id, Q.boolean(`Has the speaker already covered: "${n.text}"?`)] as const) as unknown as readonly [readonly [string, Q.BooleanQuestion], ...readonly [string, Q.BooleanQuestion][]]
    })
    const r = yield* Engine.decide(CheckNotes, { transcript })
    for (const n of remaining) {
      const ans = (r.answers as Record<string, (typeof r.answers)[keyof typeof r.answers]>)[n.id]!
      if (Option.getOrElse(answeredValue(ans), () => 0) >= 0.8) ticked.add(n.id)
    }
  }

  return {
    ticked: NOTES.filter((n) => ticked.has(n.id)).map((n) => n.id),
    remaining: NOTES.filter((n) => !ticked.has(n.id)).map((n) => n.id)
  }
})

const offline = localEngine(({ questionId, input }) => {
  const t = (input as { readonly transcript: string }).transcript.toLowerCase()
  if (questionId === "n1") return t.includes("zero output tokens") ? 0.97 : 0.05
  if (questionId === "n2") return t.includes("calibrated probabilities") ? 0.95 : 0.05
  return t.includes("fakeengine") ? 0.95 : 0.03
})

runCookbook(program, offline)
