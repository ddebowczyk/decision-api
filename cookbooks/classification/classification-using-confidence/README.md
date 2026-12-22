# Classification Using Confidence

Recreates [TypeSafe Classification Using Confidence](https://docs.typesafe.ai/cookbooks/classification_using_confidence) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Runs a single `Q.choice` over fine-grained categories.
- `reportIndustry` checks the answer with `Discern.discernChoiceAnswer`: reports the fine-grained label at or above `minProbability` in `criteria.json`, otherwise backs off to the parent division.
- A filing without an answer is `Unclassified`; no division is guessed.

## Run
```sh
just cookbook classification/classification-using-confidence
just cookbook classification/classification-using-confidence --live
```
