# Voice and syntax

A linguistic reading of the gap between machine prose and human prose, taken from
one real edit: a presenter-split note to two colleagues, rewritten by its author.

`messages-and-plans.md` covers what to say to a reader. This file covers how the
sentence is built. The principles generalise to docs, reviews, comments,
messages, and copy; the examples happen to come from one note.

Numbers below are evidence, not targets. A sentence is not better for being 13
words long.

## What the two drafts show

| Measure | Machine draft | Human draft |
| --- | --- | --- |
| Contractions | 0 | 7 distinct (here's, I'd, I'll, I'm, you'd, that's, hasn't) |
| Em-dashes | one per label, plus asides | 0 |
| Parenthetical asides | 0 | 3 |
| Sentence length spread | narrow, clustered mid-length | 3 to 27 words, six at 8 or fewer |
| Evaluative adjectives | many (most human, credible, cleanest) | almost none |
| Justifying clauses after the claim | most bullets | almost none |
| Bold spans | whole sentences | the label only |

The pattern is not "shorter is better" and not "more casual is better". It is
that the human draft varies, reduces, and withholds. The machine draft is even,
explicit, and defended.

## Ten habits

### 1. Reduce where speech reduces

**Tell.** Full forms everywhere: "I will", "I do not", "that is". It reads like a
memo written for a file.

**Do.** Use the spoken form by default: here's, I'd, I'll, I'm, you'd, that's,
hasn't, doesn't, it's. Expand only for register: contracts, policy text, formal
correspondence, anything quoted as authoritative.

**Pair.**
- Machine: "I will add one sentence about not having lived on campus."
- Human: "I'll cover slides 1, 31, and 34."

**Also applies to.** Commit messages ("fix" not "fixed the issue that was"),
docs ("you'll need" not "the user will be required to"), code comments.

### 2. Mark the interruption once, with the lightest device

**Tell.** The em-dash does all the work: apposition, aside, range, list label,
punchline. Or the opposite, no interruption at all, and the aside becomes a
separate justification sentence.

**Do.** A short qualifier goes inside parentheses: "a (rough) proposed split",
"(including LLC and BAH)". A longer aside becomes its own sentence. Keep dashes
for numeric ranges only. Vary the punctuation you use to embed things, the same
way you vary vocabulary.

**Pair.**
- Machine: "Slide 12 — RA: Community Building."
- Human: "Slide 12: RA community building."

**Also applies to.** Headings, table cells, footnotes, changelogs.

### 3. Let the spread carry the rhythm

**Tell.** Ten sentences of 14 to 18 words. Each one is grammatical, each one is
the same shape, and the page reads as a form letter. Low variance is the actual
signature, more than length.

**Do.** Plan for range, not an average. Put a three-word clause where the reader
needs to land, and let one sentence run to thirty words when the idea is joined
closely. Read it aloud: if every sentence takes the same breath, rewrite two.

**Pair.**
- Machine: "Compensation includes a private room and Level 4 dining. Financial
  aid may be affected. Students should contact the Financial Aid Office."
- Human: "RA: private room and Level 4 dining. RPB: stipend equivalent to a
  double room with private bath and Level 1 dining."

**Also applies to.** Paragraph length, bullet length, section length. Uniformity
at every level is the tell.

### 4. Prefer the plain verb to the performance verb

**Tell.** Verbs borrowed from management: own, land, field, drive, push, surface,
leverage, rebalance, trade. They say less than they promise.

**Do.** Use the verb you'd say out loud: cover, walk through, explain, introduce,
ask, manage, hand over, direct, submit, confirm. Phrasal verbs are fine. If the
verb could appear in a performance review, it doesn't belong in prose.

**Pair.**
- Machine: "You should own the numbers and the framing."
- Human: "RA: private room and Level 4 dining."

**Also applies to.** Jira tickets, PR descriptions, incident write-ups.

### 5. An adjective classifies or it goes

**Tell.** Adjectives that praise the noun: credible, most human, cleanest,
powerful, robust, seamless, critical.

**Do.** Keep adjectives that narrow the noun: mandatory, cumulative, in-person,
asynchronous, individual. Test: does the adjective tell the reader which one, or
does it tell them what to think? Keep the first kind.

Same test for adverbs. "Actually" meaning "in reality" ("what the job actually
looks like") is information. "Actually" meaning "trust me" is not.

**Pair.**
- Machine: "This is the most human slide in the deck."
- Human: "Please emphasize that training is mandatory."

**Also applies to.** Product copy, release notes, error strings.

### 6. Coordinate instead of subordinating the reason

**Tell.** Claims arrive with a relative clause or a participial tail attached:
"…, which is what candidates get stuck on", "…, so it doesn't read as a poster",
"…, allowing the team to move faster". The tail defends the claim it follows.

**Do.** State the action and stop. If the reason matters, make it its own
sentence with its own subject. If the reader can infer it, delete it. English
prose reads as written by a person when the writer trusts the reader to supply
the connection.

**Pair.**
- Machine: "Attach real moments from last year to each skill so it doesn't read
  as a poster."
- Human: "Walk through the key SL skills using examples from last year."

**Also applies to.** Design docs (the paragraph justifying the choice the reader
already accepts), commit bodies, PR summaries.

### 7. Delete what the reader can recover

**Tell.** Every heading, bullet, and section is complete enough to stand alone.
Nothing is left implied. It reads like documentation of the document.

**Do.** Remove material the reader already has: restated titles, reintroduced
context, glossed terms, summaries of the paragraph above. A heading can be a
noun phrase with no verb. A bullet can end early. Comma lists don't need a
lead-in sentence.

**Pair.**
- Machine: "Application process overview. Attend, submit, record. Framing it as
  'less work than it sounds' lowers dropout better than reading steps aloud."
- Human: "Application process overview."

**Also applies to.** READMEs, ADRs, docstrings, slide decks.

### 8. Carry stance with one marker, in the right place

**Tell.** Two failures, often in the same document. Over-assertion ("This is
clearly the best option"), then stacked hedges bolted on ("this may potentially
help somewhat").

**Do.** Mark uncertainty once, and put it where the uncertainty is real: "a
(rough) proposed split", "speaking time should be fairly even". Use modals for
what they mean (`must`, `should`, `can`, `may`). Politeness markers are allowed
and read as human: "please", "if you'd prefer", "I'm happy to", "a few".

**Pair.**
- Machine: "I take 18 slides. CMs take 16. The count looks uneven because mine
  are the longer story slides."
- Human: "Here's a (rough) proposed slide split for the info session next week."

**Also applies to.** Estimates, timelines, review comments, incident reports.

### 9. Use the pronouns the situation has

**Tell.** Third-person category nouns where a person is present: "the
stakeholders", "CMs", "the user", "the team".

**Do.** Address the actual reader: "you", "you both", a name. Use "we" for
shared work. Use the category only when writing about that category, not to it.

**Pair.**
- Machine: "You should own the numbers and the framing." (pronoun plus modal,
  which turns a peer into a report)
- Human: "If you'd prefer to handle the final reminder on slide 34, I'm happy to
  hand that over."

**Also applies to.** Runbooks, onboarding docs, support macros.

### 10. Repeat the word when the structure repeats

**Tell.** Elegant variation inside a parallel: "I cover the experience, they own
the policy, we handle the process." Three verbs for one relation.

**Do.** Hold the word still and let the parallel do the work: "I'd cover the
student experience, while you cover policies." One term for one thing, every
time, which is the same rule ASD-STE100 gives for technical prose.

**Pair.**
- Machine: "My slides are longer and story-shaped, yours are denser."
- Human: "My slides involve more explanation and examples, while yours are more
  information-heavy."

**Also applies to.** API names, UI labels, glossary terms, error codes.

## Checks before sending

Ask these of the draft, not of a word count:

1. Does it contain a contraction? If not, is the register legal or ceremonial?
2. Is there any sentence a reader could skip? That's the one to delete.
3. Are two sentences the same length and shape, back to back? Break one.
4. Is any adjective telling me what to think? Cut it.
5. Does any clause explain the clause before it? Cut it.
6. Is any dash doing work a colon, comma, or parenthesis could do?
7. Would I say this out loud to this person? If not, rewrite it as what I'd say.

## Don't overcorrect

Uniform application of these rules creates a new tell: the prose of someone
following rules. Leave the rough edges. Keep one long sentence. Let a bullet be
incomplete. Don't sand every phrase into the same shape, and don't add
contractions to a document that has a reason to be formal.

Register governs. Legal text, policy, academic abstracts, and ceremonial
correspondence keep their full forms, their subordination, and their length. The
habits above are defaults for prose a person reads to act on something.
