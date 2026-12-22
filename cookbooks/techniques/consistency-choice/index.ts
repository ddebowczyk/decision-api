/**
 * Self-consistency for Choice questions: ask the same moderation question twice
 * (and with permuted option order) to measure decision flip rate without ground-truth labels.
 * Original: https://docs.typesafe.ai/cookbooks/consistency_choice_cookbook
 * Run: `just cookbook techniques/consistency-choice`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const ModForward = Decision.make("mod-forward", {
  revision: "1",
  input: Schema.Struct({ post: Schema.String }),
  questions: [["verdict", Q.choice("Moderation verdict for this post?", ["allow", "warn", "remove"])]]
})

const ModReversed = Decision.make("mod-reversed", {
  revision: "1",
  input: Schema.Struct({ post: Schema.String }),
  questions: [["verdict", Q.choice("Moderation verdict for this post?", ["remove", "warn", "allow"])]]
})

const checkConsistency = Effect.fn("ConsistencyChoice.check")(function*(post: string) {
  const [a, b] = yield* Effect.all([
    Engine.decide(ModForward, { post }),
    Engine.decide(ModReversed, { post })
  ], { concurrency: 2 })
  const first = Option.getOrUndefined(answeredValue(a.answers.verdict))
  const second = Option.getOrUndefined(answeredValue(b.answers.verdict))
  return { post, first, second, consistent: first === second }
})

const program = Effect.forEach(
  [
    "Great match today, well played everyone!",
    "That take is completely clueless, read the docs before posting."
  ],
  checkConsistency,
  { concurrency: 2 }
).pipe(
  Effect.map((rows) => ({
    consistencyRate: rows.filter((r) => r.consistent).length / rows.length,
    rows
  }))
)

const offline = localEngine(({ input }) => {
  const post = (input as { readonly post: string }).post.toLowerCase()
  return post.includes("clueless") ? "warn" : "allow"
})

runCookbook(program, offline)
