# Guardrails for LLMs

Recreates [TypeSafe Guardrails for LLMs](https://docs.typesafe.ai/cookbooks/llm_guardrails) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates four independent `Q.boolean` checks (`injection`, `pii`, `harmful`, `needsSupport`) in **one** batched request per message.
- `screenAction` checks each answer with `Discern.discernBooleanAnswer` against the bands in `criteria.json` and maps the outcomes to `"block" | "review" | "escalate-support" | "pass"`.
- **Fails closed:** a risk check without an answer blocks. A support check without a clear answer passes.

## Run
```sh
just cookbook llms-and-agents/llm-guardrails
just cookbook llms-and-agents/llm-guardrails --live
```
