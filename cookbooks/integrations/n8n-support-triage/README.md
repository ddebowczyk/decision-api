# Support Inbox Triage (Effect TS Native)

Recreates [TypeSafe Support Inbox Triage](https://docs.typesafe.ai/cookbooks/n8n_support_triage) natively in Effect TS 4.1.7 using `@decisions/api`.

## Pattern
- Routes support messages across five teams with `Q.choice`, holding back tickets for `human-triage` unless `Discern.discernChoiceAnswer` is `Certain` under `criteria.json`.

## Run
```sh
just cookbook integrations/n8n-support-triage
just cookbook integrations/n8n-support-triage --live
```
