/**
 * Re-ranking BM25 shortlist candidates with one Noul question per (query, passage) pair.
 * Original: https://docs.typesafe.ai/cookbooks/rerank_typesafe
 * Run: `just cookbook search-and-matching/rerank`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const Relevance = Decision.make("rerank-relevance", {
  revision: "1",
  input: Schema.Struct({ query: Schema.String, passage: Schema.String }),
  questions: [["relevant", Q.boolean("Does this passage directly answer the legal query?")]]
})

const rerank = Effect.fn("Rerank.scoreShortlist")(function*(
  query: string,
  candidates: ReadonlyArray<{ readonly id: string; readonly bm25Rank: number; readonly passage: string }>
) {
  const scored = yield* Effect.forEach(
    candidates,
    (c) =>
      Engine.decide(Relevance, { query, passage: c.passage }).pipe(
        Effect.map((r) => ({ ...c, relevance: Option.getOrElse(answeredValue(r.answers.relevant), () => 0) }))
      ),
    { concurrency: 8 }
  )
  return [...scored].sort((a, b) => b.relevance - a.relevance)
})

const program = rerank("When does equitable tolling pause a federal statute of limitations?", [
  { id: "case-a", bm25Rank: 1, passage: "The plaintiff filed a motion for summary judgment regarding contract damages." },
  { id: "case-b", bm25Rank: 2, passage: "Equitable tolling pauses the limitations period when extraordinary circumstances prevented timely filing despite diligent pursuit." },
  { id: "case-c", bm25Rank: 3, passage: "Federal courts review jurisdictional questions de novo on appeal." }
])

const offline = localEngine(({ input }) => {
  const passage = (input as { readonly passage: string }).passage.toLowerCase()
  return passage.includes("extraordinary circumstances") ? 0.96 : 0.08
})

runCookbook(program, offline)
