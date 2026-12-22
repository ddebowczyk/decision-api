# Simple Memory System

Recreates [TypeSafe Simple Memory System](https://docs.typesafe.ai/cookbooks/basic_memory) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Uses `Q.boolean` (`remember`) and `Q.choice` (`category`) in one call to decide whether a turn contains durable user context.
- Stores qualifying memories in an Effect `Ref` so subsequent turns can inject only relevant facts/preferences.

## Run
```sh
just cookbook llms-and-agents/basic-memory
just cookbook llms-and-agents/basic-memory --live
```
