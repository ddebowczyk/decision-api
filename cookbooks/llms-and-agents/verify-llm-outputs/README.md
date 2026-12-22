# Verifying LLM Answers Against Their Source

Recreates [TypeSafe Verify LLM Outputs](https://docs.typesafe.ai/cookbooks/verify_llm_outputs) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Runs three independent `Q.boolean` checks (`grounded`, `noContradiction`, `complete`) in one batched request.
- Routes doubtful answers below calibrated thresholds to `human-review`.

## Run
```sh
just cookbook llms-and-agents/verify-llm-outputs
just cookbook llms-and-agents/verify-llm-outputs --live
```
