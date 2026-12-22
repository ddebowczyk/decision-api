# Intelliprompter

Recreates [TypeSafe Intelliprompter](https://docs.typesafe.ai/cookbooks/intelliprompter) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Batches one `Q.boolean` per uncovered talking point against the live transcript; once a note crosses `0.8`, it stays ticked and is excluded from subsequent calls.

## Run
```sh
just cookbook search-and-matching/intelliprompter
just cookbook search-and-matching/intelliprompter --live
```
