# Hierarchical Classification

Recreates [TypeSafe Hierarchical Classification](https://docs.typesafe.ai/cookbooks/hierarchical_classification) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Expands the top `beamWidth` nodes at each taxonomy depth concurrently via `Effect.forEach(..., { concurrency: beamWidth })`.
- Multiplies calibrated `Q.choice` probabilities along each path to score leaf candidates.

## Run
```sh
just cookbook classification/hierarchical-classification
just cookbook classification/hierarchical-classification --live
```
