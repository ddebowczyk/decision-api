# Date Extraction

Recreates [TypeSafe Date Extraction](https://docs.typesafe.ai/cookbooks/date_extraction_cookbook) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Asks for closed-set date parts (`kind`, `month`, `day`, `offsetDays`) in a single request.
- Resolves and validates ISO dates deterministically in code once `Discern.discernChoiceAnswer` finds the `kind` clear enough (`criteria.json`).

## Run
```sh
just cookbook extraction/date-extraction
just cookbook extraction/date-extraction --live
```
