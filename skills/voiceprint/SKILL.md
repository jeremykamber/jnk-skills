---
name: voiceprint
description: "Learn and apply a person's writing voice from sentences they score in a local page. Use when the user wants an agent to write like them, asks to score or compare sentences, says their drafts do not sound like them, or when writing in their voice and this skill's manifesto exists."
---

# Voiceprint

> The user knows their voice when they see it. Ask them to point at it.

The agent does not guess the voice from a paragraph of instructions. It writes
candidate sentences, the user rates them or picks a winner, and the agent
writes the result into a manifesto that every future session reads.

Two files hold the memory, next to this file:

| File | Holds | Changes |
| --- | --- | --- |
| `MANIFESTO.md` | The rules, shapes, words and rhythm of the voice | Edited in place: add a rule, delete a contradicted one |
| `SAMPLES.md` | The scored sentences and user rewrites that justify each rule | Append-only evidence log |

Read both at the start of any task in this skill. Resolve the directory from
the path this skill was loaded from. The loader may show a symlink; resolve it
with `python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' <path>`.
Never copy either file into the project. One manifesto, every project.

## Run the loop

1. **Read.** `MANIFESTO.md` in full, then the newest batch in `SAMPLES.md`. Say
   which rules you will test or rely on. Do not restate the manifesto to the
   user.

2. **State the hypothesis.** One to three claims the batch can prove wrong. A
   claim that cannot lose is not a hypothesis.

   > "You split long sentences and never use an em-dash. If true, a splices
   > sentence should score 1 or 2, and the split version should win."

3. **Write the batch.** Six to twelve sentences, one variable at a time, each
   tagged with the `note` that names the test. Include bad candidates on
   purpose. A batch of only your favourite lines teaches nothing.

4. **Score it.** Write the batch to a temp file and run the scorer. It opens a
   local page, waits for the user, then prints JSON on stdout.

   ```sh
   python3 <skill>/scripts/score.py --file /tmp/voiceprint-batch.json --out /tmp/voiceprint-answers.json
   ```

   Pipe input instead of a file when the batch already exists in the shell:
   `cat batch.json | python3 <skill>/scripts/score.py`.

5. **Read the answers.** Scores, compare winners, rewrites and notes. A rewrite
   is worth more than a score: it is the target, written by the user.

6. **Update the memory.** Append the batch to `SAMPLES.md` in the entry format
   at the top of that file. Then change `MANIFESTO.md`: add or sharpen a rule,
   delete a rule the new sample contradicts, add a line to the changelog. Cite
   sample ids.

7. **Use the voice.** Draft with the rules in front of you, not from memory of
   the chat. When the draft is ready, offer a check batch of eight sentences
   sampled from it.

## Batch format

Rate mode when the question is "is this me?". Compare mode when the question is
which of two directions is closer. Compare is the sharper tool and the faster
one for the user.

```json
{
  "title": "Opening lines",
  "context": "Intro of the caching article",
  "mode": "rate",
  "items": [
    {"id": "s1", "text": "Measure first, then cache.", "note": "tests the short imperative pair"},
    {"text": "In today's landscape, caching unlocks performance.", "note": "slop control"}
  ]
}
```

```json
{
  "mode": "compare",
  "items": [
    {"id": "p1", "options": ["The map took 40 microseconds; the network took 400.",
                             "The network was the slow part, by ten times."],
     "note": "number as the evidence, or the comparison first"}
  ]
}
```

Ids are optional; the script assigns `s1`, `p1`, `a`, `b`. Keep them stable in
your own batch file so the answers are easy to join back to the candidates.

The page collects a 1-4 rating, or a winner plus "Too close" and "Neither", and
an optional rewrite and note on every item. Scores of 1 or 2 open the rewrite
box automatically. Output:

```json
{
  "skill": "voiceprint", "version": 1, "mode": "rate",
  "title": "Opening lines", "context": "...",
  "submittedAt": "2026-03-14T09:12:00+00:00",
  "answers": [
    {"id": "s1", "kind": "rate", "score": 4, "rewrite": null, "note": null,
     "text": "Measure first, then cache."}
  ]
}
```

`score` and `winner` are `null` when the user skipped an item. Exit code 0
means submitted, 2 means bad input, 3 means no submission.

## Write rules, not adjectives

A rule changes what the next sentence does. Test every line against that.

| Keep | Delete |
| --- | --- |
| "Opens on the subject." | "Direct." |
| "Splits a comma splice into two sentences." | "Punchy rhythm." |
| "Uses `:` before a list, never a dash." | "Good punctuation." |
| "Names the number before the claim." | "Concrete." |

One sample is an observation. A rule needs two independent samples, or one
rewrite by the user. Write a single sample into **Open hypotheses** instead.

Never invent a score, a rewrite or a user preference. If the user did not
answer, the batch is not evidence.

## Co-writing a piece

Plan the article in chat: the claim, the order, the examples. The scorer is for
sentences, not structure.

Then write it sentence by sentence, in batches:

- Where a sentence has a real fork, send two to four options in compare mode.
  One item per batch is fine mid-draft; it costs one page load.
- Where the sentence is settled, send it alone in rate mode and keep it if it
  scores 3 or 4. A 1 or 2 comes back with a rewrite that you adopt.
- Append accepted sentences to the draft file in the project. The skill never
  stores the draft; `SAMPLES.md` stores only the evidence.

At the end, sample eight sentences across the finished piece and score them.
Anything below 3 is a rewrite, not a note in the changelog.

## Limits

- A person must be at the browser. If the session is headless, scheduled or the
  user has stepped away, do not run the scorer. Write from the manifesto and
  say the voice was not re-checked.
- One batch per sitting is normal, eight sentences is a good size, twenty is
  fatigue. A tired user gives false scores.
- The manifesto is shared by every project on this machine. Do not add project
  facts, article notes or chat summaries to it.
- Keep the scorer's page working: `python3 <skill>/scripts/score.py --demo`
  shows the interface with sample sentences and writes no file.
