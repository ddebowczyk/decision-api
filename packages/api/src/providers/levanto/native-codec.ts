import { Option, Result } from "effect"
import deployment from "../../catalog/deployments/levanto.json" with { type: "json" }
import * as Question from "../../domain/Question.ts"
import * as Codec from "../../wire/Codec.ts"
import { isJsonObject, type JsonObject } from "../../wire/Json.ts"
import { decodeAnswer } from "./native-answers.ts"

const ID = "levanto-native-batch"
/** The endpoint takes no model selector: it always runs the deployment's default. */
const { defaultModel: servedModel } = deployment

const encodeQuestion = ({ id, question }: Codec.CallSpec["questions"][number]): JsonObject =>
  Question.match<JsonObject>(question, {
    boolean: ({ instructions }) => ({ id, kind: "yesno", instructions }),
    choice: ({ instructions, options }) => ({
      id,
      kind: "choice",
      instructions,
      options: options.map(({ label, description }) => ({ option: label, description }))
    }),
    score: ({ instructions, levels }) => ({
      id,
      kind: "scale",
      instructions,
      levels: levels.map(({ label, description }, level) => ({ level, description: description ?? label }))
    }),
    other: ({ kind }) => Codec.unencodable(ID, `a ${kind} question`)
  })

const decodeRow = (entry: Codec.CallSpec["questions"][number], row: unknown): Codec.DecodedAnswer => {
  const { error, ok, result } = isJsonObject(row) ? row : {}
  return ok === true && isJsonObject(result) && result["id"] === entry.id
    ? decodeAnswer(entry.question, result)
    : Codec.malformed(typeof error === "string" ? error : "missing or mismatched native decision answer")
}

const usageOf = (usage: JsonObject): Codec.Usage => {
  const inputTokens = Codec.finiteOrUndefined(usage["input_tokens"]) ?? Codec.finiteOrUndefined(usage["billed_input_tokens"])
  const outputTokens = Codec.finiteOrUndefined(usage["output_tokens"])
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens === undefined || outputTokens === undefined ? undefined : inputTokens + outputTokens,
    fields: usage
  }
}

const fail = (message: string) => Result.fail(new Codec.CodecError({ codec: ID, message }))

export const codec: Codec.Codec = {
  id: ID,
  version: "1",
  nativeAbstention: true,
  reasoning: true,
  preflight: (spec) => spec.model === servedModel ? [] : [{
    problem: "Sage's native batch endpoint does not accept a model selector",
    hint: `Use the documented ${servedModel} deployment for native decisions`
  }],
  encode: (spec) => ({
    ...(spec.reasoning === undefined ? {} : { reasoning: spec.reasoning }),
    requests: [{ content: spec.state, questions: spec.questions.map(encodeQuestion) }]
  }),
  decode: (spec, body) => {
    if (!isJsonObject(body) || !Array.isArray(body["results"]) || body["results"].length !== 1) return fail("expected one result group")
    const group = body["results"][0]
    const rows = isJsonObject(group) ? group["answers"] : undefined
    if (!Array.isArray(rows) || rows.length !== spec.questions.length) return fail("native response count does not match the request")
    const meta = isJsonObject(body["meta"]) ? body["meta"] : {}
    const model = meta["model"]
    if (typeof model === "string" && model !== spec.model) return fail("native endpoint reported an unexpected model")
    return Result.succeed({
      reportedModel: typeof model === "string" ? model : null,
      answers: Codec.answersOf(spec, (entry, index) => Option.some(decodeRow(entry, rows[index]))),
      usage: usageOf(isJsonObject(meta["usage"]) ? meta["usage"] : {})
    })
  }
}
