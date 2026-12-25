# Compiling hierarchical routing policies into one Jev request

Design proposal · 21 December 2026 · For the Jev and decision-api teams

**A three-level policy need not take three model calls.** Let people author
a hierarchy, ask each distinct independent question once over the same
permitted input, then let deterministic code decide which answers count.

We propose a small `@decisions/router` package alongside `@decisions/api`.
The immediate decision is whether to prototype that boundary and its
single-call guarantee. The design uses the existing Jev endpoint and public
decision-api 0.4.0 interfaces. The router and policy language are proposals.
The [offline probe](06-offline-probe.md) already runs against the library.

## The problem

A user asks whether resubmitting a shipment after a timeout could create a
duplicate. The answer depends on the operation, the user's intent and whether
acceptance is known. A flat list of destinations hides those distinctions.
Following a decision tree one model call at a time puts network latency on
every level. A hand-coded branch for each exception makes policy changes
hard to inspect and replay.

In the [worked example](01-worked-policy.md), three levels and five uses of
evidence compile to four questions. One observation serves two branches.
The assistant receives a topic to investigate. The source of truth remains
the authorized material it opens.

## Architecture

```text
At publication
  Versioned policy ──→ compiler ──→ question slots + local selection rules
                                           │
At request time                            ▼
  Host access check ──→ scoped input ──→ bind eligible targets and questions
                                           │
                       decision-api ←──────┘
                       prepare → plan → check single-call contract
                                           │
                                           ▼
                       Jev ←── one shared input + independent questions
                        │
                        ▼
  Validated observations + local rules ──→ resolver ──→ outcome and reasons
                                                          │
                                                          ▼
                                      Host or agent chooses the next action
```

**Which dependencies cost a round trip?** A parent that only governs which
child results count can share a request with those children. A child that
needs a newly fetched document or a separate permission check must wait.

In `single` mode, an eligible model-backed invocation must fit one planned
call and at most one client attempt. Otherwise decline before sending or
surface the failed attempt. Never silently split. The existing planner and
an offline HTTP recorder demonstrated one request for **212 distinct
synthetic questions**. Longer prompts produced a two-call plan that was
rejected before dispatch. Live quality, latency and cost remain open.

## Questions for review

| Audience | Decision |
| --- | --- |
| Jev authors | What guarantees apply to independent judgments under changing batch size and order? Can clients estimate request and per-question fit more accurately before dispatch? |
| decision-api authors | Should a physical call ceiling remain a consumer check or become a planner constraint? Is a non-throwing constructor for data-defined decisions worth adding? |
| Application owners | Which cases require clarification, parent selection or a hard stop? Which inputs may be evaluated speculatively? |
| CTO | Does better access to supporting evidence justify speculative work and another package? Compare with scoped search and one flat decision before promotion. |

## Reading paths

- **Product and investment** — [Applications](05-applications.md),
  [evaluation and adoption](07-evaluation.md).
- **Implementation** — [Worked policy](01-worked-policy.md),
  [compiler](02-compiler.md), [Effect runtime](03-execution.md),
  [resolution and replay](04-resolution.md).
- **Evidence** — [Reproducible offline probe](06-offline-probe.md),
  [TypeSafe cookbooks, Jevgrep and alternatives](08-precedents.md),
  [existing decision lifecycle](../../design.md).
