# Banking Assistant (Effect TS Native)

Recreates [TypeSafe Banking Assistant](https://docs.typesafe.ai/cookbooks/pydantic_ai_banking_assistant) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Auto-routes when `Discern.discernChoiceAnswer` is `Certain` under `criteria.json`; on ambiguous requests (e.g. lost wallet + unauthorized charge), reads `evidence.probabilities` to offer the top-2 candidate routes for clarification.
- Without an answer it asks again and suggests no route.

## Run
```sh
just cookbook integrations/pydantic-ai-banking-assistant
just cookbook integrations/pydantic-ai-banking-assistant --live
```
