# Shopping Cart

Recreates [TypeSafe Shopping Cart (`cart_from_primitives`)](https://docs.typesafe.ai/cookbooks/cart_from_primitives) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- **Stage 1:** Shrinking-options `Q.choice` loop extracts every menu item mentioned until `"done"`.
- **Stage 2:** Runs one batched `ItemDetails` decision (`size`, `milk`, `iced`) per item concurrently.

## Run
```sh
just cookbook extraction/shopping-cart
just cookbook extraction/shopping-cart --live
```
