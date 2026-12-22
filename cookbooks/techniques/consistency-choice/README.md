# Self-Consistency: Choices

Recreates [TypeSafe Self-Consistency: Choices](https://docs.typesafe.ai/cookbooks/consistency_choice_cookbook) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates the same input concurrently with forward and reversed `Q.choice` option order to measure label stability without needing an answer key.

## Run
```sh
just cookbook techniques/consistency-choice
just cookbook techniques/consistency-choice --live
```
