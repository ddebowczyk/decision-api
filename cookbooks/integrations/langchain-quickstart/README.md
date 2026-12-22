# LangChain Quickstart (Effect TS Native)

Recreates [TypeSafe LangChain Quickstart](https://docs.typesafe.ai/cookbooks/langchain_quickstart) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Screens proposed agent tool calls with a `Q.choice` (`run | review | refuse`) and escalates `run` verdicts below `minProbability` in `criteria.json` to human `review`, using `Discern.discernChoiceAnswer`.
- A call that could not be judged also goes to `review`.

## Run
```sh
just cookbook integrations/langchain-quickstart
just cookbook integrations/langchain-quickstart --live
```
