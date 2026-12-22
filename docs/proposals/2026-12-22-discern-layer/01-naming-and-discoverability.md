# Names and file layout

## Public entry point

```ts
import * as Discern from "@decisions/api/discern"
```

A separate subpath lets consumers opt in without changing how they obtain
answers. `Decision`, `Engine` and `Answer` stay on the
[existing root](../../../packages/api/src/index.ts). Function names carry
their object, as in `discernChoiceAnswer`, so a text search finds them even
where the import is out of view.

## Words with an existing meaning

- **Settle** already means that a question reached any final status,
  [refusals included](../../design.md). Discern therefore says `Unanswered`,
  the opposite of `Answer.isAnswered`, and never "unsettled".
- **Policy** stays reserved for the application rule that turns several
  answers into a verdict. Limits for a single answer are **criteria**.
- **Certain** describes the criteria check. Say so in its doc comment.

## Files

These paths are under `packages/api/src/discern/`. The
[contract](02-api-and-primitives.md) owns the types.

- `ChoiceCriteria.ts` owns `decodeChoiceCriteria`. Document the requirement
  for at least one evidence check.
- `ProbabilityBand.ts` owns `decodeProbabilityBand`. Document which side
  owns equality at each bound.
- `DiscernCriteriaError.ts` identifies the criteria that failed decoding.
- `AnswerDiscernment.ts` defines the outcomes, `discernChoiceAnswer` and
  `discernBooleanAnswer`. Include “probability of the chosen label” and
  “P(true)” in their respective doc comments.
- `index.ts` only re-exports the public API.

Mirror each module in `packages/api/test/discern/` with a `.test.ts` suffix.

Discern imports only `effect`, `src/domain/` and the frame-release helper
there. Nothing else in `src/` imports Discern. Enforce the second rule with
an entry in [source-rules.json](../../../packages/api/test/fixtures/source-rules.json)
that forbids `from "../discern/`. The current rule format scans all source
files alike, so the first rule needs a small per-directory extension.

## Where readers will look

Update these in the same change as the code.

- [Cheatsheet](../../../CHEATSHEET.md): a "Decide whether to act on an
  answer" row in the entry point table.
- [Package README](../../../packages/api/README.md): one example, placed
  after the description of answer statuses.
- [Agent guide](../../../packages/api/AGENTS.md): a layout row for
  `src/discern/`, and a link from the advice on `evidence.undetermined`.

## Keep the surface small

- Brand the whole decoded object. Callers pass raw configuration, so
  separate brands for each number would add types nobody constructs.
- Use `Match.valueTags` on the outcome. A second matching API would repeat
  Effect's exhaustiveness check.
- Keep reason tags literal. Callers translate `BelowMinMargin` through their
  own message catalog and still have the measured value.
