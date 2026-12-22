# Autoresearch Feature Discovery

Recreates [TypeSafe Autoresearch Feature Discovery](https://docs.typesafe.ai/cookbooks/autoresearch_feature_discovery) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates a bank of proposed `Q.boolean` feature questions in one batched call per row to produce calibrated `[0, 1]` tabular features for downstream classifiers (e.g. CatBoost or linear scoring).

## Run
```sh
just cookbook techniques/autoresearch-feature-discovery
just cookbook techniques/autoresearch-feature-discovery --live
```
