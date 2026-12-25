# Evaluation and adoption

The useful question is whether more users reach the right evidence sooner
and at an acceptable cost. A lower call count can help. It can also hide
more speculative work, missing answers or a worse route.

## Gate 1 — Prove the local semantics

Use synthetic fixtures and a small source-tree interpreter as a test oracle.
It belongs in tests only. Compare the selected path, outcome, reason codes
and evidence used against the compiled resolver.

| Check | Expected property |
| --- | --- |
| [Worked policy](01-worked-policy.md) | Enumerate all 81 combinations of Hit, Miss and Unknown across four slots. Expand Unknown to refusal, abstention and malformed evidence in separate cases. |
| Generated bounded trees | Source evaluation agrees with compiled evaluation for fixed observations. Repeated references share one slot. |
| Thresholds and negation | Exercise both inclusive boundaries, values between them and every operator with Unknown. Negation never turns absent evidence into a hit. |
| Eligibility | Excluding a target removes its exclusive prompts, descriptors and inputs before encoding. A shared fact survives only through a remaining eligible use. |
| Invalid policies | Reject duplicate IDs, dangling references, unsupported versions, unknown fields, invalid bounds and incompatible tests. Return precise diagnostics together. |
| Stability | Reordering unrelated siblings under exclusive selection leaves the outcome unchanged. Changing ordered model options changes the definition identity. |
| Replay | Same authorized binding and observations reproduce the decision. A changed projection or missing slot makes reuse ineligible. |

Use `@effect/vitest` and `it.effect` for composition. Keep normal tests
service-free. Check strict schema parity if an external authoring schema is
published. Keep the pure core independent of Node and the browser.

## Gate 2 — Prove the dispatch boundary

Use [ScriptedHttp](../../../packages/api/src/testing/ScriptedHttp.ts) with
the actual engine and codec. [The offline probe](06-offline-probe.md)
establishes a subset of these checks on the present library.

- Compare the requested IDs, encoded keys, resolved IDs and attempt ledger.
  Cover caller and neutral wire IDs. A local result or rejected plan makes
  zero requests. The accepted single-call path sends every required ID once.
- Exercise splits, oversized state, unknown grouping, a joint-only deployment,
  an invalid response envelope, a missing answer, stale plans, 429s and
  cancellation. Verify a disabled fallback path and the shared attempt cap.
- Under `TestClock`, cancel an obsolete voice turn and expire a deadline.
  No late result may trigger an action. Check the actual deployed client
  for implicit redirects and retries separately.
- Put a distinct synthetic marker in every forbidden branch. Inspect the
  whole encoded body, logs, explanations and tool results for leaks. Change
  permissions between selection and source read. Ensure stale handles fail.

Require zero scope escapes, silent contract violations or mismatches with the
reference semantics. One such failure stops adoption regardless of accuracy.

## Gate 3 — Compare paid strategies on the same task

Use an approved, labeled corpus. Start with synthetic and public inputs.
For knowledge search, label the authorized product, acceptable topics and
supporting **source sections**. Include unanswerable cases, incompatible
versions, similar product names, paraphrases, multiple intents, noisy
transcripts, English and Polish. Split by underlying question family so a
paraphrase cannot leak from calibration into the test set.

| Baseline or candidate | What it isolates |
| --- | --- |
| Scoped search without a semantic router | Whether routing contributes at all |
| One Choice with a no-fit alternative | Whether the hierarchy improves on a simple decision |
| One independent question per request | Effect of batching the same prompts and state |
| Compiled `single` policy | One-call coverage, speculative cost and end-to-end benefit |
| Staged policy and bounded beam, when available | Whether selective evaluation beats the extra round trips |
| Existing reusable router, if compatible | Whether new library code is warranted |

Hold the catalog, retriever, agent, prompt versions, model, input projection
and tool limits fixed where comparable. Record differences explicitly.
Randomize run order. Separate cold and warm runs. Repeat a subset to measure
variance. Freeze probability bands and model versions before the held-out
run. Report paired deltas with uncertainty and the actual sample counts.

### A failure mode at large fan-out

Suppose a no-match input has 100 eligible siblings and each test has a 1%
false-positive rate. Under the deliberately simplifying assumption of
statistically independent errors, the chance of at least one spurious hit is
`1 − 0.99¹⁰⁰ ≈ 63%`. A spurious hit can trigger either a wrong destination
or a needless clarification. Actual errors can be correlated. The model's
independent question interface makes no statistical independence guarantee.

Measure errors for the **whole sibling group** as width increases, including
cases with no valid destination. If this dominates, compare smaller scoped
groups, an explicit applicability gate and a Choice with a no-fit option.
Tune them on calibration data and compare on the same held-out task.

### Measures that determine the decision

- **Measure destination accuracy** among selected cases. Report coverage,
  false routes on no-answer cases, clarification and inconclusive rates.
  Report the share of answerable cases in which an approved supporting
  section was actually opened. A correct product alone earns no credit.
- **Check calibration** by score band, class and locale. Inspect
  ambiguous siblings, parent fallbacks and the effect of catalog size on
  false positives. Evaluate mistaken selection and excessive abstention
  together.
- **Time the flow** at median and p95. Track planner and model time, time to
  first supporting source and time from end of speech to useful audio.
  Count interruptions and timeouts in the report.
- **Measure cost** using calls, HTTP attempts, input bytes, reported
  usage, eligible slots, used slots and total cost per supported result.
  Include unsuccessful turns. Missing billing data remains unknown.

For a simple comparison let `S` be the encoded state bytes and `qᵢ` the
incremental bytes of each question. Ignoring framing, one eager request
sends `S + Σqᵢ`. With `k` stages using the same state, staged execution sends
`kS + Σqᵢ` summed over the questions it asks. A large shared input favors
reuse. Expensive, rarely needed branches favor staging. Bytes describe the
payload. Billing depends on the provider. Measure the actual tariff and
latency before choosing a default.

Set the minimum useful improvement, allowed false-route rate, latency
budget and cost ceiling in the application's evaluation profile **before**
the paid comparison. Promote only if the held-out results clear those
bounds and the safety gates still pass. Prefer the simpler baseline on a tie.

## Delivery sequence if approved

1. **Implement the reference slice** with a strict decoder, pure
   compiler and resolver with the local equivalence suite. Expose a
   diagnostic preview that works without credentials.
2. **Enforce `single` with the existing engine.** Add the
   transport and permission checks above. Expose redacted diagnostics and
   replay. Avoid a new provider endpoint.
3. **Integrate one application** at a scoped search boundary. Compare
   shadow decisions with the existing path on approved data under a fixed
   budget. Shadow use still sends data and incurs charges. Require explicit
   approval before any live run.
4. **Promote one flow if the gates pass.** Make the change reversible.
   Keep the previous policy and manifest available. Retain
   scoped search alone if adding the router fails to improve results.
   Add further schedules only in response to a measured failure mode.

Proposed tooling should return structured results for `validate`, `preview`,
`explain`, `replay` and `evaluate`. A health check should show the active
policy, compiler, projection, catalog, provider capability revisions and
last failure codes. It must also represent an empty history. These are
proposed operations. The current repository's [commands](../../../ops/README.md)
remain unchanged.
