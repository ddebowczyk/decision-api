/**
 * Decide over a long stream in constant memory: bounded concurrency, results
 * handled one by one, and attempts sent to a sink instead of collected.
 * No network. Run with `just example stream`.
 */
import { Console, Effect, Schema, Stream } from "effect"
import { Decision, Engine, Ledger, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"

const Spam = Decision.make("spam", { revision: "1", input: Schema.String, questions: [["spam", Q.boolean("Is this spam?")]] })

const messages = Stream.range(1, 1000).pipe(Stream.map((i) => `message ${i}`))

/** Write attempts where they belong (a log, a table); keep none. */
const toSink: Ledger.Service = {
  record: (entry) => entry.outcome === "ok" ? Effect.void : Effect.logWarning(entry.error?.message)
}

const program = messages.pipe(
  Stream.mapEffect((message) => Engine.decide(Spam, message), { concurrency: 8 }),
  Stream.runFold(() => 0, (count, result) => result.answers.spam.status === "answered" ? count + 1 : count),
  Effect.flatMap((count) => Console.log(`answered ${count}`)),
  Effect.provideService(Ledger.Ledger, toSink),
  Effect.provide(FakeEngine.layer({ spam: 0.2 }))
)

Effect.runFork(program)
