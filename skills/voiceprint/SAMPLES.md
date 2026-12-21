# Samples

The evidence log for `MANIFESTO.md`. Append-only. Never edit an old entry to
make it agree with a new rule; add a new entry that contradicts it.

Newest entries go at the top of the batch list. The manifesto cites ids, so an
id must never be reused or renumbered.

## Entry format

```md
### B-004 · 2026-03-14 · "Opening lines for the cache article"

Batch: `/tmp/vp-batch-4.json` · mode: rate · 8 items · 6 answered
Hypothesis under test: "The writer avoids the em-dash."

- S-031 · 4 · "The map took 40 microseconds; the network took 400."
  note: kept the semicolon
- S-032 · 1 · "Performance work is not about cleverness, it's about patience."
  rewrite: "Performance work rewards patience. Cleverness comes later."
  note: split the sentence, no comma splice
- S-033 · 2 · "There are a number of reasons the cache misses."
  rewrite: "The cache misses for three reasons."

Read: the writer splits a splice into two sentences and prefers a count to
"a number of". The semicolon survived, so R7 stands and the em-dash rule stays
open.
```

Write the sample id, the score, the original text, then the user's rewrite and
note when they gave one. End with one paragraph of "Read": what the answers
imply, and which manifesto rule changed or stayed.

Do not paste a whole batch of sentences the user skipped. Record the count and
the skipped ids, not the text.

## Batches

_Empty. The first `score.py` run appends the first batch here._
