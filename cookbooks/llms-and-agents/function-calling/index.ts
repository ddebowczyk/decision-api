/**
 * Function calling with confidence-gated System One decisions.
 * Original: https://docs.typesafe.ai/cookbooks/function_calling
 * Run: `just cookbook llms-and-agents/function-calling` (add `--live` for TypeSafe Jev)
 */
import { Effect, Match, Option, Schema } from "effect"
import { type Answer, Decision, Engine, type Evidence, Q } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"
import rawCriteria from "./criteria.json" with { type: "json" }

const ToolCallDecision = Decision.make("trading-tool-call", {
  revision: "1",
  input: Schema.Struct({ request: Schema.String }),
  questions: [
    ["tool", Q.choice("Which trading function should handle this request?", [
      ["place_order", "Buy or sell shares of a ticker"],
      ["get_quote", "Check current stock price or market data"],
      ["cancel_order", "Cancel an existing open order"],
      ["none", "Not a supported trading action"]
    ])],
    ["side", Q.choice("If placing an order, which side?", ["buy", "sell", "n/a"])],
    ["ticker", Q.choice("Which supported ticker is referenced?", ["AAPL", "MSFT", "NVDA", "GOOG", "unknown"])],
    ["orderType", Q.choice("Which order type?", ["market", "limit", "n/a"])]
  ]
})

type Dispatch =
  | { readonly _tag: "Execute"; readonly tool: string; readonly args: Record<string, string>; readonly confidence: number | null }
  | { readonly _tag: "Clarify"; readonly reason: string; readonly confidence: number | null }

type ToolAnswers = Decision.Answers<typeof ToolCallDecision>

/** Whether the tool was chosen clearly enough. `Ready` says nothing about its arguments. */
export const gateTool = (answers: ToolAnswers, criteria: Discern.ChoiceCriteria) =>
  Match.valueTags(Discern.discernChoiceAnswer(answers.tool, criteria), {
    Certain: ({ value }) =>
      Match.value(value).pipe(
        Match.when("none", () => ({ _tag: "Clarify", reason: "Unsupported" } as const)),
        Match.orElse((tool) => ({ _tag: "Ready", tool } as const))
      ),
    Uncertain: ({ reason }) => ({ _tag: "Clarify", reason: reason._tag } as const),
    Unanswered: ({ answer }) => ({ _tag: "Clarify", reason: answer.status } as const)
  })

/** An argument the model chose; none when it is unanswered or the option that stands for "not given". */
const givenArgument = (answer: Answer.Answer<string, Evidence.Evidence>, notGiven: string): Option.Option<string> =>
  Option.filter(answeredValue(answer), (value) => value !== notGiven)

type Tool = Extract<ReturnType<typeof gateTool>, { readonly _tag: "Ready" }>["tool"]

/** The arguments of a tool; none when a required one is missing. */
const toolArguments = (tool: Tool, answers: ToolAnswers): Option.Option<Record<string, string>> => {
  const side = givenArgument(answers.side, "n/a")
  const ticker = givenArgument(answers.ticker, "unknown")
  const orderType = givenArgument(answers.orderType, "n/a")
  return Match.value(tool).pipe(
    Match.when("place_order", () => Option.all({ side, ticker, orderType })),
    Match.when("get_quote", () => Option.all({ ticker })),
    Match.when("cancel_order", () => Option.some({})),
    Match.exhaustive
  )
}

const dispatch = (answers: ToolAnswers, criteria: Discern.ChoiceCriteria): Dispatch => {
  const confidence = Option.getOrNull(topProbability(answers.tool))
  return Match.valueTags(gateTool(answers, criteria), {
    Clarify: ({ reason }): Dispatch => ({ _tag: "Clarify", reason, confidence }),
    Ready: ({ tool }) =>
      Option.match(toolArguments(tool, answers), {
        onNone: (): Dispatch => ({ _tag: "Clarify", reason: `Missing or unsupported arguments for ${tool}`, confidence }),
        onSome: (args): Dispatch => ({ _tag: "Execute", tool, args, confidence })
      })
  })
}

const dispatchRequests = Effect.fn("FunctionCalling.dispatch")(function*(requests: ReadonlyArray<string>) {
  const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(rawCriteria))
  return yield* Effect.forEach(requests, (request) =>
    Engine.decide(ToolCallDecision, { request }).pipe(
      Effect.map(({ answers }) => ({ request, action: dispatch(answers, criteria) }))
    ), { concurrency: 3 })
})

const program = dispatchRequests([
  "Buy AAPL at market price right now",
  "What is NVDA trading at?",
  "Transfer money to my checking account",
  "Buy TSLA at market price right now",
  "Buy AAPL",
  "What is TSLA trading at?",
  "[label only] Buy AAPL at market price",
  "[unclear] Buy AAPL at market price",
  "[refused] Buy AAPL at market price"
])

const offline = localEngine(({ questionId, input }) => {
  const text = (input as { readonly request: string }).request.toLowerCase()
  if (questionId === "tool") {
    if (text.includes("[label only]")) return "place_order"
    if (text.includes("[unclear]")) return FakeEngine.distribution({ place_order: 0.6, get_quote: 0.4, cancel_order: 0, none: 0 })
    if (text.includes("[refused]")) return FakeEngine.refused("content policy")
    if (text.includes("buy")) return FakeEngine.distribution({ place_order: 0.96, get_quote: 0.02, cancel_order: 0.01, none: 0.01 })
    if (text.includes("trading")) return FakeEngine.distribution({ place_order: 0.02, get_quote: 0.95, cancel_order: 0.01, none: 0.02 })
    return FakeEngine.distribution({ place_order: 0.05, get_quote: 0.05, cancel_order: 0.05, none: 0.85 })
  }
  if (questionId === "side") return text.includes("buy") ? "buy" : "n/a"
  if (questionId === "ticker") return text.includes("aapl") ? "AAPL" : text.includes("nvda") ? "NVDA" : "unknown"
  return text.includes("market") ? "market" : "n/a"
})

runCookbook(program, offline)
