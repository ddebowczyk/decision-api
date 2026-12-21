/**
 * Question constructors. A question is a typed, versioned specification; its
 * phantom `~types` carry the answer value and evidence types used by result
 * inference. Construct questions with `Q.boolean`, `Q.choice` and `Q.score`.
 *
 * @since 0.1.0
 */
import type { Box } from "./Box.ts"
import type * as Evidence from "./Evidence.ts"
import type { JsonArray, JsonObject } from "../wire/Json.ts"

/**
 * Instructions or an option description: plain text or a structured JSON tree.
 * Sending a structured description to a deployment that only accepts text
 * requires the named lowering `stringify-description`.
 *
 * @since 0.1.0
 */
export type Description = string | JsonObject | JsonArray

/**
 * Base shape of every question kind, including extension kinds.
 *
 * @since 0.1.0
 */
export interface Question<Kind extends string = string, Value = unknown, Ev extends Evidence.Evidence = Evidence.Evidence> {
  readonly kind: Kind
  /** Primitive contract version; part of the definition identity. */
  readonly version: string
  readonly instructions: Description
  readonly "~types"?: { readonly value: Value; readonly evidence: Ev }
}

/** @since 0.1.0 */
export type Any = Question<string, any, any>

/** @since 0.1.0 */
export type ValueOf<Q extends Any> = Q extends Question<any, infer V, any> ? V : never

/** @since 0.1.0 */
export type EvidenceOf<Q extends Any> = Q extends Question<any, any, infer E> ? E : never

/**
 * A labelled outcome with an optional description.
 *
 * @since 0.1.0
 */
export interface Option<L extends string> {
  readonly label: L
  readonly description: Description | null
}

/**
 * Yes/no question. The answer value is the probability of yes; no threshold is
 * applied.
 *
 * @since 0.1.0
 */
export interface BooleanQuestion extends Question<"boolean", number, Evidence.FiniteDistribution<Evidence.BooleanOutcome>> {
  readonly criteria: { readonly true?: Description; readonly false?: Description } | undefined
}

/**
 * Pick one label. The answer value is the provider's chosen label.
 *
 * @since 0.1.0
 */
export interface ChoiceQuestion<L extends string>
  extends Question<"choice", L, Evidence.FiniteDistribution<L> | Evidence.LabelOnly>
{
  readonly options: ReadonlyArray<Option<L>>
}

/**
 * Rate on ordered levels, lowest first. The answer value is the expected
 * 0-based level index, recomputed locally from the distribution.
 *
 * @since 0.1.0
 */
export interface ScoreQuestion<Lv extends string> extends Question<"score", number, Evidence.FiniteDistribution<Lv>> {
  readonly levels: ReadonlyArray<Option<Lv>>
}

/** Locate something in an image. @since 0.4.0 */
export interface BoxQuestion extends Question<"box", Box, Evidence.Spatial> {}

type Known = BoxQuestion | BooleanQuestion | ChoiceQuestion<string> | ScoreQuestion<string>

/**
 * Fold a question by kind, each case seeing its own shape. `other` takes the
 * kinds a case does not name, including extension kinds.
 *
 * @since 0.5.0
 */
export const match = <A>(q: Any, cases: {
  readonly box?: (q: BoxQuestion) => A
  readonly boolean: (q: BooleanQuestion) => A
  readonly choice: (q: ChoiceQuestion<string>) => A
  readonly score: (q: ScoreQuestion<string>) => A
  readonly other: (q: Any) => A
}): A => {
  // Plain narrowing, not a `Match` pipeline: this runs several times per
  // question, and building matchers doubled planning time at 1000 questions.
  const known = q as Known
  if (known.kind === "boolean") return cases.boolean(known)
  if (known.kind === "choice") return cases.choice(known)
  if (known.kind === "score") return cases.score(known)
  return known.kind === "box" && cases.box !== undefined ? cases.box(known) : cases.other(q)
}

export const box = (instructions: Description): BoxQuestion =>
  ({ kind: "box", version: "1", instructions })

