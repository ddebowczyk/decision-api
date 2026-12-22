/** `topProbability` reads distributions only; a provider's own confidence is never a probability. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { topProbability } from "../_shared/runtime.ts"

const Pick = Decision.make("pick", { revision: "1", input: Schema.String, questions: [["team", Q.choice("Which team?", ["a", "b"])]] })

const teamAnswer = (canned: FakeEngine.Canned) =>
  Effect.runPromise(Engine.decide(Pick, "x").pipe(Effect.map((r) => r.answers.team), Effect.provide(FakeEngine.layer({ team: canned }))))

test("a distribution gives its largest probability, not the native confidence", async () => {
  const answer = await teamAnswer(FakeEngine.distribution({ a: 0.7, b: 0.3 }, { confidence: 0.99 }))
  assert.deepEqual(topProbability(answer), Option.some(0.7))
})

test("a label without a distribution has no probability, whatever the native confidence", async () => {
  const answer = await teamAnswer("a")
  assert.equal(answer.status, "answered")
  assert.deepEqual(topProbability({ ...answer, native: { ...answer.native, confidence: 0.99 } }), Option.none())
})

test("a refusal has no probability", async () => {
  assert.deepEqual(topProbability(await teamAnswer(FakeEngine.refused())), Option.none())
})
