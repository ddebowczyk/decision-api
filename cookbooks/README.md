# TypeSafe.ai Cookbooks in Effect TS (`@decisions/api`)

All 36 [TypeSafe.ai / Jev cookbooks](https://docs.typesafe.ai/cookbooks) recreated as self-contained, idiomatic **Effect TS 4.1.7** micro-examples using `@decisions/api`.

Every cookbook runs **offline by default** (using deterministic `FakeEngine` / `Engine.local` layers, zero keys or network needed) and supports `--live` against TypeSafe Jev when `TYPESAFE_API_KEY` is set in `.env`:

```sh
just cookbook llms-and-agents/function-calling
just cookbook llms-and-agents/function-calling --live
just cookbooks-check
```

Three more [Discern patterns](#discern-patterns) come from another project.

## LLMs and agents (`llms-and-agents/`)
- [function-calling](llms-and-agents/function-calling/README.md) — Typed trading tool selection and closed-set argument filling with confidence gates.
- [skill-suggestion](llms-and-agents/skill-suggestion/README.md) — Two-stage ranking and verification over a skill catalog.
- [llm-guardrails](llms-and-agents/llm-guardrails/README.md) — Single-request input/output screening with pass / review / block / escalate thresholds.
- [citation-check](llms-and-agents/citation-check/README.md) — Verify whether a cited passage supports a claim.
- [verify-llm-outputs](llms-and-agents/verify-llm-outputs/README.md) — Three parallel Noul checks verifying faithfulness against source paragraphs.
- [classifying-rag-passages](llms-and-agents/classifying-rag-passages/README.md) — Score retrieved RAG passages concurrently and filter what reaches the answering model.
- [basic-memory](llms-and-agents/basic-memory/README.md) — Decide which turns are worth remembering and inject memories into later turns.

## Classification (`classification/`)
- [hierarchical-classification](classification/hierarchical-classification/README.md) — Parallel beam search over Choice probabilities across a multi-level taxonomy.
- [classification-using-confidence](classification/classification-using-confidence/README.md) — Back off from fine-grained category to parent division when confidence is low.
- [twitch-chat-filter](classification/twitch-chat-filter/README.md) — Concurrent 3-question moderation deciding hide / blur / highlight / show per message.

## Extraction (`extraction/`)
- [sde-cascade](extraction/sde-cascade/README.md) — Cheap extraction verified per field by Jev; escalate to a stronger model only on flags.
- [date-extraction](extraction/date-extraction/README.md) — Extract absolute and relative date components and resolve/validate in pure code.
- [pre-parsed-value-extraction](extraction/pre-parsed-value-extraction/README.md) — Regex candidate extraction + Jev Choice selection + deterministic normalization.
- [structure-recovery](extraction/structure-recovery/README.md) — Two-stage line stitching and block classification to reconstruct Markdown.
- [shopping-cart](extraction/shopping-cart/README.md) — Shrinking-options Choice loop to find items + batched per-item modifiers.

## Search and matching (`search-and-matching/`)
- [rerank](search-and-matching/rerank/README.md) — Score BM25 shortlist candidates concurrently with Noul and re-rank by probability.
- [infinite-cardinality-choice](search-and-matching/infinite-cardinality-choice/README.md) — Three-stage funnel (short Noul -> long Noul -> top-K Choice) over a large catalog.
- [semantic-find](search-and-matching/semantic-find/README.md) — Single-request Choice over line IDs paired with an answerability Noul.
- [web-search-answers](search-and-matching/web-search-answers/README.md) — Decision-driven search loop: whether to search, which hits to read, and when to stop.
- [entity-alignment](search-and-matching/entity-alignment/README.md) — Route record pairs to merge / review / no-link using a Score plus field Nouls.
- [intelliprompter](search-and-matching/intelliprompter/README.md) — Live transcript progress tracker ticking off presenter notes once above threshold.

## Techniques (`techniques/`)
- [consistency-choice](techniques/consistency-choice/README.md) — Measure self-consistency across repeated Choice evaluations without labels.
- [consistency-noul](techniques/consistency-noul/README.md) — Measure self-consistency across repeated Noul evaluations on borderline claims.
- [parallel-questions](techniques/parallel-questions/README.md) — Compare batched multi-question calls vs. sequential calls with `Planner.preview`.
- [autoresearch-feature-discovery](techniques/autoresearch-feature-discovery/README.md) — Iterative feature-question evaluation loop turning Jev probabilities into tabular features.

## Image processing (`image-processing/`)
- [reading-scanned-documents](image-processing/reading-scanned-documents/README.md) — Locate vaccine entries with Noul + Box, read dose years, and check trip coverage.
- [ocr-confidence-bounding-boxes](image-processing/ocr-confidence-bounding-boxes/README.md) — Box OCR fields and cross-check full-page vs. cropped confidence for review.
- [feeder-watch](image-processing/feeder-watch/README.md) — Multi-question frame analysis with Box localization turned into a species visit log.

## Integrations (`integrations/`)
- [langchain-quickstart](integrations/langchain-quickstart/README.md) — Gate a proposed tool call into execute / review / refuse by confidence.
- [langchain-safety-gate](integrations/langchain-safety-gate/README.md) — Grade a support tool-call safety gate across a labeled evaluation suite.
- [pydantic-ai-quickstart](integrations/pydantic-ai-quickstart/README.md) — Structured multi-field decision agent using `Bridge.toDecisionModel` / `Engine.decide`.
- [pydantic-ai-banking-assistant](integrations/pydantic-ai-banking-assistant/README.md) — Route banking intents and present top-K clarifying options when probability is low.
- [dspy-quickstart](integrations/dspy-quickstart/README.md) — Typed signature-style multi-field decision pipeline in pure Effect.
- [question-tuning](integrations/question-tuning/README.md) — Compare a single Noul vs. decomposed sub-questions against labeled accuracy/Brier score.
- [n8n-quickstart](integrations/n8n-quickstart/README.md) — Webhook message intake routed to teams via Effect workflow steps.
- [n8n-support-triage](integrations/n8n-support-triage/README.md) — Five-team support routing with confidence holdback and threshold calibration.

## Discern patterns

Not TypeSafe.ai cookbooks: these rebuild ideas from [doeixd/discern](https://github.com/doeixd/discern) with `@decisions/api/discern`. They share no code with it.

- [change-review](llms-and-agents/change-review/README.md) — Combine an API impact Choice and a regression Noul from one request into block / migrate / second reviewer / ship / human review.
- [procedure-routing](llms-and-agents/procedure-routing/README.md) — Rule out procedures in code, route on the question alone, then run the chosen one or ask for clarification.
- [threshold-calibration](techniques/threshold-calibration/README.md) — Ask once per labelled example and compare candidate probability bands by coverage and accuracy.
