# Cookbook migrations and release checks

Three cookbooks test whether the [contract](02-api-and-primitives.md) fits
real callers. Each recipe reuses the cookbook's own definition and leaves
output formatting there.

```ts
import { Array, Effect, Match } from "effect"
import { Decision, Engine } from "@decisions/api"
import * as Discern from "@decisions/api/discern"
```

Move each cookbook's cutoffs into a `criteria.json` beside its `index.ts`.

| Cookbook | Criteria |
| --- | --- |
| Function calling | `{ "minProbability": 0.8, "maxUndetermined": 0 }` |
| Guardrails, risk | `{ "lower": 0.45, "upper": 0.85, "maxUndetermined": 0 }` |
| Support | `{ "lower": 0.75, "upper": 0.75, "maxUndetermined": 0 }` |
| Classification | `{ "minProbability": 0.8, "maxUndetermined": 0 }` |

## Function calling

[Before](../../../cookbooks/llms-and-agents/function-calling/index.ts), an
absent probability became zero, which read like a measurement.

```ts
type ToolAnswers = Decision.Answers<typeof ToolCallDecision>

export const gateTool = (
  answers: ToolAnswers, criteria: Discern.ChoiceCriteria
) =>
  Match.valueTags(Discern.discernChoiceAnswer(answers.tool, criteria), {
    Certain: ({ value }) => Match.value(value).pipe(
      Match.when("none", () => ({
        _tag: "Clarify", reason: "Unsupported"
      } as const)),
      Match.orElse((tool) => ({ _tag: "Ready", tool } as const))
    ),
    Uncertain: ({ reason }) => ({ _tag: "Clarify", reason: reason._tag } as const),
    Unanswered: ({ answer }) => ({ _tag: "Clarify", reason: answer.status } as const)
  })
```

Decoding happens once. A bad file then fails before any request is sent.

```ts
export const gateRequests = Effect.fn("FunctionCalling.gateRequests")(
  function*(raw: unknown, requests: ReadonlyArray<string>) {
    const criteria = yield* Effect.fromResult(Discern.decodeChoiceCriteria(raw))
    return yield* Effect.forEach(requests, (request) =>
      Engine.decide(ToolCallDecision, { request }).pipe(
        Effect.map(({ answers }) => gateTool(answers, criteria))
      ), { concurrency: 3 })
  }
)
```

- **Unchanged:** the tool gate still passes `place_order` and `get_quote`,
  and clarifies `none` at 0.85. A label without a distribution asks for
  clarification, as it does since the helper was fixed.
- **Changed:** the clarification says which check failed.
- **Changed:** `Dispatch.confidence` is `null` when no probability exists.
- **Keep:** the cookbook's argument check, which clarifies when a required
  argument is unanswered or a placeholder. `Ready` means only that the tool
  was chosen.

## LLM guardrails

[Before](../../../cookbooks/llms-and-agents/llm-guardrails/index.ts), a missing
risk became 1 and a missing support signal became 0. The same actions can
be reached without inventing measurements.

```ts
type ScreenAnswers = Decision.Answers<typeof GuardrailDecision>

export const screenAction = (
  answers: ScreenAnswers,
  risk: Discern.ProbabilityBand,
  support: Discern.ProbabilityBand
): Action => {
  const risks = Array.map(
    [answers.injection, answers.pii, answers.harmful],
    (answer) => Match.valueTags(Discern.discernBooleanAnswer(answer, risk), {
      Certain: ({ value }) => value ? "block" : "clear",
      Uncertain: ({ answer }) => answer.value >= risk.upper ? "block" : "review",
      Unanswered: () => "block"
    })
  )
  if (Array.contains(risks, "block")) return "block"
  if (Array.contains(risks, "review")) return "review"
  return Match.valueTags(Discern.discernBooleanAnswer(
    answers.needsSupport, support
  ), {
    Certain: ({ value }): Action => value ? "escalate-support" : "pass",
    Uncertain: (): Action => "pass",
    Unanswered: (): Action => "pass"
  })
}
```

- **Unchanged:** every action when no undetermined mass is reported.
- **Changed:** a low risk with mass above the limit now goes to review. A
  support signal with mass above the limit no longer escalates and passes.
- **Keep the check inside `Uncertain`.** Without it, a risk of 0.99 with a
  trace of undetermined mass would drop from block to review. A safety gate
  must not relax because its evidence got worse.

