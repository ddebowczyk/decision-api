/**
 * Two-stage skill suggestion over an agent skill catalog.
 * Original: https://docs.typesafe.ai/cookbooks/skill_suggestion
 * Run: `just cookbook llms-and-agents/skill-suggestion`
 */
import { Effect, Option, Result, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const SKILLS = [
  ["git-bisect", "Find the commit that introduced a regression using git bisect"],
  ["sql-tuning", "Inspect EXPLAIN plans and add indexes for slow SQL queries"],
  ["docker-debug", "Diagnose crashing containers, logs, and port bindings"],
  ["regex-builder", "Construct and test regular expressions for text parsing"],
  ["none", "No catalog skill clearly applies"]
] as const

const ShortlistDecision = Decision.make("skill-shortlist", {
  revision: "1",
  input: Schema.Struct({ turn: Schema.String }),
  questions: [
    ["skill", Q.choice("Which skill best matches this agent turn?", SKILLS)]
  ]
})

const VerifySkill = Decision.make("skill-verify", {
  revision: "1",
  input: Schema.Struct({ turn: Schema.String, candidate: Schema.String, description: Schema.String }),
  questions: [
    ["applies", Q.boolean("Does this skill directly solve the user's request without stretching its scope?")]
  ]
})

interface Criteria {
  readonly shortlist: Discern.ChoiceCriteria
  readonly verify: Discern.ProbabilityBand
}

const suggestSkill = Effect.fn("SkillSuggestion.suggest")(function*(turn: string, { shortlist, verify }: Criteria) {
  const { skill } = (yield* Engine.decide(ShortlistDecision, { turn })).answers
  const stage1Prob = Option.getOrNull(topProbability(skill))
  const picked = Discern.certainValue(Discern.discernChoiceAnswer(skill, shortlist))
  if (Option.isNone(picked) || picked.value === "none") {
    return { turn, suggestion: null, stage1Prob, verifiedProb: null }
  }
  const description = SKILLS.find(([id]) => id === picked.value)?.[1] ?? ""
  const { applies } = (yield* Engine.decide(VerifySkill, { turn, candidate: picked.value, description })).answers
  const verified = Discern.certainValue(Discern.discernBooleanAnswer(applies, verify))
  return {
    turn,
    suggestion: Option.contains(verified, true) ? picked.value : null,
    stage1Prob,
    verifiedProb: Option.getOrNull(answeredValue(applies))
  }
})

const suggestSkills = Effect.fn("SkillSuggestion.suggestAll")(function*(turns: ReadonlyArray<string>) {
  const criteria: Criteria = yield* Effect.fromResult(Result.all({
    shortlist: Discern.decodeChoiceCriteria(rawCriteria.shortlist),
    verify: Discern.decodeProbabilityBand(rawCriteria.verify)
  }))
  return yield* Effect.forEach(turns, (turn) => suggestSkill(turn, criteria), { concurrency: 2 })
})

const program = suggestSkills([
  "Our Postgres order lookup suddenly takes 4 seconds — help me inspect the query plan.",
  "Write me a haiku about rainy Tuesdays.",
  "[verification refused] Tune this Postgres query."
])

const offline = localEngine(({ definition, input }) => {
  if (definition.name === "skill-shortlist") {
    const turn = (input as { readonly turn: string }).turn.toLowerCase()
    if (turn.includes("postgres")) {
      return FakeEngine.distribution({ "git-bisect": 0.02, "sql-tuning": 0.91, "docker-debug": 0.02, "regex-builder": 0.02, none: 0.03 })
    }
    return FakeEngine.distribution({ "git-bisect": 0.04, "sql-tuning": 0.04, "docker-debug": 0.04, "regex-builder": 0.04, none: 0.84 })
  }
  const { candidate, turn } = input as { readonly candidate: string; readonly turn: string }
  if (turn.includes("[verification refused]")) return FakeEngine.refused("content policy")
  return candidate === "sql-tuning" ? 0.94 : 0.12
})

runCookbook(program, offline)
