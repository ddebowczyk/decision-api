# n8n Quickstart (Effect TS Native)

Recreates [TypeSafe n8n Quickstart](https://docs.typesafe.ai/cookbooks/n8n_quickstart) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Evaluates `team` (`Q.choice`) and `vip` (`Q.boolean`) in one request on an inbound webhook payload and routes to a Slack queue via `Match.value`.

## Run
```sh
just cookbook integrations/n8n-quickstart
just cookbook integrations/n8n-quickstart --live
```