## Classification using confidence

[Before](../../../cookbooks/classification/classification-using-confidence/index.ts),
a missing answer became `cloud_software`, so an unanswered filing was
reported as Technology.

```ts
type IndustryAnswers = Decision.Answers<typeof IndustryDecision>

export const reportIndustry = (
  answers: IndustryAnswers, criteria: Discern.ChoiceCriteria
) => Match.valueTags(Discern.discernChoiceAnswer(answers.industry, criteria), {
  Certain: ({ value }) => ({ _tag: "Fine", value } as const),
  Uncertain: ({ answer, reason }) => ({
    _tag: "Parent", label: answer.value, reason: reason._tag
  } as const),
  Unanswered: ({ answer }) => ({
    _tag: "Unclassified", status: answer.status
  } as const)
})
```

- **Unchanged:** `semiconductors` at 0.96, and Healthcare for
  `medical_devices` at 0.45. Resolve `Parent.label` through the existing
  division map.
- **Changed:** an unanswered filing is `Unclassified`. Consumers must handle
  that new branch.

## Evidence

Measured on the implementation on 2026-12-22. The grid comparisons were run
once, against the old formulas, before those were deleted. The other results
are tests in the repository.

- The contract and all three recipes type-check. `Ready.tool` excludes
  `none`, and raw criteria are rejected.
- The guardrail recipe matched the old formula in all 20,736 combinations of
  12 values per question, covering each cutoff, both sides of it and a
  missing answer. With undetermined mass added to one risk, no block or
  review was relaxed. With mass on the support answer, all six values that
  used to escalate now pass.
- The choice gates were compared at 15 values per label. Only unanswered
  questions differ: a filing is `Unclassified`, and the banking assistant
  asks again instead of suggesting `card_dispute`.
- Both RESPAN documentation answers are uncertain with a mass limit of 0.
  Both are decided with a limit of 0.05 and a cutoff of 0.5.

No live provider was called.

## Delivery sequence

Steps 1 to 5 are done. Step 6 is done except for the version number and the
release. The other choice gates fitted without new options.

1. **Fix the shared helper.** Done on 2026-12-22. `topProbability` no longer
   falls back to native confidence.
2. **Build and test the pure functions.**
   - Criteria: unknown keys, missing fields, nonfinite values, reversed and
     equal bounds, and a choice with no evidence check.
   - Answers: each cutoff just below, at and just above. All three unanswered
     statuses, ties, a label just under the mode, several failing checks at
     once, and mass that is absent, zero, at the limit and above it.
   - Property: raising P(true) never moves a boolean result from true
     towards false.
   - Types: raw criteria, an unknown answer key and reading `value` on an
     uncertain result must all fail to compile.
3. **Expose the workspace subpath.** Add
   `"./discern": "./src/discern/index.ts"` to the
   [package exports](../../../packages/api/package.json). Compile and run
   a consumer importing `@decisions/api/discern` through the workspace
   dependency before migrating any cookbook. Keep publication separate.
4. **Migrate the three cookbooks.** Compare each recipe with the old formula
   over a grid before deleting the formula. Then keep assertions for the
   outputs and intended changes above in
   [offline-verdicts.json](../../../cookbooks/test/offline-verdicts.json),
   which `just cookbooks-check` compares with the printed verdicts. For other
   cookbooks it only checks the exit status.
5. **Decide whether to publish.** Migrate the other choice gates, for
   [skill suggestion](../../../cookbooks/llms-and-agents/skill-suggestion/index.ts),
   [dates](../../../cookbooks/extraction/date-extraction/index.ts),
   [tool review](../../../cookbooks/integrations/langchain-quickstart/index.ts),
   [banking](../../../cookbooks/integrations/pydantic-ai-banking-assistant/index.ts)
   and [support triage](../../../cookbooks/integrations/n8n-support-triage/index.ts).
   Proceed if they fit without new options. Otherwise move the helpers to
   the cookbooks' shared folder, update all imports and remove the workspace
   export in the same change. Rerun both gates and stop before release.
6. **Prepare the release.** Update the
   [documentation](01-naming-and-discoverability.md#where-readers-will-look).
   Run `just gate`, `just cookbooks-check` and `just package`. Install the
   archive in a clean project, import the subpath with its types and bundle
   it for a browser without Node shims. The change is additive; it ships in 1.0.0.
