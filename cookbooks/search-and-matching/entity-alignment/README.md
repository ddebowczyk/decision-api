# Knowledge Graph Entity Alignment

Recreates [TypeSafe Entity Alignment](https://docs.typesafe.ai/cookbooks/entity_alignment) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates one `Q.score` (`matchStrength`) plus three field-level `Q.boolean` checks (`sameTitle`, `sameArtist`, `sameYear`) in a single request per candidate pair to route to `merge`, `manual-review`, or `no-link`.

## Run
```sh
just cookbook search-and-matching/entity-alignment
just cookbook search-and-matching/entity-alignment --live
```
