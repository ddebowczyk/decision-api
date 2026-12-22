# Discern for Decision API

**Implemented in 1.0.0 · 2026-12-22 · `@decisions/api/discern`**

The code is in [src/discern](../../../packages/api/src/discern/index.ts). The
cookbooks that gate on a choice use it, and so do a few that gate on a yes/no
answer.

An engine can return a tool name with a confidence number and no
probability distribution. Should the application run the tool? Until
2026-12-22 the
[function-calling cookbook](../../../cookbooks/llms-and-agents/function-calling/index.ts)
would have, because its helper treated native confidence as a probability.
Discern returns `Uncertain(MissingDistribution)` instead, and the
application can ask for clarification.

**What was added.** Two pure checks on a new subpath, one for choice
answers and one for boolean answers, and `certainValue`, which turns a result
into an `Option`. The root API is unchanged. There are no
guard or policy runners.

## What the library would own

The engine answers questions. Discern checks each answer against criteria
the application supplies. The application decides what to do next.

| Outcome | Meaning | Example response |
| --- | --- | --- |
| `Certain` | The answer met the criteria | Validate the tool's arguments |
| `Uncertain` | Answered, but the evidence falls short | Clarify |
| `Unanswered` | Refused, abstained or invalid | Inspect the status |

Every branch keeps the original answer. `Certain` means the criteria passed.
It makes no claim that the provider's probabilities are calibrated.

The [contract](02-api-and-primitives.md#check-one-answer) gives each
function its own reason type. `Discerned<A, V, R>` uses
`ChoiceUncertaintyReason` or `BooleanUncertaintyReason` for `R`, so callers
only handle reasons that their question can produce. `UncertaintyReason`
combines both for callers that handle either kind.

## Why a library function

The 36 cookbooks repeat this logic, and it has gone wrong in two ways.

- Seven cookbooks gate a choice on
  [`topProbability`](../../../cookbooks/_shared/runtime.ts) and six more
  display it. The helper used to fall back to native confidence, whose
  meaning [depends on the provider](../../../packages/api/src/domain/Answer.ts).
  It now requires a distribution.
- Sixteen cookbooks compare a boolean answer with a cutoff and substitute
  a number, usually zero, for a missing answer.

Substituting zero can let unchecked messages through. The
[chat filter](../../../cookbooks/classification/twitch-chat-filter/index.ts)
showed messages that the provider had refused to judge. It now hides them,
but each cookbook still has to choose a safe substitute by hand. The library
earns its place by making the missing answer a branch the caller must handle,
with shared rules for cutoff equality and undetermined mass.

## Decisions

The implementation follows each recommendation below. The policy router
draft has not been aligned yet (item 3).

1. **How should undetermined mass be handled?** RESPAN span-01 is the only
   shipped codec that reports it. Both answers in its
   [documented response](../../../packages/api/test/fixtures/wire/respan-doc-200.json)
   carry a little, 0.017 and 0.019. A silent default of zero would make both
   uncertain. The draft therefore makes `maxUndetermined` a required field.
   The alternative is to count the mass against the answer in both
   directions, which needs no extra field but is harder to explain.
   - **Recommendation:** Keep `maxUndetermined` required. Writing `0` is one
     explicit field in `criteria.json` and prevents silent breakage when
     switching to RESPAN.
2. **Is the new `Unclassified` result acceptable?** A filing without an
   answer used to be reported as Technology. Consumers have to handle the new
   branch.
   - **Recommendation:** Accept. Refusing to act on missing distributions or
     unanswered questions is the core contract value of Discern.
3. **Who owns equality at the lower bound?** With distinct bounds, a
   probability equal to `lower` is uncertain. The
   policy router draft (not published)
   counts it as a miss. Choose one rule before either ships. This draft's
   rule also allows a single cutoff, where `lower` equals `upper`.
   - **Recommendation:** Keep Discern's rule (`P(true) < lower` → `false`,
     `P(true) >= upper` → `true`) and align the policy router draft to it.
     When the bounds coincide, equality yields `true`, preserving the
     cookbooks' inclusive single cutoff.

## Scope

Out of scope are dependencies, provider defaults, calibration and any
promise about the number of network requests. Score bands, guards and
evidence policies are [assessed separately](04-later-candidates.md). The name
overlaps with the external [Discern](https://github.com/doeixd/discern),
a pattern language over Effect's own `DecisionModel`.

## Reading order

1. [Contracts and rules](02-api-and-primitives.md)
2. [Cookbook migrations and release checks](03-before-after-and-rollout.md)
3. [Names and file layout](01-naming-and-discoverability.md)
4. [Later candidates](04-later-candidates.md)
