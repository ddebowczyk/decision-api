# Change Review (Effect TS Native)

Reviews a code change by its API impact and its regression risk. Inspired by the change review example of [doeixd/discern](https://github.com/doeixd/discern).

## Pattern
- Asks a `Q.choice` (`impact`) and a `Q.boolean` (`regression`) in **one** request per change.
- `reviewVerdict` checks each answer with `Discern` against `criteria.json`, then combines the two in ordinary TypeScript.
- **Nothing ships on a doubt:** if either answer is unclear or missing, the verdict is `human-review`.

| Impact | Regression unlikely | Regression likely |
| --- | --- | --- |
| `breaking` | `migration-required` | `block` |
| anything else | `ship` | `second-reviewer` |

## Run
```sh
just cookbook llms-and-agents/change-review
just cookbook llms-and-agents/change-review --live
```
