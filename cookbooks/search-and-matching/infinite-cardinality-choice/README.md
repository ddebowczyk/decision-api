# Infinite Cardinality Choice

Recreates [TypeSafe Infinite Cardinality Choice](https://docs.typesafe.ai/cookbooks/infinite_cardinality_choice) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- **Stage 1:** Concurrent `Q.boolean` over short summaries narrows a large catalog to top candidates.
- **Stage 2:** Concurrent `Q.boolean` over full descriptions refines to finalists.
- **Stage 3:** Single head-to-head `Q.choice` selects the winning item with calibrated confidence.

## Run
```sh
just cookbook search-and-matching/infinite-cardinality-choice
just cookbook search-and-matching/infinite-cardinality-choice --live
```
