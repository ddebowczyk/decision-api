/**
 * Decision definitions: a name, an application revision, an input schema and
 * ordered, typed questions.
 *
 * @since 0.1.0
 */
import { Array as Arr, Effect, Option, Result, Schema } from "effect"
import type * as Answer from "./Answer.ts"
import { releaseFrames } from "./ErrorFrames.ts"
import * as Image from "./Image.ts"
import * as Identity from "./Identity.ts"
import { type Json, ownCopy } from "../wire/Json.ts"
import * as Question from "./Question.ts"

/**
 * `independent`: no question may see another. `joint`: the questions form one
 * atomic group that is always asked together.
 *
 * @since 0.1.0
 */
export type Mode = "independent" | "joint"

/** @since 0.1.0 */
export type Entry = readonly [id: string, question: Question.Any]

/** @since 0.1.0 */
export type Entries = ReadonlyArray<Entry>

/** @since 0.1.0 */
export interface Definition<
  Name extends string = string,
  S extends Schema.Constraint = Schema.Constraint,
  Qs extends Entries = Entries
> {
  readonly _tag: "DecisionDefinition"
  readonly name: Name
  /** Application-owned. Change it when input encoding or behaviour changes. */
  readonly revision: string
  readonly input: S
  readonly mode: Mode
  readonly questions: Qs
}

/** @since 0.1.0 */
export type Any = Definition<string, any, Entries>

/** Question ids of a definition. @since 0.1.0 */
export type QuestionId<D extends Any> = D["questions"][number][0]

/** Typed answers keyed by question id. @since 0.1.0 */
export type Answers<D extends Any> = {
  readonly [E in D["questions"][number] as E[0]]: Answer.Of<E[1]>
}

/** Plain answer values keyed by question id. @since 0.1.0 */
export type Values<D extends Any> = {
  readonly [E in D["questions"][number] as E[0]]: Question.ValueOf<E[1]>
}

/** The decoded input type of a definition. @since 0.1.0 */
export type Input<D extends Any> = D["input"]["Type"]

/**
 * A malformed definition. Thrown by `Decision.make`, because it is a
 * programming error found when the module loads, not a runtime condition.
 *
 * @since 0.1.0
 */
export class DefinitionError extends Schema.TaggedError<DefinitionError>()("DefinitionError", {
  definition: Schema.String,
  message: Schema.String,
  hint: Schema.String
}) {}

interface Problem {
  readonly message: string
  readonly hint: string
}

const when = (condition: boolean, message: string, hint: string): ReadonlyArray<Problem> => (condition ? [{ message, hint }] : [])

const duplicateIn = (xs: ReadonlyArray<string>): Option.Option<string> => {
  const seen = new Set<string>()
  return Arr.findFirst(xs, (x) => seen.has(x) || !seen.add(x))
}

const duplicate = (xs: ReadonlyArray<string>, message: (x: string) => string, hint: string): ReadonlyArray<Problem> =>
  Option.toArray(Option.map(duplicateIn(xs), (x) => ({ message: message(x), hint })))

const labelProblems = (id: string, labels: ReadonlyArray<string>, what: "options" | "levels"): ReadonlyArray<Problem> => [
  ...when(labels.length < 2, `question "${id}" needs at least two ${what}`, `Add ${what} to "${id}"`),
  ...when(labels.includes(""), `question "${id}" has an empty label`, "Labels must be non-empty"),
  ...duplicate(labels, (l) => `question "${id}" repeats label "${l}"`, "Labels must be unique within a question")
]

const problemsOf = (name: string, questions: Entries): ReadonlyArray<Problem> => [
  ...when(name.length === 0, "name is empty", "Give the decision a stable, non-empty name"),
  ...when(questions.length === 0, "no questions", "Add at least one [id, question] entry"),
  ...duplicate(questions.map(([id]) => id), (id) => `duplicate question id "${id}"`, "Question ids must be unique"),
  ...questions.flatMap(([id, q]) => [
    ...when(id.length === 0, "empty question id", "Use a non-empty id such as \"refund\""),
    ...Question.match<ReadonlyArray<Problem>>(q, {
      choice: () => labelProblems(id, Question.outcomes(q), "options"),
      score: () => labelProblems(id, Question.outcomes(q), "levels"),
      boolean: () => [],
      other: () => []
    })
  ])
]

/**
 * Define a decision. Question ids, option labels and level labels are inferred
 * as literal types, so answers are typed per question.
 *
 * @example
 * const Triage = Decision.make("ticket-triage", {
 *   revision: "1",
 *   input: Schema.Struct({ subject: Schema.String, body: Schema.String }),
 *   questions: [
 *     ["refund", Q.boolean("Is the customer asking for money back?")],
 *     ["team", Q.choice("Which team?", [["billing", "Payments"], ["technical", "Bugs"]])]
 *   ]
 * })
 *
 * @throws DefinitionError on duplicate ids or labels, or too few options.
 * @since 0.1.0
 */
