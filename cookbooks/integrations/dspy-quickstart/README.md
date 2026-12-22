# DSPy Quickstart (Effect TS Native)

Recreates [TypeSafe DSPy Quickstart](https://docs.typesafe.ai/cookbooks/dspy_quickstart) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Expresses a multi-field DSPy signature (`recommend`, `aspect`, `rating`) as one typed `Decision.make` specification with calibrated probabilities.

## Run
```sh
just cookbook integrations/dspy-quickstart
just cookbook integrations/dspy-quickstart --live
```
