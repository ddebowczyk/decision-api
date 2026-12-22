# Feeder-Cam Visit Log

Recreates [TypeSafe Feeder-Cam Visit Log (`feeder_watch`)](https://docs.typesafe.ai/cookbooks/feeder_watch) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates five questions (`birdPresent`, `birdBox`, `species`, `feeding`, `clarity`) per camera frame in a single multimodal call and aggregates detected visits per species in code.

## Run
```sh
just cookbook image-processing/feeder-watch
just cookbook image-processing/feeder-watch --live
```
