/**
 * Knowledge graph entity alignment: one Score + three field Nouls route pairs
 * to merge, manual review, or no link.
 * Original: https://docs.typesafe.ai/cookbooks/entity_alignment
 * Run: `just cookbook search-and-matching/entity-alignment`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { answeredValue, localEngine, runCookbook } from "../../_shared/runtime.ts"

const AlbumPair = Schema.Struct({
  wikidata: Schema.Struct({ title: Schema.String, artist: Schema.String, year: Schema.Number }),
  musicbrainz: Schema.Struct({ title: Schema.String, artist: Schema.String, year: Schema.Number })
})

const EntityAlignment = Decision.make("entity-alignment", {
  revision: "1",
  input: AlbumPair,
  questions: [
    ["matchStrength", Q.score("How strongly do these two records refer to the exact same album release?", [
      "Different albums",
      "Uncertain / partial overlap",
      "Same album"
    ])],
    ["sameTitle", Q.boolean("Do both records refer to the same album title (ignoring edition suffixes)?")],
    ["sameArtist", Q.boolean("Do both records credit the same primary artist?")],
    ["sameYear", Q.boolean("Are the release years consistent?")]
  ]
})

const align = Effect.fn("EntityAlignment.route")(function*(pair: typeof AlbumPair.Type) {
  const r = yield* Engine.decide(EntityAlignment, pair)
  const score = Option.getOrElse(answeredValue(r.answers.matchStrength), () => 0)
  const route = score >= 1.7 ? "merge" : score >= 0.8 ? "manual-review" : "no-link"
  return {
    pair: `${pair.wikidata.title} <-> ${pair.musicbrainz.title}`,
    route,
    score,
    fields: {
      sameTitle: Option.getOrElse(answeredValue(r.answers.sameTitle), () => 0),
      sameArtist: Option.getOrElse(answeredValue(r.answers.sameArtist), () => 0),
      sameYear: Option.getOrElse(answeredValue(r.answers.sameYear), () => 0)
    }
  }
})

const program = Effect.forEach(
  [
    { wikidata: { title: "Kind of Blue", artist: "Miles Davis", year: 1959 }, musicbrainz: { title: "Kind of Blue (Legacy Edition)", artist: "Miles Davis", year: 1959 } },
    { wikidata: { title: "Blue", artist: "Joni Mitchell", year: 1971 }, musicbrainz: { title: "Blue Train", artist: "John Coltrane", year: 1958 } }
  ],
  align,
  { concurrency: 2 }
)

const offline = localEngine(({ questionId, input }) => {
  const p = input as typeof AlbumPair.Type
  const same = p.wikidata.artist === p.musicbrainz.artist
  if (questionId === "matchStrength") return same ? "Same album" : "Different albums"
  return same ? 0.97 : 0.04
})

runCookbook(program, offline)
