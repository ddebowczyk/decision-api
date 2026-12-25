# One request through a three-level policy

A support assistant has a shipment product open. Someone asks whether to submit
again after a timeout. The relevant article is about duplicate prevention.
Looking at the word *timeout* alone could lead to connection troubleshooting.
A fixed tree walk might spend three network round trips deciding where to look.

The host has already checked access and selected one product and catalog
revision. Each question below can be answered from the same user message.
The model sees the message and the questions. Only the host sees the routing
rules and target bindings.

## Proposed authoring format

This is a synthetic fixture for review. The schema name, thresholds and
targets are illustrative. No router package is needed to read the example.

```json
{
  "schema": "routing-policy/v1",
  "id": "shipment-help",
  "revision": "1",
  "projection": "support-turn/v1",
  "execution": "single",
  "resolution": { "siblings": "exclusive", "onChildMiss": "useParent" },
  "band": { "missAtMost": 0.25, "hitAtLeast": 0.75 },
  "questions": [
    { "id": "shipment", "kind": "boolean", "ask": "Is the request about submitting or checking a shipment?" },
    { "id": "repeat", "kind": "boolean", "ask": "Is the user considering submitting the same shipment again?" },
    { "id": "uncertain", "kind": "boolean", "ask": "Is it unclear whether the carrier accepted a shipment submission?" },
    { "id": "trace", "kind": "boolean", "ask": "Does the user ask how to look up an existing submission?" }
  ],
  "routes": [
    {
      "id": "shipping",
      "when": { "test": "shipment" },
      "target": "shipment.overview",
      "children": [
        {
          "id": "retry",
          "when": { "test": "repeat" },
          "target": "submission.retry",
          "children": [
            {
              "id": "duplicate",
              "when": { "test": "uncertain" },
              "target": "submission.duplicate-prevention"
            }
          ]
        },
        {
          "id": "lookup",
          "when": { "all": [{ "test": "trace" }, { "test": "uncertain" }] },
          "target": "submission.locate"
        }
      ]
    }
  ]
}
```

`projection` names a registered codec for the input shown below. The host
maps the four opaque target names to eligible topics in its own catalog.
This policy cannot supply a URL, a tool implementation or a search filter.

## Compiled view

| Route path | Local predicate | Evaluated only after |
| --- | --- | --- |
| shipping | shipment | Host admits the request |
| shipping / retry | repeat | shipping wins |
| shipping / retry / duplicate | uncertain | retry wins |
| shipping / lookup | trace AND uncertain | shipping wins |

There are **five references to four questions**. In declaration order the
decision contains `shipment`, `repeat`, `uncertain` and `trace`. Two predicates
read the same `uncertain` answer. Each prompt names its own subject because
Jev evaluates it independently of the other prompts.

```text
Shared input ──┬─ shipment  ────────── shipping
               ├─ repeat    ────────── retry
               ├─ uncertain ──┬─────── duplicate
               │              └── AND ─ lookup
               └─ trace ──────────┘
```

The dependency on a winning parent controls **which answers count**. All four
questions may be asked up front. If a carrier lookup had to supply an actual
receipt before checking for duplicates, the receipt would create a new input
and a later decision.

## Example decision

Only `input` goes into the shared model state. The remaining fields are
handwritten test data. The probabilities represent synthetic `Q.boolean`
values, with no claim about model accuracy.

```json
{
  "input": { "question": "I submitted a shipment. It timed out before I got an ID. Is it safe to submit again?" },
  "observations": { "shipment": 0.96, "repeat": 0.95, "uncertain": 0.91, "trace": 0.12 },
  "expected": {
    "_tag": "Selected",
    "path": ["shipping", "retry", "duplicate"],
    "target": "submission.duplicate-prevention"
  }
}
```

1. `shipment` passes. The host evaluates the two children of `shipping`.
2. `repeat` passes. `trace` fails, so `lookup` fails even though
   `uncertain` passes.
3. The only qualifying child of `retry` uses that same `uncertain` observation.
   The host returns the duplicate-prevention topic.
4. The agent can now search that topic and inspect a source. No shipment has
   been resubmitted and the routing decision supplies no evidence that a retry
   would be safe.

### Measured request shape

A separate offline check lowered the four declarations above directly to
`Q.boolean(ask)` entries, prepared `input` and executed the decision with
`wireIds: "neutral"` using the [probe's pinned stack](06-offline-probe.md).
The scripted HTTP client recorded one 535-byte request. The shared state
contained only `question`. The wire keys were `q0` through `q3` in declaration
order. The engine mapped the four scripted values back to the original IDs
and preserved them in each answer's origin.

This verifies the adapter boundary for the exact fixture. The policy
compiler and the resolver remain proposed components.

## Changes that should change the outcome

Change only the listed observations. Both probability boundaries are inclusive.

| Change | Expected result | Why |
| --- | --- | --- |
| `shipment = 0.23` | `NoMatch` | A descendant cannot revive a rejected parent. |
| `repeat = 0.25` | Select `shipment.overview` | Both children miss. The policy permits returning the parent. |
| `repeat = 0.25`, `trace = 0.75` | Select `submission.locate` | Only the lookup branch qualifies. |
| `trace = 0.75` | `Clarify` | Two exclusive siblings qualify. |
| `repeat = 0.50` | `Clarify` | A question that would change the path is uncertain. |
| `uncertain = 0.25`, `trace = 0.98` | Select `submission.retry` | Both uses of the same observation miss. |

For a refusal, a missing answer or a transport failure, see
[resolution and failure semantics](04-resolution.md). The distinction matters
when the assistant must decide whether to ask the user a question or report an
unavailable service.

## A small exhaustive check

For this example, take Unknown to mean a **weak** observation. Each of four
questions has three possible states, so there are 81 input combinations.
An offline traversal of the JSON policy agreed with this separate decision
table for all 81. The comparison checks the written example. It exercises
neither a production compiler nor a model.

To reproduce the count, order Miss < Unknown < Hit. Let `lookup` be the
minimum of `trace` and `uncertain`. A shipment miss accounts for 27
`NoMatch` results and an unknown shipment for 27 `Clarify` results. For a
shipment hit, enumerate the remaining 27 triples using this table.

| `repeat` | `lookup` misses | `lookup` unknown | `lookup` hits |
| --- | --- | --- | --- |
| Miss | Overview | Clarify | Locate |
| Unknown | Clarify | Clarify | Clarify |
| Hit | Inspect `uncertain` | Clarify | Clarify |

In the bottom-left cell, Miss selects Retry, Unknown asks for clarification
and Hit selects Duplicate prevention. Keep `uncertain` shared when counting.
The totals are 27 NoMatch, 44 Clarify, 5 Overview, 3 Retry, 1 Locate and
1 Duplicate prevention. These are counts of possible states. They do not
predict how often real users will need clarification.
