# Later candidates

None of these belongs in the first release. Each entry says what would
justify it.

| Candidate | Current callers | Recommendation |
| --- | --- | --- |
| Score band | 2 cookbooks | Next, once the boolean band is proven |
| Guarded procedure | 1 cookbook, one line | Leave in application code |
| Evidence policy | None | Leave in application code |

## Score band

A score is the expected zero-based level index, so 1.5 on three levels is
valid. [Entity alignment](../../../cookbooks/search-and-matching/entity-alignment/index.ts)
merges at 1.7, rejects below 0.8 and reviews the rest, which is a band.
[Passage filtering](../../../cookbooks/llms-and-agents/classifying-rag-passages/index.ts)
uses the single cutoff 1.2, which is a band with equal bounds. One shape
covers both, with the same equality rules as the boolean band.

When adding this decoder, extend the existing non-generic
[`DiscernCriteriaError`](02-api-and-primitives.md#decode-criteria-once)
schema and its `criteria` field to accept
`"ChoiceCriteria" | "ProbabilityBand" | "ScoreBand"`. Keep the first release
limited to the two criteria it decodes. The declarations below assume that
extension. Test that invalid score bounds produce `criteria: "ScoreBand"`.

```ts
import type { Brand, Result } from "effect"
import type { Answer, Q } from "@decisions/api"
import type {
  Discerned, DiscernCriteriaError, UndeterminedMass
} from "@decisions/api/discern"

export type ScoreBand<L extends string> = Brand.Branded<{
  readonly lower: number
  readonly upper: number
  readonly levels: readonly L[]
  readonly maxUndetermined: number
}, "ScoreBand">

export type ScoreUncertaintyReason<L extends string> =
  | { readonly _tag: "ScoreLevelsMismatch"
      readonly expected: readonly L[]; readonly actual: readonly L[] }
  | UndeterminedMass
  | { readonly _tag: "InsideScoreBand"
      readonly score: number; readonly band: ScoreBand<L> }

export declare function decodeScoreBand<L extends string>(
  question: Q.ScoreQuestion<L>, raw: unknown
): Result.Result<ScoreBand<L>, DiscernCriteriaError>

export declare function discernScoreAnswer<L extends string>(
  answer: Answer.Of<Q.ScoreQuestion<L>>, band: ScoreBand<NoInfer<L>>
): Discerned<Answer.Of<Q.ScoreQuestion<L>>, boolean, ScoreUncertaintyReason<L>>
```

Derive the ordered labels from the question. Require finite bounds with
`0 <= lower <= upper <= level count − 1` and the same mass limit rules as
[probability bands](02-api-and-primitives.md#decode-criteria-once).

Preserve `Unanswered` first. Compare the band's expected order with the
answer's actual outcomes before interpreting the index. A different order
yields `Uncertain(ScoreLevelsMismatch)`. Then check `UndeterminedMass`.
Below `lower` return `Certain(false)`, at or above `upper` return
`Certain(true)`, and otherwise return `Uncertain(InsideScoreBand)`.
These reasons leave exhaustive choice and boolean matches unchanged.

## Guarded procedure

The idea is to run cheap local checks first and call the engine only when
none decides. [Email extraction](../../../cookbooks/extraction/pre-parsed-value-extraction/index.ts)
does this with one early `return` when its regular expression finds no
candidate. A runner would add a descriptor type, an outcome type and a trace
type to replace that line.

**Reconsider when** several callers need the same record of which rule
decided. The runner would then try pure checks in order, record the name of
the first match, and construct the fallback effect only when none matches.

## Evidence policy

The idea is to pair a decision with a reducer over its answers. Plain Effect
already expresses this and infers every error and service.

```ts
const screened = Engine.decide(GuardrailDecision, input).pipe(
  Effect.map((result) => ({
    action: screenAction(result.answers, risk, support), result
  }))
)
```

`gateTool`, `screenAction` and `reportIndustry` in the
[migrations](03-before-after-and-rollout.md) are such reducers.

**Reconsider when** verdicts must be replayed. That needs a revision for the
reducer and its criteria stored beside the result's fingerprint. The
policy router draft (not published)
already covers versioned policies, so that work belongs there.
