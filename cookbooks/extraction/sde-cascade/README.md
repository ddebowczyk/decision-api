# SDE Cascade

Recreates [TypeSafe SDE Cascade](https://docs.typesafe.ai/cookbooks/sde_cascade) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Takes a cheap model's structured extraction and verifies every field (`vendorOk`, `totalOk`, `dueDateOk`) in one batched `Decision.make` call.
- Accepts immediately when all checks pass `>= 0.85`; escalates to a stronger reasoning model only on flagged fields.

## Run
```sh
just cookbook extraction/sde-cascade
just cookbook extraction/sde-cascade --live
```
