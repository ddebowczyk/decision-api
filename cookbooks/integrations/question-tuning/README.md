# Question Tuning

Recreates [TypeSafe Question Tuning](https://docs.typesafe.ai/cookbooks/question_tuning) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates a single `Q.boolean` against a decomposed 3-question `Decision.make` (`withinWindow * unused * notFinalSale`) on labeled cases and compares Brier scores.

## Run
```sh
just cookbook integrations/question-tuning
just cookbook integrations/question-tuning --live
```
