# Procedure Routing (Effect TS Native)

Routes a request to one of several procedures and runs it. Inspired by the procedure registry of [doeixd/discern](https://github.com/doeixd/discern).

## Pattern
- **Code rules out what cannot apply.** `procedures.json` lists the change states each procedure works in. With none left, the outcome is `Unavailable` and no request is made.
- **The model sees only the question.** The change and its diff go to the chosen procedure, not into the routing request.
- **An unclear choice runs nothing.** Unless `Discern.discernChoiceAnswer` is `Certain` under `criteria.json`, the outcome is `Clarify` with the reason.
- **"None of these" is always an option**, even when one procedure is left. Otherwise "Release it again" would run `explain`, the only procedure that a released change allows.

Adding a procedure changes how the probabilities are shared out, so check the criteria again when the list changes.

## Run
```sh
just cookbook llms-and-agents/procedure-routing
just cookbook llms-and-agents/procedure-routing --live
```
