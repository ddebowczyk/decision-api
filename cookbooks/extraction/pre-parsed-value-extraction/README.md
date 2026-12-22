# Pre-Parsed Value Extraction

Recreates [TypeSafe Pre-Parsed Value Extraction](https://docs.typesafe.ai/cookbooks/pre_parsed_value_extraction_cookbook) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Extracts exact regex candidates (zero hallucinated typos), passes them as closed-set `Q.choice` options, and normalizes the chosen span deterministically in code.

## Run
```sh
just cookbook extraction/pre-parsed-value-extraction
just cookbook extraction/pre-parsed-value-extraction --live
```
