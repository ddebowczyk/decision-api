/**
 * Double-checking citations against their source document.
 * Original: https://docs.typesafe.ai/cookbooks/citation_check
 * Run: `just cookbook llms-and-agents/citation-check`
 */
import { Effect, Option, Schema } from "effect"
import { Decision, Engine, Q } from "@decisions/api"
import { FakeEngine } from "@decisions/api/testing"
import { answeredValue, localEngine, runCookbook, topProbability } from "../../_shared/runtime.ts"

const CitationDecision = Decision.make("citation-check", {
  revision: "1",
  input: Schema.Struct({
    claim: Schema.String,
    quotedContext: Schema.String
  }),
  questions: [
    ["verdict", Q.choice("Does the quoted source context support the claim?", [
      ["supported", "The quoted context directly backs up the claim"],
      ["partial", "The context relates to the claim but omits or softens a key detail"],
      ["contradicted", "The context contradicts or does not support the claim"]
    ])]
  ]
})

const checkCitation = Effect.fn("CitationCheck.verify")(function*(claim: string, quotedContext: string) {
  const r = yield* Engine.decide(CitationDecision, { claim, quotedContext })
  return {
    claim,
    verdict: Option.getOrElse(answeredValue(r.answers.verdict), () => "contradicted"),
    confidence: Option.getOrElse(topProbability(r.answers.verdict), () => 0)
  }
})

const program = Effect.forEach(
  [
    {
      claim: "RFC 9110 requires servers to return 405 with an Allow header.",
      quotedContext: "The origin server MUST generate an Allow header field in a 405 response containing a list of the target resource's currently supported methods."
    },
    {
      claim: "HTTP/2 removes all status codes above 499.",
      quotedContext: "HTTP/2 preserves the semantics of HTTP status codes defined in RFC 9110."
    }
  ],
  ({ claim, quotedContext }) => checkCitation(claim, quotedContext),
  { concurrency: 2 }
)

const offline = localEngine(({ input }) => {
  const claim = (input as { readonly claim: string }).claim
  return claim.includes("405")
    ? FakeEngine.distribution({ supported: 0.97, partial: 0.02, contradicted: 0.01 })
    : FakeEngine.distribution({ supported: 0.01, partial: 0.03, contradicted: 0.96 })
})

runCookbook(program, offline)
