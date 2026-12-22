# Re-ranking

Recreates [TypeSafe Re-ranking](https://docs.typesafe.ai/cookbooks/rerank_typesafe) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates each BM25 candidate pair `(query, passage)` concurrently with `Q.boolean` (`relevant`) and re-ranks by calibrated probability.

## Run
```sh
just cookbook search-and-matching/rerank
just cookbook search-and-matching/rerank --live
```
