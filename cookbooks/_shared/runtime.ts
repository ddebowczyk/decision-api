/**
 * Shared offline/live runner for @decisions/api cookbooks.
 * Runs offline with a deterministic FakeEngine / Engine.local layer by default;
 * pass `--live` (with TYPESAFE_API_KEY in .env) to run against live TypeSafe Jev.
 */
import { Effect, Layer, Option } from "effect"
import { FetchHttpClient } from "effect/http"
import { type Answer, Deployment, Engine, Errors, type Evidence, type ImageInput } from "@decisions/api"
import { Provider } from "@decisions/api/providers"

export const isLive: boolean = process.argv.includes("--live")

/** Offline Engine.local helper using the TypeSafe snapshot for full System One fidelity. */
export const localEngine = (answer: Engine.LocalOptions["answer"]): Layer.Layer<Engine.Engine> =>
  Engine.local({ deployment: Deployment.typesafe, model: "jev-1.14.0", answer })

/** Valid 280x280 PNG (155 bytes, within Jev's 280..1568px bounds) for offline multimodal / Box cookbook runs. */
export const sampleImage: ImageInput = {
  format: "png",
  dataBase64:
    "iVBORw0KGgoAAAANSUhEUgAAARgAAAEYCAAAAACi5bZQAAAAYklEQVR42u3BAQEAAACCIP+vbkhAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHwaM2cAAalku0EAAAAASUVORK5CYII="
}

/** Extract an answered value as Option. */
export const answeredValue = <A, E extends Evidence.Evidence>(answer: Answer.Answer<A, E>): Option.Option<A> =>
  answer.status === "answered" ? Option.some(answer.value) : Option.none()

/**
 * Top probability of a finite distribution. None for a label-only answer: the
 * provider's own confidence has its own meaning and is not a probability.
 */
export const topProbability = <A, E extends Evidence.Evidence>(answer: Answer.Answer<A, E>): Option.Option<number> => {
  if (answer.status !== "answered" || answer.evidence.kind !== "finite-distribution") return Option.none()
  const probs = Object.values(answer.evidence.probabilities) as ReadonlyArray<number>
  return probs.length > 0 ? Option.some(Math.max(...probs)) : Option.none()
}

/** Run a cookbook Effect offline by default, or against live TypeSafe Jev with `--live`. */
export const runCookbook = <A, E>(
  program: Effect.Effect<A, E, Engine.Engine>,
  offlineLayer: Layer.Layer<Engine.Engine, unknown>,
  liveOptions: Parameters<typeof Provider.typesafe>[0] = {}
): void => {
  const layer = isLive
    ? Engine.layerFor(Provider.typesafe(liveOptions)).pipe(Layer.provide(FetchHttpClient.layer))
    : offlineLayer
  const main = program.pipe(
    Effect.tap((out) => Effect.sync(() => { if (out !== undefined) console.log(JSON.stringify(out, null, 2)) })),
    Effect.catch((e) => Effect.sync(() => {
      console.error(Errors.explain(e))
      process.exitCode = 1
    })),
    Effect.provide(layer)
  )
  void Effect.runPromise(main)
}
