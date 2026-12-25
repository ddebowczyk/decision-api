# Evidence, resolution and replay

Keep the observation table separate from the chosen action. A reviewer
should be able to answer two questions independently. What did the provider
report? What policy turned that evidence into this destination?

## Interpret each answer

[The API](../../../packages/api/src/domain/Answer.ts) records a status,
origin and native fields for each answer. Normalize the usable evidence
without losing the distinction between an uncertain judgment and a broken
response.

| Observation | Internal predicate result | If still required |
| --- | --- | --- |
| Valid `Q.boolean` at or above the high bound | Hit | Eligible |
| Valid `Q.boolean` at or below the low bound | Miss | Ineligible |
| Value between bounds | Unknown with `weak` | Clarify |
| `abstained` | Unknown with `abstained` | Clarify |
| `refused` | Unknown with `refused` | Inconclusive |
| Missing, invalid or `error` answer | Unknown with `invalid` | Inconclusive |
| Insufficient evidence for a required comparison | Unknown with `unsupportedEvidence` | Inconclusive |

An inactive node is a traversal state. Its observation may exist, but the
node contributes no vote. A missing required answer cannot become a negative
vote through a default value or a negation.

For `Q.boolean` use the validated probability of true. The initial policy
requires unconditional evidence. If a provider reports separate
[undetermined mass](../../../packages/api/src/domain/Evidence.ts), the
conditional distribution alone is insufficient. Require an explicit policy
for that evidence type before accepting it. Reject known incompatibilities
at planning time when possible.

### Predicate algebra

- `all` is Miss if any operand misses, Hit if all hit, otherwise Unknown.
- `any` is Hit if any operand hits, Miss if all miss, otherwise Unknown.
- `not` swaps Hit and Miss and leaves Unknown unchanged.
- For an Unknown expression, preserve the unresolved reasons that can
  still affect it. A decisive Miss in an `all`, or Hit in an `any`, masks
  unrelated failures. Retain them in restricted diagnostics.

In the sample, a `trace` miss settles `lookup` without needing `uncertain`.
The same `uncertain` slot can still matter under `retry`. Record each use on its
predicate edge so the trace preserves this distinction.

## Resolve one group of active siblings

Start with the roots and apply the following rules in order. Only descend
through the winner. Record the rule and supporting question IDs at each step.

| Condition | Result |
| --- | --- |
| Two or more definite hits | `Clarify(conflict)`. More answers cannot restore uniqueness. |
| A remaining Unknown involves refusal, invalid data or unsupported evidence | `Inconclusive(reasonCodes)`. Suppress private provider details. |
| Any remaining Unknown | `Clarify(insufficientSignal)`, even when one other candidate hits. |
| Exactly one hit, every other sibling misses | Descend into its children, or select its target if it is a leaf. |
| All miss at the root | `NoMatch` |
| All miss below a winner | `useParent` selects that eligible parent. `noMatch` returns `NoMatch`. |

A selected target must still be authorized. Permission loss terminates the
operation. If binding removes every eligible child of an otherwise valid
parent, apply the parent policy explicitly. Never turn a pruned internal
node into a leaf by accident. A fully excluded root set has a host scope
outcome before this table runs.

For mutually exclusive branches, fail ambiguity visibly. Sibling order,
label order, a tiny probability difference and the first HTTP response
cannot break a tie. A future multi-target policy must specify independent
admission, ordering, tie handling at the cutoff and a maximum count.
Multiple topics still share the same host scope.

## Outcome and failure channels

Return a `Schema.TaggedStruct` union on success. A `Selected` value includes
the path and target ID. `Clarify` identifies the disambiguation reason.
`NoMatch` means the authorized policy found no matching destination.
`Inconclusive` records why evidence could not support a choice. The
application maps those codes to user-facing language and decides the next
action.

Use `Schema.TaggedError` variants for failed operations. Keep stable codes,
structured fields and the original typed cause where useful.

| Boundary | Example code | Caller action |
| --- | --- | --- |
| Policy activation | `InvalidPolicy` with all diagnostics | Keep the prior valid revision active |
| Host binding | `ScopeUnavailable` or `CatalogMismatch` | Stop, refresh authorization or load the correct catalog |
| Preparation | `PreparationError` | Fix the projection or input |
| Planning | `PlanError` with reason, or `SingleCallRejected` with call count | Inspect the preview. Change policy explicitly. |
| Execution | `BudgetExhausted` or `AiError` | End the invocation. Account for attempts and surface unavailability. |

Do not turn transport failure into a question for the user. An unusable
response envelope fails execution. A single unusable answer inside a valid
envelope follows
the [per-question rules](../../../packages/api/src/runtime/Answers.ts).
A provider refusal must never trigger automatic attempts to evade that refusal.

## Extending the evidence vocabulary

| Primitive | Suitable use | Required rule |
| --- | --- | --- |
| `Q.boolean` | Independent membership or an explicit exclusion | Threshold band, handling of uncertainty |
| `Q.choice` | Mutually exclusive labels | Explicit no-fit outcome or a separate applicability question. Require a distribution for margin rules. |
| `Q.score` | Ordered severity or urgency | Versioned ordered levels and cutoffs on the expected zero-based index |

A chosen label may carry only label evidence. Provider-native confidence has
its own semantics. Neither can supply a missing probability distribution.
Likewise, independently asked questions about the same text can be strongly
correlated. Multiplying their probabilities does not establish a calibrated
path probability. Any future ranking function needs its own validation.

## What to retain

Separate operational telemetry, explanation and replay data.

| Record | Minimum useful contents | Handling |
| --- | --- | --- |
| Operational event | Invocation ID, versions, schedule, counts, latency, status codes, reported usage | Low-cardinality metrics. Exclude input, bodies, credentials and provider messages. |
| Restricted explanation | Policy identity, eligible nodes, used and ignored slots, decisions per group, final path, reasons | Apply the same tenant and authorization checks as the original data. |
| Optional replay fixture | Authorized binding, required validated observations, origins, corrections, definition and input IDs, execution fingerprint and versions | Opt in to retention with expiry and access controls. Prefer synthetic cases. |

Even identifiers and hashes can reveal a sensitive topic or allow correlation.
Keep detailed traces out of end-user responses. The default engine ledger is
ephemeral. [Capture it explicitly](../../../packages/api/src/runtime/Ledger.ts)
and store only approved fields. Treat unknown usage as unknown.

**Replay** resolves the original bound plan against the same observations
without I/O. **Policy comparison** reuses evidence only when the authorized
snapshot, question semantics, projection, model contract and every required
slot are compatible. Changed questions or missing slots require new evidence.
A counterfactual comparison cannot authorize a present-day action. Rebind
and recheck access for live use. Cross-request result caching can wait.
