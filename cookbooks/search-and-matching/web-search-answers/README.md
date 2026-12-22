# Answers from Web Search

Recreates [TypeSafe Answers from Web Search](https://docs.typesafe.ai/cookbooks/web_search_answers) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Uses `SearchGate` (`needsSearch`, `ambiguous`) before querying search, then runs `EnoughEvidence` (`sufficient`) after each snippet to stop reading as soon as evidence crosses threshold.

## Run
```sh
just cookbook search-and-matching/web-search-answers
just cookbook search-and-matching/web-search-answers --live
```
