---
name: jnk-design
description: Understand a change, choose its direction, and shape the first slice before building. Use when the request touches more than one file, when the approach is not obvious, or when a decision is expensive to reverse. Writes a thread file, a design doc when it earns one, a standalone interactive design page, and a route to the first gate.
disable-model-invocation: true
---

# Design

> Read, decide, shape the first slice. Then let the code answer.

Five moves. Stop as soon as the next slice would only answer a question you are
about to guess at. That is the first gate, and it arrives in one command.

**Not every change needs this skill.** One file, an obvious approach, no decision
a reader would want recorded: that is `jnk-oneshot`. Say so and switch.

## 1. Understand — 70% of the flow

Restate the request: what changes, what must not, which constraints bind. If the
desired behaviour is undecided, run `jnk-grill` first.

Read `.ai/threads/*.md` when a thread covers this area; the last session already
paid for those decisions. Then read the three or four files that decide the
answer: the entry point, the code under change, its tests, one sibling that
solves a similar problem. State what the code does before what you expect it to
do, and label an interpretation as an interpretation.

Read the `writing` skill before you write the thread file or a design doc.

Write `.ai/threads/<slug>.md` (create `.ai/threads/` when it is missing):

```md
# <slug>
## Model
- behaviour today: ...
- components: ... ; owner of each responsibility: ...
- patterns this repo already uses: ...
- IOU-1: <the gap you could not close>      # retire it here when answered
```

Every unknown is a numbered IOU, retired in place. Explain the flow back in plain
words: where the explanation stalls is a gap you have not found yet. Check the
model with the user — "where did this surprise you?" — then stop guessing about
the rest.

## 2. Decide

Run `depth report <area>` before choosing. Shallow modules, deletion candidates
and drift are evidence about the direction, not a mandate.

List the options you could each defend, with the approach, the cost and the
failure you would lose sleep over. A structural decision you cannot roll back — a
migration, a public interface, a data boundary — earns two or three whole-shape
candidates, judged in a fresh context on `references/arena.md`. Everything else
takes the option list.

Ask the user which they would defend, then wait. The call is theirs; your job is
to make the trade-off legible.

Aim for a reasonable design, not the final one. Refactoring makes a later change
cheap, so test a flexible design with one question: how hard would it be to
refactor the simple shape into it? If that is easy, ship the simple shape. Build
the hook for a change nobody asked for only when the refactor out of the simple
shape is genuinely hard.

Bad: "Option A is cleaner. Proceeding with A."

Good: "A: one table, no join, a rename costs a migration. B: two tables, a join
on every read, renames are free. I would take A unless renaming ships this
quarter. Which would you defend?"

## 3. Shape the first slice

No production code. Write what the first slice must be true about:

- the contract at each seam — inputs, outputs, errors, what null means;
- the failure paths, named, not hoped away;
- the data or call flow in a few lines of ASCII;
- one test per behaviour, written from the requirement, that can go red.

User-facing work gets a mockup before code; one HTML file is enough.

Save it as `docs/designs/<slug>.md` when it will be re-read: substantial, likely
amended, or the record of a decision. Otherwise keep it in the thread file.

The spec is a test, not a document. Write it in the project's own test framework
under `tests/acceptance/`, and see it fail against the current code. A scenario
that cannot run proves nothing; a document that restates the code helps nobody.

## 4. Route

Number the slices. Each one:

- is vertical — it works end to end and leaves the system running;
- has a checkpoint, the command that can say no;
- names what it does not touch;
- puts the least-understood part first.

Write the route into the thread file under `## Route`, then ask: "Which slice
scares you?" Approve, and stop. Reset is free at this seam: the file holds the
state, so a fresh session resumes with `jnk-pickup`.

Designing slices three and four is speculation the first checkpoint will correct.

## 5. Draw the design

After the route is in the thread file, always make a standalone interactive page:

`docs/designs/<slug>.html`

The page is the same design, not a second design. The thread file or the
Markdown file is the source. If the page and the source disagree, fix the source
first.

The page must include:

- the evidence, in numbers;
- each failure mode, with one real example;
- the options, side by side, with example output for each;
- one visual model per option. The reader changes one input and sees the result;
- the first slice, as something the reader can click or toggle;
- the route;
- the decision you need from the user.

A system design page MUST also show the system, not only the interface. Add
these views:

- a layer or dependency diagram with each seam named;
- an end-to-end data flow that names the value passed at each step;
- a responsibility split that shows what code decides and what a model decides;
- a complexity view (calls, latency, state, or modules) against the current system;
- a seam table naming the caller, the input, the owner, and the output.

A flow diagram is not a model. For each option, show the input, the step, the
output, and what the option leaves wrong. Use the same example across options so
the reader can compare. The recommended option gets the full live path. Each
other option gets the smallest model that proves the difference. If an option
leaves a count wrong, show that.

Do not preassign an outcome to make an option look better. Show what the system
assigns and what the persona decides. A role changes what the persona examines
and the order it examines; it does not choose the verdict. Use the same fixed
verdict set for every role and artifact. Do not generate a new set per role or
per artifact.

Make it one file:

- no build step;
- no external fonts, scripts, images, or network requests;
- use the project design system when one exists;
- support light and dark themes;
- work at 1440px and 390px;
- use real buttons and controls, not clickable `div` elements;
- respect `prefers-reduced-motion`.

Write the copy with the `writing` skill. The reader has ADHD:

- answer first;
- one idea per line;
- short common words;
- cut every sentence that only repeats the last one;
- no em dashes;
- keep code, paths, and quoted text exact.

A page that only restates the Markdown is a failure. Make the difference visible
with a chart, tab, toggle, or before/after pair. Do not explain the same idea
three times. One visual model per option is enough. Label illustrative data.

Verify before you report:

1. Open the page in a real browser.
2. Test every tab, toggle, option, theme switch, and option model.
3. Check the console for errors.
4. Check that the page body does not scroll sideways at 390px.
5. Read the page as a stranger. If a section needs a second read, rewrite it.

When a Markdown design file exists, link it and the HTML file to each other. Do
not commit unless the user asks.

When the user wants to move the design around or decide on it together, put it
on an interactive board with `jnk-whiteboard` instead of a read-only page.

## Output

Thread file written / the decision and its trade-off / the first-slice contract
and failure paths / the acceptance test that fails / the numbered route / what
this does not touch / the interactive design page, checked in a browser / one
visual model per fix / the next skill to run.

## Next

`jnk-implement`. Recommend it and stop.
