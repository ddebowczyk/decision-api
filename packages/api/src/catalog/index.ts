/**
 * The built-in deployment records, as shipped. Models, versions, limits and
 * endpoints live only in the JSON files; add a record there and list it here.
 * Order matters for one thing: a record that serves the same provider + model
 * as an earlier one is a variant, and does not get its own capability entry.
 *
 * @since 0.5.0
 */
import typesafe from "./deployments/typesafe.json" with { type: "json" }
import levanto from "./deployments/levanto.json" with { type: "json" }
import basal from "./deployments/basal.json" with { type: "json" }
import perplexity from "./deployments/perplexity.json" with { type: "json" }
import openai from "./deployments/openai.json" with { type: "json" }
import gemini from "./deployments/gemini.json" with { type: "json" }
import openrouter from "./deployments/openrouter.json" with { type: "json" }
import inception from "./deployments/inception.json" with { type: "json" }
import subq from "./deployments/subq.json" with { type: "json" }
import liquid from "./deployments/liquid.json" with { type: "json" }
import microsoft from "./deployments/microsoft.json" with { type: "json" }
import respan from "./deployments/respan.json" with { type: "json" }
import respanSpan02 from "./deployments/respan-span-02.json" with { type: "json" }
import clef from "./deployments/clef.json" with { type: "json" }
import clefFlash from "./deployments/clef-flash.json" with { type: "json" }
import fastino from "./deployments/fastino.json" with { type: "json" }
import jeff from "./deployments/jeff.json" with { type: "json" }
import laya from "./deployments/laya.json" with { type: "json" }
import classifierDev from "./deployments/classifier-dev.json" with { type: "json" }
import levantoNative from "./deployments/levanto-native.json" with { type: "json" }
import jeffIsolated from "./deployments/jeff-isolated.json" with { type: "json" }

export const records = [
  typesafe,
  levanto,
  basal,
  perplexity,
  openai,
  gemini,
  openrouter,
  inception,
  subq,
  liquid,
  microsoft,
  respan,
  respanSpan02,
  clef,
  clefFlash,
  fastino,
  jeff,
  laya,
  classifierDev,
  levantoNative,
  jeffIsolated
] as const
