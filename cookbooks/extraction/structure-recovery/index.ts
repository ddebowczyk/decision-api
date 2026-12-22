/**
 * Structure recovery: stitch hard-wrapped lines, then classify each block into Markdown.
 * Original: https://docs.typesafe.ai/cookbooks/autoformat
 * Run: `just cookbook extraction/structure-recovery`
 */
import { Effect, Match, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const StitchLine = Decision.make("stitch-line", {
  revision: "1",
  input: Schema.Struct({ prev: Schema.String, next: Schema.String }),
  questions: [["join", Q.boolean("Is `next` a hard-wrapped continuation of `prev` in the same paragraph?")]]
})

const ClassifyBlock = Decision.make("classify-block", {
  revision: "1",
  input: Schema.Struct({ block: Schema.String }),
  questions: [["kind", Q.choice("What Markdown block type is this?", ["heading", "bullet", "code", "paragraph"])]]
})

const recoverMarkdown = Effect.fn("StructureRecovery.recover")(function*(lines: ReadonlyArray<string>) {
  // Stage 1: decide which adjacent lines join
  const joins = yield* Effect.forEach(
    lines.slice(1).map((next, i) => ({ prev: lines[i]!, next })),
    (pair) => Engine.decide(StitchLine, pair).pipe(Effect.map((r) => Option.getOrElse(answeredValue(r.answers.join), () => 0) >= 0.7)),
    { concurrency: 4 }
  )
  const blocks: Array<string> = lines.length > 0 ? [lines[0]!] : []
  joins.forEach((shouldJoin, i) => {
    const line = lines[i + 1]!
    if (shouldJoin) blocks[blocks.length - 1] = `${blocks[blocks.length - 1]!} ${line}`
    else blocks.push(line)
  })

  // Stage 2: classify each block concurrently
  const formatted = yield* Effect.forEach(
    blocks,
    (block) =>
      Engine.decide(ClassifyBlock, { block }).pipe(
        Effect.map((r) =>
          Match.value(Option.getOrElse(answeredValue(r.answers.kind), () => "paragraph")).pipe(
            Match.when("heading", () => `## ${block}`),
            Match.when("bullet", () => `- ${block.replace(/^[-*]\s*/, "")}`),
            Match.when("code", () => `\`\`\`\n${block}\n\`\`\``),
            Match.orElse(() => block)
          )
        )
      ),
    { concurrency: 4 }
  )
  return { blocks, markdown: formatted.join("\n\n") }
})

const program = recoverMarkdown([
  "Release Notes",
  "This release adds native Gemini",
  "and OpenAI Decisions support.",
  "pnpm add @decisions/api"
])

const offline = localEngine(({ definition, input }) => {
  if (definition.name === "stitch-line") {
    const { prev } = input as { readonly prev: string }
    return prev.includes("native Gemini") ? 0.96 : 0.04
  }
  const { block } = input as { readonly block: string }
  if (block === "Release Notes") return "heading"
  if (block.startsWith("pnpm ")) return "code"
  return "paragraph"
})

runCookbook(program, offline)
