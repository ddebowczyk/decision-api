# Parallel Questions

Recreates [TypeSafe Parallel Questions](https://docs.typesafe.ai/cookbooks/parallel_questions) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Batches 13 independent `Q.boolean` regulatory questions into **1 call** on independent deployments (`Deployment.typesafe`), compared via `Planner.plan` against 13 isolated calls on a joint deployment (`Deployment.perplexity`).

## Run
```sh
just cookbook techniques/parallel-questions
just cookbook techniques/parallel-questions --live
```
