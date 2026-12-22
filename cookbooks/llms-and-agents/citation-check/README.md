# Double-Checking Citations

Recreates [TypeSafe Double-Checking Citations](https://docs.typesafe.ai/cookbooks/citation_check) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Sends `(claim, quotedContext)` to a single `Q.choice` (`supported | partial | contradicted`) to catch hallucinated or misquoted citations.

## Run
```sh
just cookbook llms-and-agents/citation-check
just cookbook llms-and-agents/citation-check --live
```
