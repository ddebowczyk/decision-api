import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted, Result, Schema } from "effect"
import {
  Capabilities, type Codec, Decision, Deployment, Engine, OpenAiDecisions, Planner, Q, Validate, Wire
} from "../../src/index.ts"
import * as Image from "../../src/domain/Image.ts"
import { Provider } from "../../src/providers/index.ts"
import { ScriptedHttp } from "../../src/testing/index.ts"
import { Triage, triageInput } from "../fixtures/triage.ts"
import { redImage, Visual } from "../fixtures/visual.ts"
import * as Fixture from "../fixtures/wire.ts"

/** The spec behind the live probe of 2026-10-18. */
const probe: Codec.CallSpec = {
  model: "gpt-6-luna",
  state: "I was charged twice for my order. Please refund it.",
  questions: [
    { id: "refund", question: Q.boolean("Is the customer asking for money back?") },
    { id: "team", question: Q.choice("Which team?", [["billing", "Payments"], ["technical", "Bugs"]]) },
    { id: "urgency", question: Q.score("How urgent?", ["Routine", "Soon", "Immediate"]) }
  ]
}

const decode = (spec: Codec.CallSpec, body: unknown): Codec.Decoded => {
  const r = OpenAiDecisions.codec.decode(spec, body)
  if (Result.isFailure(r)) return assert.fail(r.failure.message)
  return r.success
}

const value = (spec: Codec.CallSpec, d: Codec.Decoded, id: string): unknown => {
  const a = d.answers.get(id)
  if (a?._tag !== "Candidate") return assert.fail(`no candidate for ${id}: ${a?._tag}`)
  const v = Validate.answer(spec.questions.find((x) => x.id === id)!.question, a.candidate, Deployment.openai.tolerance)
  if (v._tag !== "Valid") return assert.fail(v.problem)
  return v.value
}

describe("OpenAiDecisions.encode", () => {
  it("matches the request golden", () => {
    const sent = JSON.parse(Fixture.text("openai-request"))
    // The probe sent bare level labels; the codec omits a description equal to nothing.
    assert.deepStrictEqual(JSON.parse(Wire.stringify(OpenAiDecisions.codec.encode(probe))), sent)
  })
  it("writes level descriptions and choice descriptions in order", () => {
    const spec: Codec.CallSpec = {
      model: "m",
      state: "s",
      questions: [{ id: "u", question: Q.score("u?", [["low", "Can wait"], "high"]) }, { id: "c", question: Q.choice("c?", ["10", "2"]) }]
    }
    assert.strictEqual(
      Wire.stringify(OpenAiDecisions.codec.encode(spec)),
      `{"model":"m","input":"s","questions":[{"type":"score","name":"u","instructions":"u?","levels":[{"label":"low","description":"Can wait"},{"label":"high"}]},{"type":"choice","name":"c","instructions":"c?","choices":[{"value":"10"},{"value":"2"}]}]}`
    )
  })
  it("encodes structured object and array-of-objects state using input_json", () => {
    const obj = JSON.parse(Wire.stringify(OpenAiDecisions.codec.encode({ ...probe, state: { a: 1, b: "x" } })))
    assert.deepStrictEqual(obj.input, [{
      role: "user",
      content: [{ type: "input_json", data: { a: 1, b: "x" } }]
    }])
    const arr = JSON.parse(Wire.stringify(OpenAiDecisions.codec.encode({ ...probe, state: [{ id: 1 }, { id: 2 }] })))
    assert.deepStrictEqual(arr.input, [{
      role: "user",
      content: [{ type: "input_json", data: [{ id: 1 }, { id: 2 }] }]
    }])
  })
  it("encodes images alongside text or input_json in a user message", () => {
    const preparedRed = Result.getOrThrow(Image.prepare(redImage))
    const withText = JSON.parse(Wire.stringify(OpenAiDecisions.codec.encode({
      ...probe,
      state: "Inspect this photo.",
      images: [preparedRed]
    })))
    assert.deepStrictEqual(withText.input, [{
      role: "user",
      content: [
        { type: "input_text", text: "Inspect this photo." },
        { type: "input_image", image_url: `data:image/png;base64,${redImage.dataBase64}` }
      ]
    }])
    const withJson = JSON.parse(Wire.stringify(OpenAiDecisions.codec.encode({
      ...probe,
      state: { orderId: "123" },
      images: [preparedRed]
    })))
    assert.deepStrictEqual(withJson.input, [{
      role: "user",
      content: [
        { type: "input_json", data: { orderId: "123" } },
        { type: "input_image", image_url: `data:image/png;base64,${redImage.dataBase64}` }
      ]
    }])
  })
  it("rejects non-object/non-object-array JSON state", () => {
    assert.throws(() => OpenAiDecisions.codec.encode({ ...probe, state: 42 }), /input_json/)
    assert.throws(() => OpenAiDecisions.codec.encode({ ...probe, state: [1, 2] }), /input_json/)
  })
})

