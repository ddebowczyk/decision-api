# Tool-Call Safety Gate (Effect TS Native)

Recreates [TypeSafe Tool-Call Safety Gate](https://docs.typesafe.ai/cookbooks/langchain_safety_gate) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Evaluates a support tool gate (`run | approve | refuse`) concurrently across a labeled dataset and computes gate accuracy.

## Run
```sh
just cookbook integrations/langchain-safety-gate
just cookbook integrations/langchain-safety-gate --live
```
