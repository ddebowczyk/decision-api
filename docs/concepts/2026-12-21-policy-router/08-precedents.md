# Evidence and alternatives

Reviewed on 2026-12-21. The provider pages document behavior. The linked
repositories illustrate design choices at specific commits. None of those
examples establishes performance for a new workload.

## What exists today

[Decision API](../../../README.md) already supports typed decisions, a
[provider-aware planner](../../providers.md) and
[application-level routing](../../../packages/api/examples/testing.ts).
A direct decision followed by a small local function is the baseline. The
proposed addition owns reusable policy compilation and resolution across
several levels. It can start as a consumer of the public API.

TypeSafe also ships an
[n8n integration](https://github.com/typesafe-ai/n8n-nodes-typesafe-ai/blob/7b13993ad3e83e060f5e7db9a53387aca824d3d0/README.md#L80-L92)
with a `Route` operation that dispatches each item on one question. It is
a useful fit for simple workflow branches. The additional problem here is
compiling several levels of shared criteria into a single observation plan.

TypeSafe documents the key execution pattern as
[speculative fan-out](https://docs.typesafe.ai/patterns/fan-out). A shared
state supports many independent questions, and application code decides
which results matter. The [model guide](https://docs.typesafe.ai/models)
specifies two default constraints for the Jev profile used here. The whole
request must fit 64k tokens and each question together with shared context
must fit 32k. It describes no separate question-count ceiling.

The [local snapshot](../../../packages/api/src/providers/typesafe/deployment.ts)
records `questionsPerCall` as unknown and has an additional body-size check.
The 255 limit in that snapshot applies to options of **one Choice**. A
question count, option count, request size and shared-state size are four
different quantities. Keep deployment facts in the planner.

## What the TypeSafe examples teach

| Source | Design consequence |
| --- | --- |
| [Parallel questions](https://docs.typesafe.ai/cookbooks/parallel_questions) | Compare batched and isolated judgments on the same input, including repeat variance. Its measured gains belong to its own workload. |
| [Hierarchical classification](https://docs.typesafe.ai/cookbooks/hierarchical_classification) | Beam search batches one active frontier per depth. Geometric-mean path scores are useful for ranking. They need separate calibration before any probability interpretation. |
| [Line-by-line search](https://docs.typesafe.ai/cookbooks/semantic_find) | The 218 line IDs are options for a Choice. A separate Noul asks whether supporting material exists. A forced winner alone cannot establish relevance. |
| [Skill suggestion](https://docs.typesafe.ai/cookbooks/skill_suggestion) | A two-pass strategy can expose compact descriptions first and inspect a few full candidates later. Compare this with speculative evaluation when catalogs grow. |
| [Classifying RAG passages](https://docs.typesafe.ai/cookbooks/classifying_rag_passages) | A retrieved passage enables fresh judgments about usefulness, contradiction and embedded instructions. Its text belongs to a later stage. |

Use [Noul](https://docs.typesafe.ai/primitives/noul) for membership,
[Choice](https://docs.typesafe.ai/primitives/choice) for alternatives and
[Score](https://docs.typesafe.ai/primitives/score) for ordered levels.
Validate each provider's actual evidence before applying one policy across
engines.

## Lessons from Jevgrep

1. [Request construction](https://github.com/dzhng/jevgrep/blob/52a499c628ca64a159f7b6166c52fcfa51e9e1ec/packages/core/src/requests.ts#L18-L57)
   puts common criteria and indexed declarations in state. Short questions
   point to the exact candidate and criterion. Compare this with fully
   self-contained prompts. A shared table saves
   repeated text but consumes context for every question and can disclose
   every candidate.
2. [Selection](https://github.com/dzhng/jevgrep/blob/52a499c628ca64a159f7b6166c52fcfa51e9e1ec/packages/core/src/selection.ts#L265-L297)
   combines relevance, semantic scope and a possible direct reference
   using `max(min(relevance, scope), reference)`. The useful
   idea is separate evidence for different reasons. This heuristic would
   be unsafe if *scope* meant an access check. Apply authorization first.
3. [Navigation](https://github.com/dzhng/jevgrep/blob/52a499c628ca64a159f7b6166c52fcfa51e9e1ec/packages/core/src/retrieve.ts#L25-L45)
   detects a flood of weak positives. Include broad, ambiguous prompts and
   increasing catalog sizes in tests.
   Do not copy the repository's cutoffs into unrelated domains.
4. [Evaluation](https://github.com/dzhng/jevgrep/blob/52a499c628ca64a159f7b6166c52fcfa51e9e1ec/packages/core/src/evaluator.ts#L121-L150)
   versions its cache inputs and checks coverage and value ranges.
   A reusable observation also needs a
   matching authorized snapshot and projection.

## Reuse candidates

| Project and source | What it offers | Decision for this proposal |
| --- | --- | --- |
| [Discern](https://github.com/doeixd/discern/blob/95c67914b20619da88c5a60076ac5898dfae1311/src/index.ts#L917-L941) | Previews patterns, gathers distinct decision nodes and asks them in one Effect decision | Closest analogue for demand collection. Compare before implementing a new pattern language. |
| [jevc](https://github.com/doronp/jevc/blob/2669efeea38888c1e23c004543d575387432703b/src/ir.ts#L8-L35) | An intermediate representation with evidence questions and a separate rule reducer | Reuse the separation. Our policy also needs nested arbitration and host binding. |
| [TypeWright](https://github.com/Jev-Engineering/TypeWright/blob/b481b586462734150c911a4e707a7638864da1ec/docs/HIERARCHY_RUNTIME.md) | Validated hierarchy artifacts and ordered execution of dependent nodes | Reference for staged workflows with real dependencies. |
| [JevRouter](https://github.com/BillionsBobby/JevRouter/blob/f4365e1d2aa01e577c79459c6124bfcd37864824/src/router.ts#L82-L101) | Capability planning with serial and batch modes. Its planner rejects hierarchical grouping in batch mode. | Useful comparator for tool routing. The proposed single-call policy depends on separating use from input construction. |
| [jev-harness](https://github.com/AntonioCoppe/jev-harness/blob/7637b5838864788a3c870d691e01c483d1a2a79f/recipes/confidence-front-door/taxonomy-rollup.ts#L62-L83) | Parent and leaf judgments with a consistency check and parent fallback | A smaller baseline when two levels suffice. |
| [Jev knowledge router](https://github.com/amithkk/jev-experiments/blob/9ddacb86b68b3b3530fb2d640742537120cef1ce/jev-knowledge-router/api/router.ts#L54-L85) | Activation and exclusion criteria per resource in a shared request | Useful catalog pattern for authorized candidates. |
| [Jev knowledge base](https://github.com/jarodreyes/jev-knowledge-base/blob/6074ab7fd61104e179cc71efe6e1461d11776d72/app/api/chat/route.ts#L96-L126) | Resolves a destination and then fetches initial context | A concrete point where the next input becomes available only after selection. |

This review found reusable patterns and several working routers. It did
not establish that one package meets the full combination of a versioned
data policy, scoped binding, strict single-call admission, typed uncertainty
and replay on this Effect stack. This is a bounded assessment of the linked
sources. Before adopting a dependency, run the
[same acceptance cases](07-evaluation.md)
against it and check its license, maintenance and compatibility. No external
implementation is vendored here.