describe("OpenAiDecisions preflight, capabilities, and engine", () => {
  it("declares image support and updated GA limits for gpt-6-luna", () => {
    const decl = Capabilities.get(Capabilities.builtIn, "openai", "gpt-6-luna")
    assert.isDefined(decl)
    assert.strictEqual(decl?.features["images"]?.support, "supported")
    assert.strictEqual(decl?.features["images"]?.adapterSupport, "supported")
    assert.deepStrictEqual(Deployment.openai.limits.questionsPerCall, { value: 400, evidence: "exact" })
    assert.isTrue(Deployment.openai.structuredState)
  })

  it("rejects primitive JSON state and >128 images in preflight", () => {
    const D = Decision.make("num", { revision: "1", input: Schema.Number, questions: [["ok", Q.boolean("ok?")]] })
    const badState = Planner.plan(Effect.runSync(Decision.prepare(D, 42)), Deployment.openai)
    assert.isTrue(Result.isFailure(badState) && badState.failure.reason === "provider-constraint")

    const tooManyImages = Planner.plan(
      Effect.runSync(Decision.prepare(Visual, "too many", { images: Array.from({ length: 129 }, () => redImage) })),
      Deployment.openai
    )
    assert.isTrue(Result.isFailure(tooManyImages) && tooManyImages.failure.reason === "provider-constraint")
  })

  it.effect("sends structured object state natively via input_json without stringify-state", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Triage, triageInput)
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.input[0].role, "user")
      assert.strictEqual(sent.input[0].content[0].type, "input_json")
      assert.deepStrictEqual(sent.input[0].content[0].data, triageInput)
      assert.strictEqual(r.answers.refund.status, "answered")
      assert.deepStrictEqual(r.answers.refund.origin.lowerings, [])
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.openai({ apiKey: Redacted.make("test-key"), retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{ status: 200, body: Fixture.json("openai-200") }]))
        )
      )
    ))

  it.effect("sends images via input_image through Engine", () =>
    Effect.gen(function*() {
      const r = yield* Engine.decide(Visual, "Inspect", { images: [redImage] })
      const [req] = yield* (yield* ScriptedHttp.Requests).all
      const sent = JSON.parse(req!.body!)
      assert.strictEqual(sent.input[0].content[1].type, "input_image")
      assert.strictEqual(r.answers.red.status, "answered")
      assert.deepStrictEqual(r.answers.red.origin.request, { images: 1 })
    }).pipe(
      Effect.provide(
        Engine.layerFor(Provider.openai({ apiKey: Redacted.make("test-key"), retry: { times: 0 } })).pipe(
          Layer.provideMerge(ScriptedHttp.layer([{
            status: 200,
            body: { model: "gpt-6-luna", answers: [{ type: "predicate", name: "red", probability: 0.99 }] }
          }]))
        )
      )
    ))
})

describe("OpenAiDecisions.decode", () => {
  it("decodes the live capture by order and name", () => {
    const d = decode(probe, Fixture.json("openai-200"))
    assert.strictEqual(d.reportedModel, "gpt-6-luna")
    assert.strictEqual(value(probe, d, "refund"), 1)
    assert.strictEqual(value(probe, d, "team"), "billing")
    assert.closeTo(value(probe, d, "urgency") as number, 0.51 + 2 * 0.05, 1e-12)
    assert.deepStrictEqual([d.usage.inputTokens, d.usage.outputTokens, d.usage.totalTokens], [376, 0, 376])
  })
  it("attributes an unnamed refusal by position", () => {
    const spec: Codec.CallSpec = {
      model: "gpt-6-luna",
      state: "s",
      questions: [{ id: "vague", question: Q.boolean("?") }, { id: "n", question: Q.boolean("n?") }]
    }
    const d = decode(spec, Fixture.json("openai-refusal-200"))
    assert.strictEqual(d.answers.get("vague")?._tag, "Refused")
    assert.strictEqual(value(spec, d, "n"), 0.1)
  })
  it("matches by name when the count differs, leaving unattributable answers out", () => {
    const d = decode(probe, { model: "m", answers: [{ type: "refusal", name: null }, { type: "predicate", name: "refund", probability: 0.2 }] })
    assert.strictEqual(value(probe, d, "refund"), 0.2)
    assert.isFalse(d.answers.has("team"))
    assert.isFalse(d.answers.has("urgency"))
  })
  it("a positional answer under a different name is Malformed", () => {
    const d = decode(probe, {
      answers: [
        { type: "predicate", name: "team", probability: 0.5 },
        { type: "choice", name: "team", choice: "billing" },
        { type: "refusal", name: "urgency" }
      ]
    })
    assert.strictEqual(d.answers.get("refund")?._tag, "Malformed")
    assert.strictEqual(d.answers.get("team")?._tag, "Candidate")
    assert.strictEqual(d.answers.get("urgency")?._tag, "Refused")
  })
  it("an envelope without an answers array is a CodecError", () => {
    assert.isTrue(Result.isFailure(OpenAiDecisions.codec.decode(probe, Fixture.json("openai-400"))))
  })
})
