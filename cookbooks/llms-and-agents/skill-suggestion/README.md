# Skill Suggestion

Recreates [TypeSafe Skill Suggestion](https://docs.typesafe.ai/cookbooks/skill_suggestion) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- **Stage 1 (`skill-shortlist`):** One `Q.choice` selects the top candidate skill (or `none`); `Discern.discernChoiceAnswer` decides whether it is clear enough to verify.
- **Stage 2 (`skill-verify`):** A focused `Q.boolean` verifies whether the top candidate truly applies before suggesting it.
- The limits of both stages are in `criteria.json`. An unanswered stage suggests nothing.

## Run
```sh
just cookbook llms-and-agents/skill-suggestion
just cookbook llms-and-agents/skill-suggestion --live
```
