# Applications and integration boundaries

## Primary case — an agent searching product knowledge

A consultant reads a card and asks by voice whether retrying a request could
create a duplicate. The assistant has a current card, an authorized product
and a large library. A generic search for *retry* can return plausible advice
for a different operation. Sending the entire library to a model would also
expose unrelated material.

The application should bind the product deterministically, use the router to
identify a topic inside that product and let the agent choose what to inspect.
The same tools and scope apply to text and voice.

### Prepare once per approved release

1. Preserve the source revision, product, audience, locale, section anchors,
   qualifications, exclusions and supersession status. Split documents along
   meaningful section boundaries. Keep restrictions with the claims they
   qualify. Omit unreviewed content from the published release.
2. Build a small topic catalog. Each record has a stable topic ID, inclusion
   and exclusion examples, parent, localized description and references to
   the sections that can support an answer. One section may serve several
   topics. Keep routing labels separate from citable text.
3. Build a searchable section index. A lexical index, embeddings or a hybrid
   engine can serve this role. Apply mandatory access filters before
   candidate retrieval. Store source handles and revision metadata with
   each result.
4. Validate that policy targets exist, that each eligible destination has
   readable evidence and that every access filter is enforceable. Publish a
   manifest binding the policy, topic catalog, index and source revisions.
   Switch the active manifest atomically and retain a rollback pointer.

The policy compiler consumes bounded descriptors. The search engine indexes
sections. The source reader returns authoritative material. This allows a
change in retrieval technology without changing the routing policy.

### Bind one turn

| Host step | What happens | Information boundary |
| --- | --- | --- |
| Authenticate | Resolve current card, principal, tenant, audience, locale and active release | Require exactly one authorized product. Otherwise ask the user to select among permitted products or stop. |
| Project | Extract the current question and minimum relevant card or dialogue context | Omit irrelevant conversation, credentials, raw audio, other products and private catalog entries. |
| Route | Evaluate the eligible topic policy, or skip inference for an exact local mapping | A selected target is a hint within the product. It never grants access. |
| Investigate | Agent chooses the next tool, query, reformulation or clarification | All tools retain the same host binding, action limits and deadline. |
| Answer | Agent explains the result from opened evidence, or abstains | Preserve material limitations. Reject stale or cross-scope references. |

A hint may change ordering or restrict the initial topic search. A policy
may allow the agent to broaden a **topic** to its eligible parent after weak
results. It can never remove the product, audience, release or access
restriction. A change of product requires a new host binding and new handles.

### Worked interaction

The following tool names illustrate a card assistant integration. They stay
in the application. Neither the language model nor a policy supplies a tenant
ID, product selector, raw index filter, filesystem path or URL.

```text
User     "I submitted a shipment. It timed out before I got an ID.
          Is it safe to submit again?"
Host     Binds the active product release and verifies tool permissions.
Router   Selected → submission.duplicate-prevention
Agent    readCardKnowledge(face = "back")
Host     Returns the authorized card explanation and its limitations.
Agent    searchProductKnowledge(query = "timeout after submit without ID")
Host     Applies scope and topic, returns a title and an opaque handle.
Agent    readProductSource(handle = "s7")
Host     Rechecks access, release and handle ownership. Returns the section
         with its applicability conditions and source reference.
Agent    Asks for the missing condition, cites the source if sufficient,
         or reports that no supported answer was found.
```

The agent can choose a different sequence. A title, search score, routing
probability or model memory does not establish a product fact. The router
has no permission to submit, retry or modify a shipment.

If a separate model should judge whether a retrieved section is relevant,
supports a claim or contradicts a premise, that decision depends on **new
text**. It is a later call with a new input and budget. A single routing
request says nothing about total model calls per conversation.

### Voice and text

Route a committed utterance or an explicit search action. Avoid issuing a
paid decision for every partial transcript. Give each turn a generation ID.
On interruption, cancel outstanding effects and ignore late results from an
older turn. Do not speak a product claim while its evidence is pending.
Measure time from the end of speech to the first useful audio, together
with routing delay, tool turns and interruptions.

A product selection established by the current card often makes an initial
product classifier redundant. Compare a topic decision inside the search
tool against always running one at the start of every turn. If routing adds
no measurable benefit for a flow, let the agent use its existing scoped tools.

## Other applications

| Application | Questions that can share state | Host decision | What forces another stage |
| --- | --- | --- | --- |
| Support triage | Does a ticket concern billing, a dispute or a service issue? Is there evidence for escalation? | Assign a queue, keep a parent queue or request review | Account facts or policy entitlements fetched later |
| Tool selection | For each permitted capability, does it fit the intent and are its required arguments available? | Offer a shortlist or ask for missing details | New tool results, consent or transaction approval |
| Code investigation | For each permitted declaration, does it implement the behavior, fall in scope or define a referenced symbol? | Suggest files and blocks to inspect | References discovered only after opening a block |
| Document classification | Which parent and child labels apply? Is the document classifiable at all? | Pick a leaf, retain a useful parent or send for review | New document pages or a narrower taxonomy loaded later |

Use a direct rule for an exact mapping and a single `Q.choice` for a small,
exclusive label set. The compiler earns its place when several paths reuse
facts, operators need to edit policy independently, or a team needs to
compare and audit competing routing decisions.
