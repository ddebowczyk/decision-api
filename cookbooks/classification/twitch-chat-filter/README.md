# Twitch Chat Filter

Recreates [TypeSafe Twitch Chat Filter](https://docs.typesafe.ai/cookbooks/twitch_chat_filter) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Evaluates three independent `Q.boolean` checks (`hide`, `spoiler`, `question`) in one request per chat message.
- Processes messages concurrently (`{ concurrency: 4 }`) and maps probabilities to viewer display rules (`hide`, `blur-spoiler`, `highlight-question`, `show`).
- Fails closed: when `hide` or `spoiler` is refused or invalid, the message is hidden or blurred, and its score is reported as `null`.

## Run
```sh
just cookbook classification/twitch-chat-filter
just cookbook classification/twitch-chat-filter --live
```
