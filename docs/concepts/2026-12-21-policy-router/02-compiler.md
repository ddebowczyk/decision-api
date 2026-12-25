# Policy compiler

A policy author should be able to move a topic, change a cutoff or share a
question across branches without rewriting control flow. A reviewer should
be able to see every question that could leave the process and every
condition that can affect a particular decision.

The proposed compiler translates trusted, versioned data into two things
that can be inspected separately.

- **An observation plan** identifies the facts to ask about, their inputs and
  when their prompts can be built.
- **A resolution plan** maps references to those facts onto a hierarchy of
  predicates, fallbacks and allowed target names.

Both are immutable data. The first feeds the existing decision API. The second
runs locally, including during replay with a changed threshold.

## Three different kinds of dependency

| Dependency | Example | Scheduling rule |
| --- | --- | --- |
| Use of a result | Consider duplicate prevention only if the user may resubmit | Ask both now if disclosure is already permitted. Ignore the child on a parent miss. |
| Construction of an input | Inspect the text of the receipt returned by a lookup | Wait for that text. Start a new stage with its own snapshot. |
| Permission to disclose | A restricted topic description is visible only to a particular role | Apply host policy before including any question, option, example or state field. |

A parent answer can control local selection without supplying a byte of the
child's input. That distinction makes a deep hierarchy compatible with one
request. A policy which permits sending a field only after a check cannot
move that field earlier. An authorization decision always belongs to the host.

## Source language for the first slice

Use one strict Effect Schema for versioned JSON. A future YAML loader can feed
the same decoder. Unknown fields, unknown versions and ambiguous unions fail
closed. Keep the serialized form small enough to review as a normal diff.
[The complete example](01-worked-policy.md) is the reference instance.

| Element | Contract |
| --- | --- |
| Policy | ID, immutable revision, projection ID, execution contract, resolution rules, band, questions and root routes |
| Question | Unique ID, kind and self-contained instructions. The initial kind is `boolean`. |
| Condition | Exactly one of `test`, `all`, `any`, `not`. A test references a declared ID. Lists must be nonempty. |
| Route | Unique node ID, condition, target name and optional nonempty ordered children. All siblings compete under one rule. |
| Resolution | `exclusive` siblings. An all-miss child group uses `useParent` or `noMatch`. Root has no parent. |
| Execution | `single` in the first slice. Alternative schedules require an explicit policy version that supports them. |
| Band | Finite numbers satisfying `0 ≤ missAtMost < hitAtLeast ≤ 1`. |

Select the projection from a host registry of reviewed codecs. Treat user
input as state, never as rule syntax, executable expressions or dynamic
imports. A future template may bind a typed catalog record into an
instruction. Its fields, rendering and revision must be explicit. No arbitrary
code or network addresses belong in policy data.

## Compilation and binding

| Pass | Input → output | Checks and decisions |
| --- | --- | --- |
| Decode | Bytes → typed policy | Enforce configured input, count and depth bounds. Reject duplicate object keys before lossy parsing. Decode with all errors and excess properties rejected. |
| Link | Policy → indexes and source locations | Validate IDs, bands, operator arity, target contracts and references. Report unused declarations. Preserve the authored order. |
| Compile | Linked policy → observation and resolution plans | Give each distinct test a slot. Compile predicates to slot references. Record reverse uses and parent links. |
| Bind | Plans + authorized catalog + projected request → closed set of questions | Resolve targets inside scope, prune ineligible subtrees, remove unused slots and materialize safe questions. Reindex once. |
| Lower | Closed set → independent `Decision` definition | Use ordered `[id, Q.boolean(ask)]` entries. Pass the approved input codec. Skip empty decisions. |
| Prepare and plan | Definition + input + deployment → encoded call plan | Delegate encoding, capabilities, grouping and capacity to [decision-api](../../design.md). Apply the [execution contract](03-execution.md). |

A missing target in an expected catalog revision is a configuration error.
A known target outside this principal's entitlement is ineligible. Prune it
without disclosing that it exists. If no target survives, return a host
scope result without a model call. Allow a child of an excluded parent only
through a separately authored eligible path.

The first version uses a nested tree for routes and shared references for
questions. A decoded tree has no cycles. If named subtrees or computed inputs
are added, validate their graph for cycles and report the full offending path
before evaluation. Avoid a general workflow language in the first release.

## What the reviewer can inspect

The example produces the following compact view before provider planning.
Slot numbers are local indexes. Stable IDs survive reordering and appear in
explanations.

```text
slot   question     used by
 0     shipment     shipping
 1     repeat       retry
 2     uncertain    duplicate, lookup
 3     trace        lookup

root       exclusive(shipping)
shipping   slot(0)                 children = exclusive(retry, lookup)
retry      slot(1)                 children = exclusive(duplicate)
duplicate  slot(2)
lookup     all(slot(3), slot(2))
```

Keep the mapping from node, condition and slot to the originating policy
location. A diagnostic such as `UnknownQuestion` at
`/routes/0/children/1/when/all/1/test` can point an author directly to the
broken reference. Never expose that internal path through the end-user API.

### Sharing rules

- The same declaration referenced twice within one binding yields one slot.
  Two declarations with the same ID are invalid, even if the texts agree.
- Different IDs with identical wording remain distinct. A warning can suggest
  consolidating them. Text equality alone says nothing about candidate,
  locale, prompt revision, ordered options or scope.
- For generated candidates, identity includes the template revision,
  candidate ID and version, bound parameters and projection. Share only
  within the same authorized snapshot. Stable ordering uses declaration
  order, then an explicitly ordered candidate list.
- Preserve option and level order. Never sort a scale or allow integer-like
  labels to be reordered by the JSON serializer. Delegate wire encoding to
  [the library](../../../packages/api/src/wire/SystemOne.ts).

### Revision boundaries

| What changed | Consequence |
| --- | --- |
| Threshold, fallback, hierarchy or target binding | New policy identity. Re-resolve saved observations only after compatibility checks. |
| Question wording, order, options, projection or input codec | New observation definition. Recompute affected observations. |
| State, authorized candidate set or catalog | Bind again. Recheck permissions and input identity. |
| Model, deployment snapshot, capabilities or lowering | Plan again. Check evidence compatibility and calibration. |

Keep a digest of the complete policy separate from the revision used for the
decision definition. In the
[existing identity scheme](../../../packages/api/src/domain/Identity.ts)
the schema itself is absent from the definition hash. Include the projection
revision in the observation revision. A policy-only change can then reuse a
compatible recorded decision without claiming the two policies are identical.

## Correctness and cost

Given the same admissible inputs and a fixed table of observations, walking
the source tree and resolving the compiled plan must select the same path,
reason and used evidence. A leaf reads its original slot. Each operator uses
the same truth table. Each sibling group sees the same active predicates.
Induction over the tree then gives the same answer at the root. This claim
also requires that ignored observations cannot veto active ones.

The claim covers deterministic evaluation. Two live requests can yield
different observations or fail differently. A shared request also turns one
transport failure into a failure of the entire group.

Index declarations and references once. With bounded identifiers, linking
and resolution should take expected linear time and space in nodes, condition
occurrences and questions. Store parent pointers and reconstruct selected
paths on demand. Account separately for rendered text size, provider planning
and inference. Retain one compiled policy per approved revision with bounded
eviction. Bind request data afresh for each invocation.
