/**
 * Decision-driven web search loop: whether to search, which results to read,
 * whether a question is ambiguous, and when enough evidence has been gathered.
 * Original: https://docs.typesafe.ai/cookbooks/web_search_answers
 * Run: `just cookbook search-and-matching/web-search-answers`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const SearchGate = Decision.make("web-search-gate", {
  revision: "1",
  input: Schema.Struct({ question: Schema.String }),
  questions: [
    ["needsSearch", Q.boolean("Does answering this question require fresh or external web search results?")],
    ["ambiguous", Q.boolean("Does this question have two distinct plausible meanings that need disambiguation?")]
  ]
})

const EnoughEvidence = Decision.make("web-search-stop", {
  revision: "1",
  input: Schema.Struct({ question: Schema.String, snippetsRead: Schema.Array(Schema.String) }),
  questions: [
    ["sufficient", Q.boolean("Do the snippets read so far contain enough verified evidence to answer the question?")]
  ]
})

const program = Effect.gen(function*() {
  const question = "What is the current Effect TS 4.1 patch version?"
  const gate = yield* Engine.decide(SearchGate, { question })
  const needsSearch = Option.getOrElse(answeredValue(gate.answers.needsSearch), () => 1) >= 0.5
  const ambiguous = Option.getOrElse(answeredValue(gate.answers.ambiguous), () => 0) >= 0.7

  const fakeHits = [
    "Effect 4.1.7 released with Reducer and Struct.makeReducer.",
    "Effect blog post introducing v4 architecture."
  ]
  const read: Array<string> = []
  if (needsSearch) {
    for (const snippet of fakeHits) {
      read.push(snippet)
      const check = yield* Engine.decide(EnoughEvidence, { question, snippetsRead: read })
      if (Option.getOrElse(answeredValue(check.answers.sufficient), () => 0) >= 0.85) break
    }
  }
  return { question, needsSearch, ambiguous, snippetsRead: read.length, stoppedEarly: read.length < fakeHits.length }
})

const offline = localEngine(({ definition, questionId }) => {
  if (definition.name === "web-search-gate") return questionId === "needsSearch" ? 0.96 : 0.05
  return 0.94
})

runCookbook(program, offline)