/** An option given as a bare label or a `[label, description]` pair. */
type OptionInput<L extends string> = L | readonly [L, Description | null]

const toOption = <L extends string>(o: OptionInput<L>): Option<L> =>
  typeof o === "string" ? { label: o, description: null } : { label: o[0], description: o[1] }

/**
 * Yes/no question.
 *
 * @example
 * Q.boolean("Is the customer asking for money back?")
 * Q.boolean("Is it urgent?", { true: "Explicitly time-sensitive", false: "No urgency expressed" })
 *
 * @since 0.1.0
 */
export const boolean = (
  instructions: Description,
  criteria?: { readonly true?: Description; readonly false?: Description }
): BooleanQuestion => ({ kind: "boolean", version: "1", instructions, criteria })

/**
 * Pick one of the given options, in the given order.
 *
 * @example
 * Q.choice("Which team?", [["billing", "Payments and refunds"], ["technical", "Bugs"], "other"])
 *
 * @since 0.1.0
 */
export const choice = <const L extends string>(
  instructions: Description,
  options: ReadonlyArray<OptionInput<L>>
): ChoiceQuestion<L> => ({ kind: "choice", version: "1", instructions, options: options.map(toOption) })

/**
 * Rate on ordered levels, lowest first. A bare label is also sent as the
 * level's description.
 *
 * @example
 * Q.score("How urgent?", ["routine", "soon", "immediate"])
 *
 * @since 0.1.0
 */
export const score = <const Lv extends string>(
  instructions: Description,
  levels: ReadonlyArray<OptionInput<Lv>>
): ScoreQuestion<Lv> => ({ kind: "score", version: "1", instructions, levels: levels.map(toOption) })

/**
 * Outcome labels of a question, in definition order. Booleans are `["true", "false"]`.
 *
 * @since 0.1.0
 */
export const outcomes = (q: Any): ReadonlyArray<string> =>
  match<ReadonlyArray<string>>(q, {
    boolean: () => BOOLEAN_OUTCOMES,
    choice: ({ options }) => options.map((o) => o.label),
    score: ({ levels }) => levels.map((l) => l.label),
    other: () => []
  })

const BOOLEAN_OUTCOMES: ReadonlyArray<Evidence.BooleanOutcome> = ["true", "false"]

const mapCriteria = (criteria: NonNullable<BooleanQuestion["criteria"]>, f: (d: Description) => Description) => ({
  ...(criteria.true === undefined ? {} : { true: f(criteria.true) }),
  ...(criteria.false === undefined ? {} : { false: f(criteria.false) })
})

/**
 * The question with every description passed through `f`: instructions,
 * options, levels and boolean criteria.
 *
 * @since 0.5.0
 */
export const mapDescriptions = (q: Any, f: (d: Description) => Description): Any => {
  const instructions = f(q.instructions)
  const labelled = <L extends string>(o: Option<L>): Option<L> => ({ label: o.label, description: o.description === null ? null : f(o.description) })
  return match<Any>(q, {
    boolean: (b) => ({ ...b, instructions, criteria: b.criteria === undefined ? undefined : mapCriteria(b.criteria, f) }),
    choice: (c) => ({ ...c, instructions, options: c.options.map(labelled) }),
    score: (s) => ({ ...s, instructions, levels: s.levels.map(labelled) }),
    other: (o) => ({ ...o, instructions })
  })
}

const isStructured = (d: Description | null | undefined): boolean => d !== null && d !== undefined && typeof d !== "string"

/** Whether any instruction, option, level or criterion is JSON rather than text. @since 0.5.0 */
export const hasStructuredDescription = (q: Any): boolean =>
  isStructured(q.instructions) || match(q, {
    boolean: ({ criteria }) => isStructured(criteria?.true) || isStructured(criteria?.false),
    choice: ({ options }) => options.some((o) => isStructured(o.description)),
    score: ({ levels }) => levels.some((l) => isStructured(l.description)),
    other: () => false
  })
