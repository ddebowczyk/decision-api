# Line-by-Line Search

Recreates [TypeSafe Line-by-Line Search (`semantic_find`)](https://docs.typesafe.ai/cookbooks/semantic_find) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Batches `Q.boolean` (`answerable`) + `Q.choice` (`bestLine` over line IDs) in one request so unanswerable queries return `null` instead of a forced line match.

## Run
```sh
just cookbook search-and-matching/semantic-find
just cookbook search-and-matching/semantic-find --live
```