export const make = <const Name extends string, S extends Schema.Constraint, const Qs extends Entries>(
  name: Name,
  options: {
    readonly revision: string
    readonly input: S
    readonly mode?: Mode | undefined
    readonly questions: Qs
  }
): Definition<Name, S, Qs> => {
  const [problem] = problemsOf(name, options.questions)
  if (problem !== undefined) {
    const definition = name.length === 0 ? "<unnamed>" : name
    throw new DefinitionError({ definition, message: `${definition}: ${problem.message}`, hint: problem.hint })
  }
  return {
    _tag: "DecisionDefinition",
    name,
    revision: options.revision,
    input: options.input,
    mode: options.mode ?? "independent",
    questions: options.questions
  }
}

/**
 * Look up a question by id.
 *
 * @since 0.1.0
 */
export const question = <D extends Any>(d: D, id: QuestionId<D>): Question.Any => {
  const e = d.questions.find(([qid]) => qid === id)
  if (e === undefined) throw new Error(`unknown question id ${id}`)
  return e[1]
}

/** @since 0.4.0 */
export interface PrepareOptions {
  /** Require a decision operation that can abstain on boolean and choice questions. */
  readonly requireNativeAbstention?: true
  readonly images?: ReadonlyArray<Image.Input>
}

/**
 * A definition with its input encoded to JSON and both identities computed.
 * Everything the pure planner needs.
 *
 * @since 0.1.0
 */
export interface Prepared<D extends Any = Any> {
  readonly _tag: "PreparedDecision"
  readonly definition: D
  readonly definitionId: string
  readonly input: Json
  readonly inputId: string
  readonly requireNativeAbstention?: true
  readonly images?: ReadonlyArray<Image.Prepared>
}

/**
 * The definition, input or images cannot be prepared for planning.
 *
 * @since 0.1.0
 */
export class PreparationError extends Schema.TaggedError<PreparationError>()("PreparationError", {
  definition: Schema.String,
  message: Schema.String,
  hint: Schema.String,
  cause: Schema.Unknown
}) {}

const prepareImages = (images: ReadonlyArray<Image.Input>): Result.Result<ReadonlyArray<Image.Prepared>, Image.InvalidImage> =>
  Result.all(images.map(Image.prepare))

/** What the input identity covers: the state, and each image by digest. */
const identified = (state: Json, images: ReadonlyArray<Image.Prepared>): Json =>
  images.length === 0
    ? state
    : { state, images: images.map(({ dataBase64, format }) => ({ format, digest: Identity.sha256(dataBase64) })) }

/**
 * Encode an input with the definition's canonical JSON codec
 * (`Schema.toCodecJson`). Services the schema needs for encoding stay in `R`.
 *
 * @example
 * const prepared = yield* Decision.prepare(Triage, { subject: "Double charge", body: "Charged twice" })
 *
 * @since 0.1.0
 */
export const prepare = <D extends Any>(
  definition: D,
  input: Input<D>,
  options: PrepareOptions = {}
): Effect.Effect<Prepared<D>, PreparationError, D["input"]["EncodingServices"]> => {
  const failure = (problem: string, hint: string) => (cause: unknown) =>
    new PreparationError({ definition: definition.name, message: `${definition.name}: ${problem}: ${messageOf(cause)}`, hint, cause })
  return Effect.gen(function*() {
    const encoded = yield* Schema.encodeEffect(Schema.toCodecJson(definition.input))(input).pipe(
      Effect.mapError(failure("input does not encode", "Pass an input that matches the definition's input schema; the message names the failing path"))
    )
    const images = yield* Effect.fromResult(prepareImages(options.images ?? [])).pipe(
      Effect.mapError((e) => failure("invalid image input", e.hint)(e))
    )
    const own = yield* Effect.try({
      try: () => {
        const state = ownCopy(encoded)
        return { input: state, definitionId: Identity.definition(definition), inputId: Identity.input(identified(state, images)) }
      },
      catch: failure("cannot be identified", "Question texts and the encoded input must be plain JSON: no NaN, Infinity, functions or cycles")
    })
    return {
      _tag: "PreparedDecision" as const,
      definition,
      ...own,
      ...(images.length > 0 ? { images } : {}),
      ...(options.requireNativeAbstention === true ? { requireNativeAbstention: true as const } : {})
    }
  }).pipe(
    Effect.withSpan("Decision.prepare", { attributes: { "decision.name": definition.name } }),
    releaseFrames
  )
}

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

const VALUE: Readonly<Record<string, string>> = {
  box: "normalized bounding box",
  boolean: "probability of true, 0..1",
  choice: "one of outcomes",
  score: "expected 0-based level index, 0..levels-1"
}

/**
 * A JSON description of a definition for people and agents: identity,
 * mode, and each question with its outcomes and what its value means.
 *
 * @since 0.1.0
 */
export const describe = (d: Any): Json => ({
  name: d.name,
  revision: d.revision,
  id: Identity.definition(d),
  mode: d.mode,
  questions: d.questions.map(([id, q]) => ({
    id,
    kind: q.kind,
    instructions: q.instructions,
    outcomes: [...Question.outcomes(q)],
    value: VALUE[q.kind] ?? "see primitive"
  }))
})
