# Classifying RAG Passages

Recreates [TypeSafe Classifying RAG Passages](https://docs.typesafe.ai/cookbooks/classifying_rag_passages) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates each retrieved passage concurrently (`Effect.forEach(..., { concurrency: 4 })`) with `relevant` (`Q.boolean`), `trustworthy` (`Q.boolean`), and `quality` (`Q.score`).
- Filters out off-topic and prompt-injected passages in code before sending context to the answering model.

## Run
```sh
just cookbook llms-and-agents/classifying-rag-passages
just cookbook llms-and-agents/classifying-rag-passages --live
```
