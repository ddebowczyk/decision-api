/**
 * Concurrent Twitch chat moderation: hide insults/spam/backseating, blur spoilers, highlight questions.
 * Original: https://docs.typesafe.ai/cookbooks/twitch_chat_filter
 * Run: `just cookbook classification/twitch-chat-filter`
 */
import { Effect, Option, Record, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const ChatModeration = Decision.make("twitch-chat-filter", {
  revision: "1",
  input: Schema.Struct({ user: Schema.String, message: Schema.String }),
  questions: [
    ["hide", Q.boolean("Is this message an insult, spam, or unsolicited backseat gaming advice?")],
    ["spoiler", Q.boolean("Does this message contain a story or boss spoiler for the game?")],
    ["question", Q.boolean("Is this a genuine question addressed to the streamer?")]
  ]
})

type Display = "hide" | "blur-spoiler" | "highlight-question" | "show"

const moderate = Effect.fn("TwitchFilter.moderate")(function*(msg: { readonly user: string; readonly message: string }) {
  const r = yield* Engine.decide(ChatModeration, msg)
  const hide = answeredValue(r.answers.hide)
  const spoiler = answeredValue(r.answers.spoiler)
  const question = answeredValue(r.answers.question)

  // A safety check without an answer counts as a hit: never show what nobody judged.
  const display: Display =
    Option.getOrElse(hide, () => 1) >= 0.7 ? "hide"
    : Option.getOrElse(spoiler, () => 1) >= 0.65 ? "blur-spoiler"
    : Option.getOrElse(question, () => 0) >= 0.75 ? "highlight-question"
    : "show"

  return { ...msg, display, scores: Record.map({ hide, spoiler, question }, Option.getOrNull) }
})

const program = Effect.forEach(
  [
    { user: "troll99", message: "Uninstall already, you missed the obvious lever!" },
    { user: "lorefan", message: "Wait until you find out the mentor is the final boss!" },
    { user: "curious", message: "What microphone arm are you using today?" },
    { user: "viewer1", message: "GGs that parry was clean!" },
    { user: "newacct", message: "[safety check refused] borderline insult" },
    { user: "hinter", message: "[spoiler check refused] so that is who the mentor was" }
  ],
  moderate,
  { concurrency: 4 }
)

const offline = localEngine(({ questionId, input }) => {
  const text = (input as { readonly message: string }).message.toLowerCase()
  if (questionId === "hide" && text.includes("[safety check refused]")) return FakeEngine.refused("content policy")
  if (questionId === "spoiler" && text.includes("[spoiler check refused]")) return FakeEngine.refused("content policy")
  if (questionId === "hide") return text.includes("uninstall") ? 0.94 : 0.03
  if (questionId === "spoiler") return text.includes("final boss") ? 0.96 : 0.02
  return text.includes("?") ? 0.91 : 0.05
})

runCookbook(program, offline)
