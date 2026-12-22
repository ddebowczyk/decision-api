# Function Calling

Recreates [TypeSafe Function Calling](https://docs.typesafe.ai/cookbooks/function_calling) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Define one `Decision.make` bundling tool selection (`Q.choice`) and closed-set arguments (`side`, `ticker`, `orderType`).
- Gate execution on `topProbability` (`>= 0.8`) and branch with `Match.value` to either `Execute` or `Clarify`.
- Clarify when a required argument is unanswered or its placeholder (`unknown`, `n/a`), so an order never runs with a made-up value.
- Process multiple requests concurrently with bounded `Effect.forEach(..., { concurrency: 3 })`.

## Run
```sh
just cookbook llms-and-agents/function-calling
just cookbook llms-and-agents/function-calling --live
```
