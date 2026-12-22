# Reading a Scanned Vaccination Record

Recreates [TypeSafe Reading a Scanned Vaccination Record](https://docs.typesafe.ai/cookbooks/reading_scanned_documents) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Combines `Q.boolean`, `Q.box`, and `Q.choice` (with an explicit `"unreadable"` option) over a scanned image on `jev-1.14.0`.
- Runs a text-only follow-up `Q.boolean` to verify whether the recorded dose covers the planned trip.

## Run
```sh
just cookbook image-processing/reading-scanned-documents
just cookbook image-processing/reading-scanned-documents --live
```
