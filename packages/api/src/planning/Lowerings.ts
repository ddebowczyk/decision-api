/**
 * Lowerings: changes to how a decision is sent, applied only when a deployment
 * needs one and the caller allows it by name. Each is one `Rule`; `lower`
 * folds the draft through all of them and logs what was applied.
 */
import { Option, Result } from "effect"
import * as Question from "../domain/Question.ts"
import type { Snapshot } from "../providers/deployment.ts"
import type { CallSpec } from "../wire/Codec.ts"
import type { Json } from "../wire/Json.ts"
import * as Wire from "../wire/Wire.ts"
import { type PlanErrorReason, type Refusal, refuse } from "./Refusal.ts"

/**
 * Named permissions to change how a decision is sent.
 *
 * - `stringify-state`: send object state as its JSON text.
 * - `stringify-description`: send structured instructions/descriptions as JSON text.
 * - `split-for-isolation`: one question per call on a joint deployment.
 *
 * @since 0.1.0
 */
export type Lowering = "stringify-state" | "stringify-description" | "split-for-isolation"

/** @since 0.1.0 */
export interface AppliedLowering {
  readonly name: Lowering
  /** Affected questions; empty when the lowering applies to the state. */
  readonly questionIds: ReadonlyArray<string>
}

/** A question under the caller's id, and as it goes on the wire. */
export interface Asked {
  readonly id: string
  readonly wire: CallSpec["questions"][number]
}

/** What will be sent, before it is encoded. */
export interface Draft {
  readonly state: Json
  /** Questions that share a call. */
  readonly groups: ReadonlyArray<ReadonlyArray<Asked>>
  /** Whether a group may be divided to fit the limits. */
  readonly splittable: boolean
}

interface Rule {
  readonly name: Lowering
  /** The questions the deployment cannot take as they are (none when it is the state); `None` when nothing is needed. */
  readonly affected: (draft: Draft, target: Snapshot) => Option.Option<ReadonlyArray<string>>
  readonly apply: (draft: Draft, questionIds: ReadonlySet<string>) => Draft
  readonly refusal: (questionIds: ReadonlyArray<string>) => {
    readonly reason: PlanErrorReason
    readonly problem: string
    /** What allowing it does, completing "Pass allow: [...] to". */
    readonly effect: string
  }
}

export const questionsOf = (draft: Draft): ReadonlyArray<Asked> => draft.groups.flat()

const text = (d: Question.Description): string => (typeof d === "string" ? d : Wire.stringify(d))

const stringifyDescriptions = ({ id, wire }: Asked): Asked => ({ id, wire: { ...wire, question: Question.mapDescriptions(wire.question, text) } })

const idsWhere = (draft: Draft, needs: (q: Question.Any) => boolean): Option.Option<ReadonlyArray<string>> => {
  const ids = questionsOf(draft).filter(({ wire }) => needs(wire.question)).map(({ id }) => id)
  return ids.length > 0 ? Option.some(ids) : Option.none()
}

/** In the order they are applied, checked and recorded. */
const rules: ReadonlyArray<Rule> = [
  {
    name: "split-for-isolation",
    // Joint definitions are not splittable: on a joint deployment they already get what they ask for.
    affected: (draft, target) => draft.splittable && target.grouping === "joint" ? idsWhere(draft, () => true) : Option.none(),
    apply: (draft) => ({ ...draft, groups: questionsOf(draft).map((asked) => [asked]), splittable: false }),
    refusal: () => ({
      reason: "isolation-required",
      problem: "lets questions in one call see each other",
      effect: "send one question per call"
    })
  },
  {
    name: "stringify-state",
    affected: ({ state }, target) => typeof state === "string" || target.structuredState ? Option.none() : Option.some([]),
    apply: (draft) => ({ ...draft, state: Wire.stringify(draft.state) }),
    refusal: () => ({ reason: "lowering-required", problem: "accepts only text state", effect: "send the input as JSON text" })
  },
  {
    name: "stringify-description",
    affected: (draft, target) => target.structuredDescriptions ? Option.none() : idsWhere(draft, Question.hasStructuredDescription),
    apply: (draft, ids) => ({
      ...draft,
      groups: draft.groups.map((group) => group.map((asked) => ids.has(asked.id) ? stringifyDescriptions(asked) : asked))
    }),
    refusal: (ids) => ({
      reason: "lowering-required",
      problem: `accepts only text descriptions (questions ${ids.join(", ")})`,
      effect: "send them as JSON text"
    })
  }
]

interface Lowered {
  readonly draft: Draft
  readonly applied: ReadonlyArray<AppliedLowering>
}

const step = (target: Snapshot, allow: ReadonlySet<Lowering>) => ({ applied, draft }: Lowered, rule: Rule): Result.Result<Lowered, Refusal> =>
  Option.match(rule.affected(draft, target), {
    onNone: () => Result.succeed({ draft, applied }),
    onSome: (questionIds) => {
      const { name } = rule
      if (allow.has(name)) {
        return Result.succeed({ draft: rule.apply(draft, new Set(questionIds)), applied: [...applied, { name, questionIds }] })
      }
      const { effect, problem, reason } = rule.refusal(questionIds)
      return refuse(reason, `${target.id} ${problem}`, `Pass allow: ["${name}"] to ${effect}`)
    }
  })

/** Apply every lowering the deployment needs, or stop at the first one that is not allowed. */
export const lower = (draft: Draft, target: Snapshot, allow: ReadonlySet<Lowering>): Result.Result<Lowered, Refusal> => {
  const next = step(target, allow)
  return rules.reduce<Result.Result<Lowered, Refusal>>(
    (soFar, rule) => Result.flatMap(soFar, (lowered) => next(lowered, rule)),
    Result.succeed({ draft, applied: [] })
  )
}
