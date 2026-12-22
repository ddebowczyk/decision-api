# Self-Consistency: Nouls

Recreates [TypeSafe Self-Consistency: Nouls](https://docs.typesafe.ai/cookbooks/consistency_noul_cookbook) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates a `Q.boolean` proposition and its negation in the same independent call and checks `|P(covered) + P(excluded) - 1|` for calibration consistency.

## Run
```sh
just cookbook techniques/consistency-noul
just cookbook techniques/consistency-noul --live
```
