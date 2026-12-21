import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted, Result, Schema } from "effect"
import {
  Capabilities, type Codec, Decision, Deployment, Engine, GeminiDecisions, Planner, Q, Validate, Wire
} from "../../src/index.ts"
import * as Image from "../../src/domain/Image.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"
import { redImage, Visual } from "../fixtures/visual.ts"
import * as Fixture from "../fixtures/wire.ts"

const probe: Codec.CallSpec = {
  model: "gemini-decision-2",
  state: "I was charged twice for my order. Please refund it.",
  questions: [
    { id: "refund", question: Q.boolean("Is the customer asking for money back?") },
    { id: "team", question: Q.choice("Which team?", [["billing", "Payments"], ["technical", "Bugs"], ["sales", "Sales"]]) },
    { id: "urgency", question: Q.score("How urgent?", ["Routine", "Soon", "Immediate"]) }
  ]
}

const decode = (spec: Codec.CallSpec, body: unknown): Codec.Decoded => {
  const r = GeminiDecisions.codec.decode(spec, body)
  if (Result.isFailure(r)) return assert.fail(r.failure.message)
  return r.success
}

const value = (spec: Codec.CallSpec, d: Codec.Decoded, id: string): unknown => {
  const a = d.answers.get(id)
  if (a?._tag !== "Candidate") return assert.fail(`no candidate for ${id}: ${a?._tag}`)
  const v = Validate.answer(spec.questions.find((x) => x.id === id)!.question, a.candidate, Deployment.gemini.tolerance)
  if (v._tag !== "Valid") return assert.fail(v.problem)
  return v.value
}

describe("GeminiDecisions.encode", () => {
  it("encodes noul, choice, and score in wire order", () => {
    const spec: Codec.CallSpec = {
      model: "gemini-decision-2",
      state: "Customer returned the sweater.",
      questions: [
        {
          id: "defect",
          question: Q.boolean("Product defect?", {
            true: "Broken or faulty.",
            false: "Preference or sizing."
          })
        },
        { id: "queue", question: Q.choice("Which queue?", [["10", "First"], "2"]) },
        { id: "severity", question: Q.score("How severe?", [["low", "Minor"], "high"]) }
      ]
    }
    assert.strictEqual(
      Wire.stringify(GeminiDecisions.codec.encode(spec)),
      `{"model":"gemini-decision-2","input":"Customer returned the sweater.","questions":{"defect":{"type":"noul","instructions":"Product defect?","criteria":{"true_description":"Broken or faulty.","false_description":"Preference or sizing."}},"queue":{"type":"choice","instructions":"Which queue?","criteria":{"10":"First","2":""}},"severity":{"type":"score","instructions":"How severe?","criteria":["low: Minor","high"]}}}`
    )
  })

  it("encodes text and inline image blocks", () => {
    const preparedRed = Result.getOrThrow(Image.prepare(redImage))
    const spec: Codec.CallSpec = {
      model: "gemini-decision-2",
      state: "Inspect the photo.",
      images: [preparedRed],
      questions: [{ id: "red", question: Q.boolean("Is it red?") }]
    }
    assert.deepStrictEqual(JSON.parse(Wire.stringify(GeminiDecisions.codec.encode(spec))), {
      model: "gemini-decision-2",
      input: [
        { type: "text", text: "Inspect the photo." },
        { type: "image", data: redImage.dataBase64, mime_type: "image/png" }
      ],
      questions: {
        red: { type: "noul", instructions: "Is it red?" }
      }
    })
  })

  it("omits empty text block when only images are present", () => {
    const preparedRed = Result.getOrThrow(Image.prepare(redImage))
    const spec: Codec.CallSpec = {
      model: "gemini-decision-2",
      state: "",
      images: [preparedRed],
      questions: [{ id: "red", question: Q.boolean("Is it red?") }]
    }
    const body = JSON.parse(Wire.stringify(GeminiDecisions.codec.encode(spec)))
    assert.deepStrictEqual(body.input, [{ type: "image", data: redImage.dataBase64, mime_type: "image/png" }])
  })

  it("refuses object state, which needs the stringify-state lowering", () => {
    assert.throws(() => GeminiDecisions.codec.encode({ ...probe, state: { a: 1 } }), /stringify-state/)
  })
})

describe("GeminiDecisions.decode", () => {
  it("decodes the documented noul, choice, score, and usage shape", () => {
    const d = decode(probe, Fixture.json("gemini-doc-200"))
    assert.isNull(d.reportedModel)
    assert.strictEqual(value(probe, d, "refund"), 0.985)
    assert.strictEqual(value(probe, d, "team"), "billing")
    assert.closeTo(value(probe, d, "urgency") as number, 0.82 + 2 * 0.15, 1e-12)
    assert.strictEqual(d.answers.get("urgency")?.native.confidence, 0.73)
    assert.deepStrictEqual([d.usage.inputTokens, d.usage.outputTokens, d.usage.totalTokens], [128, 0, 128])
  })

  it("maps prompt_feedback.block_reason to Refused for every unanswered question", () => {
    const d = decode(probe, {
      answers: {},
      prompt_feedback: { block_reason: "safety", block_reason_message: "Blocked by safety filter" }
    })
    for (const id of ["refund", "team", "urgency"]) {
      const a = d.answers.get(id)
      assert.strictEqual(a?._tag, "Refused")
      if (a?._tag === "Refused") assert.strictEqual(a.reason, "Blocked by safety filter")
    }
  })

  it("marks mismatched answer type as Malformed", () => {
    const d = decode(probe, {
      answers: { refund: { type: "choice", choice: "yes", probabilities: { yes: 1 } } }
    })
    assert.strictEqual(d.answers.get("refund")?._tag, "Malformed")
  })

  it("fails with CodecError on an error envelope without answers or prompt_feedback", () => {
    assert.isTrue(Result.isFailure(GeminiDecisions.codec.decode(probe, Fixture.json("gemini-400-safety"))))
  })
})

