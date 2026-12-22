# Pydantic AI Quickstart (Effect TS Native)

Recreates [TypeSafe Pydantic AI Quickstart](https://docs.typesafe.ai/cookbooks/pydantic_ai_quickstart) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Maps every typed output field (`urgent`, `department`, `sentiment`) to a calibrated System One question in one `Decision.make` call, exposing typed values and probabilities directly to Effect code.

## Run
```sh
just cookbook integrations/pydantic-ai-quickstart
just cookbook integrations/pydantic-ai-quickstart --live
```
