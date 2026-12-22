/**
 * Shopping cart from primitives: shrinking-options Choice loop to find items,
 * then one batched request per item for modifiers.
 * Original: https://docs.typesafe.ai/cookbooks/cart_from_primitives
 * Run: `just cookbook extraction/shopping-cart`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const MENU = ["latte", "espresso", "croissant", "matcha"] as const

const ItemDetails = Decision.make("cart-item-details", {
  revision: "1",
  input: Schema.Struct({ order: Schema.String, item: Schema.String }),
  questions: [
    ["size", Q.choice("What size for this item?", ["small", "medium", "large", "n/a"])],
    ["milk", Q.choice("What milk for this item?", ["whole", "oat", "almond", "none"])],
    ["iced", Q.boolean("Did the customer ask for this item iced?")]
  ]
})

const buildCart = Effect.fn("ShoppingCart.build")(function*(order: string) {
  let remaining: ReadonlyArray<string> = [...MENU]
  const picked: Array<string> = []

  // Stage 1: shrinking-options Choice loop until "done"
  while (remaining.length > 0) {
    const [first, ...rest] = remaining
    if (first === undefined) break
    const options: readonly [string, string, ...string[]] = [first, "done", ...rest]
    const PickNext = Decision.make(`pick-item-${picked.length}`, {
      revision: "1",
      input: Schema.Struct({ order: Schema.String, alreadyPicked: Schema.Array(Schema.String) }),
      questions: [["next", Q.choice("Which remaining menu item is also in the order?", options)]]
    })
    const r = yield* Engine.decide(PickNext, { order, alreadyPicked: picked })
    const item = Option.getOrElse(answeredValue(r.answers.next), () => "done")
    if (item === "done") break
    picked.push(item)
    remaining = remaining.filter((x) => x !== item)
  }

  // Stage 2: one batched request per item concurrently
  return yield* Effect.forEach(
    picked,
    (item) =>
      Engine.decide(ItemDetails, { order, item }).pipe(
        Effect.map((r) => ({
          item,
          size: Option.getOrElse(answeredValue(r.answers.size), () => "medium"),
          milk: Option.getOrElse(answeredValue(r.answers.milk), () => "none"),
          iced: Option.getOrElse(answeredValue(r.answers.iced), () => 0) >= 0.5
        }))
      ),
    { concurrency: 4 }
  )
})

const program = buildCart("Can I get a large iced oat latte and a butter croissant?")

const offline = localEngine(({ definition, questionId, input }) => {
  if (definition.name.startsWith("pick-item-")) {
    const { alreadyPicked } = input as { readonly alreadyPicked: ReadonlyArray<string> }
    if (!alreadyPicked.includes("latte")) return "latte"
    if (!alreadyPicked.includes("croissant")) return "croissant"
    return "done"
  }
  const { item } = input as { readonly item: string }
  if (questionId === "size") return item === "latte" ? "large" : "n/a"
  if (questionId === "milk") return item === "latte" ? "oat" : "none"
  return item === "latte" ? 0.98 : 0.02
})

runCookbook(program, offline)