describe("GeminiDecisions preflight and capabilities", () => {
  it("declares both gemini-decision-2 and gemini-decision-1 with image support", () => {
    for (const model of ["gemini-decision-2", "gemini-decision-1"]) {
      const decl = Capabilities.get(Capabilities.builtIn, "gemini", model)
      assert.isDefined(decl)
      assert.strictEqual(decl?.features["images"]?.support, "supported")
      assert.strictEqual(decl?.features["images"]?.adapterSupport, "supported")
    }
  })

  it("rejects empty text input with no images", () => {
    const D = Decision.make("empty", { revision: "1", input: Schema.String, questions: [["ok", Q.boolean("ok?")]] })
    const p = Planner.plan(Effect.runSync(Decision.prepare(D, "")), Deployment.gemini)
    assert.isTrue(Result.isFailure(p) && p.failure.reason === "provider-constraint")
  })

  it("rejects question keys outside [A-Za-z0-9_-]{1,64} unless wireIds is neutral", () => {
    const D = Decision.make("bad-key", { revision: "1", input: Schema.String, questions: [["bad.key", Q.boolean("ok?")]] })
    const prepared = Effect.runSync(Decision.prepare(D, "hello"))
    const bad = Planner.plan(prepared, Deployment.gemini)
    assert.isTrue(Result.isFailure(bad) && bad.failure.reason === "provider-constraint")
    const good = Planner.plan(prepared, Deployment.gemini, { wireIds: "neutral" })
    assert.isTrue(Result.isSuccess(good))
  })

  it("rejects choice options with leading/trailing spaces", () => {
    const D = Decision.make("bad-opt", {
      revision: "1",
      input: Schema.String,
      questions: [["c", Q.choice("which?", [" ok", "no"])]]
    })
    const p = Planner.plan(Effect.runSync(Decision.prepare(D, "hello")), Deployment.gemini)
    assert.isTrue(Result.isFailure(p) && p.failure.reason === "provider-constraint")
  })
})

describe("Engine on Gemini", () => {
  const key = Redacted.make("test-gemini-key")

  it.effect("sends x-goog-api-key to /v1beta/decisions and decodes answers", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      assert.strictEqual(req!.url, "https://generativelanguage.googleapis.com/v1beta/decisions")
      assert.strictEqual(req!.headers["x-goog-api-key"], "<redacted>")
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.strictEqual(r.answers.team.status, "answered")
      assert.strictEqual(r.answers.urgency.status, "answered")
      if (r.answers.team.status === "answered") assert.strictEqual(r.answers.team.value, "billing")
      assert.strictEqual(r.attempts[0]!.requestId, "goog-req-123")
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.gemini({ apiKey: key, allow: ["stringify-state"], retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            headers: { "x-goog-request-id": "goog-req-123" },
            body: Fixture.json("gemini-doc-200")
          }]))
        )
      )
    ))

  it.effect("supports pinned gemini-decision-1 and inline images", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Visual, "Check color", { images: [redImage] })
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.model, "gemini-decision-1")
      assert.strictEqual(sent.input[1].type, "image")
      assert.strictEqual(sent.input[1].mime_type, "image/png")
      assert.strictEqual(r.answers.red.status, "answered")
      assert.deepStrictEqual(r.answers.red.origin.request, { images: 1 })
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.gemini({ apiKey: key, model: "gemini-decision-1", retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: { answers: { red: { type: "noul", noul: 0.99, confidence: 0.99 } } }
          }]))
        )
      )
    ))

  it.effect("surfaces Google 400 safety errors and 401 auth errors", () =>
    Effect.gen(function*() {
      const e400 = yield* Effect.flip(Engine.decide(Visual, "blocked"))
      assert.strictEqual(e400._tag, "AiError")
      if (e400._tag === "AiError" && e400.reason._tag === "InvalidRequestError") {
        assert.match(String(e400.reason.description), /safety: Request blocked/)
      } else {
        assert.fail(`expected InvalidRequestError, got ${e400._tag}`)
      }
      const e401 = yield* Effect.flip(Engine.decide(Visual, "bad key"))
      assert.strictEqual(e401._tag, "AiError")
      if (e401._tag === "AiError" && e401.reason._tag === "AuthenticationError") {
        assert.match(String(e401.reason.description), /UNAUTHENTICATED: API key not valid/)
      } else {
        assert.fail(`expected AuthenticationError, got ${e401._tag}`)
      }
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.gemini({ apiKey: key, retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([
            { status: 400, body: Fixture.json("gemini-400-safety") },
            { status: 401, body: Fixture.json("gemini-401") }
          ]))
        )
      )
    ))
})
