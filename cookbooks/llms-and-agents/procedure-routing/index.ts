/**
 * Route a request to one of several procedures: rule out the ones that cannot
 * apply in code, choose among the rest by the question alone, then run it.
 * Inspired by the procedure registry of https://github.com/doeixd/discern
 * Run: `just cookbook llms-and-agents/procedure-routing`
 */
import { Array, Effect, Match, Record, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { runCookbook } from "../../_shared/runtime.ts"
import { sampleEngine } from "../../_shared/samples.ts"
import rawCriteria from "./criteria.json" with { type: "json" }
import procedures from "./procedures.json" with { type: "json" }
import samples from "./samples.json" with { type: "json" }

interface Request {
  readonly ask: string
  readonly change: { readonly state: string; readonly summary: string; readonly diff: string }
}

type Procedure = keyof typeof procedures

/** What each procedure does. They only describe the work here; none changes anything. */
const run: Readonly<Record<Procedure, (request: Request) => Effect.Effect<string>>> = {
  review: ({ change }) => Effect.succeed(`Reviewed: ${change.summary}`),
  explain: ({ change }) => Effect.succeed(change.summary),
  release: ({ change }) => Effect.succeed(`Released: ${change.summary}`)
}

type Outcome =
  | { readonly _tag: "Ran"; readonly procedure: Procedure; readonly result: string }
  | { readonly _tag: "Clarify"; readonly reason: string }
  | { readonly _tag: "Unavailable"; readonly state: string }

const eligibleProcedures = (state: string): ReadonlyArray<Procedure> =>
  Array.filter(Record.keys(procedures), (id) => Array.contains(procedures[id].states, state))

/** "none" stays on offer even for one procedure: being the only one possible does not make it the one asked for. */
const chooseProcedure = (eligible: ReadonlyArray<Procedure>) =>
  Decision.make("choose-procedure", {
    revision: "1",
    input: Schema.String,
    questions: [
      ["procedure", Q.choice<Procedure | "none">("Which procedure does this request ask for?", [
        ...Array.map(eligible, (id) => [id, procedures[id].description] as const),
        ["none", "None of these procedures does what is asked"]
      ])]
    ]
  })

const routeRequest = Effect.fn("ProcedureRouting.route")(function*(request: Request, criteria: Discern.ChoiceCriteria) {
  const { state } = request.change
  const eligible = eligibleProcedures(state)
  if (!Array.isReadonlyArrayNonEmpty(eligible)) return { _tag: "Unavailable", state } satisfies Outcome
  const { answers } = yield* Engine.decide(chooseProcedure(eligible), request.ask)
  return yield* Match.valueTags(Discern.discernChoiceAnswer(answers.procedure, criteria), {
    Certain: ({ value }): Effect.Effect<Outcome> =>
      value === "none"
        ? Effect.succeed({ _tag: "Clarify", reason: "NoProcedureFits" })
        : Effect.map(run[value](request), (result) => ({ _tag: "Ran", procedure: value, result })),
    Uncertain: ({ reason }): Effect.Effect<Outcome> => Effect.succeed({ _tag: "Clarify", reason: reason._tag }),
    Unanswered: ({ answer }): Effect.Effect<Outcome> => Effect.succeed({ _tag: "Clarify", reason: answer.status })
  })
})

const routeRequests = Effect.fn("ProcedureRouting.routeAll")(function*(requests: ReadonlyArray<Request>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(requests, (request) =>
    Effect.map(routeRequest(request, criteria), (outcome) => ({ ask: request.ask, outcome })), { concurrency: 3 })
})

runCookbook(
  routeRequests(Array.map(samples, ({ request }) => request)),
  sampleEngine(Array.map(samples, ({ answers, request }) => ({ input: request.ask, answers })))
)
