# Structure Recovery

Recreates [TypeSafe Structure Recovery (`autoformat`)](https://docs.typesafe.ai/cookbooks/autoformat) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- **Stage 1:** Evaluates adjacent line pairs concurrently with `Q.boolean` (`join`) to stitch hard-wrapped paragraphs.
- **Stage 2:** Classifies each stitched block (`heading | bullet | code | paragraph`) with `Q.choice` and formats with `Match.value`.

## Run
```sh
just cookbook extraction/structure-recovery
just cookbook extraction/structure-recovery --live
```
