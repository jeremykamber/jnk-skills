---
name: jnk-whiteboard
description: "Interactive whiteboard for a plan, design or decision: build a self-contained board page the human pans, edits and answers on, then read their handback. Use when the user wants to see, lay out or work through a plan, system design, process, pros and cons, comparison, UML or flow diagram, route or board, or when another skill needs a human to interact with its output."
---

# Whiteboard

An interactive board the human edits and hands back. You lay the source out as
a board page. The human moves, edits, checks, accepts suggestions, asks in the
composer. They press `⌘↵`, and you read the change list. Then you answer on the
board, rebuild, and hand it back again.

The board JSON is the truth between rounds. The page is the interface.

## Files

| Path | Holds |
| --- | --- |
| `docs/boards/<slug>.board.json` | the board: nodes, edges, suggestions, messages |
| `docs/boards/<slug>.html` | the built page; never edit it by hand |
| `<slug>.handback.json` | what the human handed back; `apply` folds it in |

Resolve `<skill>` as the folder this skill was loaded from. Run
`node <skill>/scripts/board.mjs --help` for the command list.

## 1. Pick the shape

| Shape | Use for | Layout |
| --- | --- | --- |
| `route` | an ordered plan with stages | stages run left to right on a gold line; their notes stack above or below |
| `columns` | options, pros and cons, comparisons, kanban | columns side by side; their notes stack inside |
| `map` | system design, UML, flows, concept maps | frames hold clusters; nodes sit inside; edges connect them |
| `free` | anything else, or mixed spatial notes | pinned `x`/`y` stay; the rest fall into a grid |

Pick the shape from the source's structure. A five-week launch is a route. A
decision with three options is columns. A service with callers is a map.
`references/layout.md` has the recipe for each source type, the node counts
that stay readable at fit zoom, and how to map a `jnk-design` thread onto a
board.

Done when you can name the shape and the 3 to 7 things the reader must see.

## 2. Author the board JSON

Write `docs/boards/<slug>.board.json` per `references/board-spec.md`. The rules
that decide whether the board reads:

- One idea per node. A note is one sentence. A card title makes a claim and the
  body carries the evidence.
- Attach work: `parent` puts a note beside a stage (route), inside a column
  (columns), or inside a frame (map). `side: "above"` lifts a note above its
  stage; the default stacks below.
- Status carries progress: stage `status` is `todo`, `active` or `done`; an
  action note sets `check` to `false` or `true`; a card takes `stamp` and, for
  `DELIVERED`, at least one `sources` entry.
- Suggestions go in `proposals`, one decision each, with `title`, `detail`,
  `targets` and the `payload` for the kind. Use them for groups, owners,
  action items, questions, renames, links, new nodes and status changes. They
  render as fixed-size chips on the canvas next to their target, or in the
  bottom-left staging zone when they have no target; set `"edge": "<edge id>"`
  to anchor a chip to a connection. Keep each title short. Leave the board as
  the source wrote it; the human accepts what they want.
- Respect `locked` nodes. A locked node keeps its position and fields; never
  move or edit one. Suggestions that target a locked node are skipped, and the
  page shows a disabled lock button instead of Accept.
- Leave nothing out silently. When the source has material that does not fit
  the board, add a line about the gap to `brief.notes`.

Completion: `node <skill>/scripts/board.mjs check docs/boards/<slug>.board.json`
exits 0 with no errors. Read every warning; fix it or name why it stays.

## 3. Build and open

Run `node <skill>/scripts/board.mjs build docs/boards/<slug>.board.json`. It
writes `docs/boards/<slug>.html`, one self-contained file with no network
requests. Open it in the browser.

When the human works while you are still in the loop, prefer
`node <skill>/scripts/board.mjs serve docs/boards/<slug>.board.json`. The page
then POSTs each handback to `docs/boards/<slug>.handback.json` and rebuilds on
every reload, so no file search or manual build is needed between rounds.

Completion: the page opens with every node present, no console error, and the
title readable at fit zoom.

## 4. Hand over

Give the human five lines or fewer: what the board shows, the one or two
decisions you need, how to hand back (`⌘↵` or **Hand back…** opens the panel,
which names the destination and the changes before anything is sent), where
the handback lands (`~/Downloads/<slug>.handback.json` in file mode;
`docs/boards/<slug>.handback.json` when served), and the keys they need now
(`N` note, `A` connect, `L` lock, `?` every shortcut).

Then stop and wait. Do not edit the board JSON while the human works on it.

## 5. Read the handback

When the human says it is handed back, run:

```sh
node <skill>/scripts/board.mjs apply docs/boards/<slug>.board.json <handback.json>
```

Exit 0 prints the change list: accepted and dismissed suggestions, each message
with the nodes it was about, and added, edited, moved, checked and deleted
nodes. The board JSON is now the new truth and `rev` is incremented.

Read every line. Accepted suggestions are already applied to the nodes;
dismissed ones are closed; a reopened one needs new wording. A `shape` on a
message asks for the whole board to be laid out in that shape. A moved node is
pinned where the human put it: keep it there unless a re-layout was requested.
A `locked` node keeps its position and every field through your edit. When
`apply` prints a cover note from the human, treat it as the summary of this
round and answer it first.

Completion: every message has an answer or a plan, every accepted suggestion's
effect is visible in the board content, and every moved node is kept or
re-laid out with a note saying why.

## 6. Answer on the board

Edit the board JSON, build, and hand back again.

- A question about nodes gets a `card` next to them, with `stamp: "DECIDED"` or
  `"DELIVERED"`, the answer in the body, and the evidence in `sources`. Set its
  `parent` so it stacks beside the item asked about.
- "Do this action item" or "run the route": do the work, then set the result
  card to `stamp: "DELIVERED"`, put the result in its body and list what you
  used in `sources`. Running a route means every stage: deliver each stage's
  result, then mark the stage `done`.
- New proposals are allowed after every handback. Keep each one accept-ready in
  one click; anchor questions about a flow step with `edge` and use the
  `question` kind for open architectural holes.
- When the human reloads after your rebuild, the page compares your new source
  with what they handed back and opens a diff overlay on its own: green added,
  amber changed, dashed moved, red ghosts for removed. Keep each round's edit
  small and legible so that overlay reads as one clear move.
- Add an `agent` message only for a line the board itself must show. Most
  answers belong on the board.

Completion: the board JSON validates, the rebuilt page shows every answer and
delivery, and no message is left without a response.

## 7. End with the brief

When no message is open and no suggestion is waiting, say so in one line and
point at the **Brief** button. The brief is computed from the board: stage and
action progress, delivered results with sources, accepted decisions, questions
and the next step. Add `brief.notes` only for a fact the board cannot show.

## Output

The board JSON and built page paths / what the human changed / what you
answered or delivered, with sources / the next open question or the brief.
Name the next skill when the board belongs to a workflow (`jnk-design` leads to
`jnk-implement`).

## Pointers

- Board JSON fields, node kinds, proposal payloads, messages: `references/board-spec.md`
- Shape choice, recipes for plans, comparisons, system maps, UML, flows, `jnk-design`: `references/layout.md`
- Page controls, full keybindings, handback payload, live serve mode: `references/interaction.md`
- Working example: `assets/demo.board.json` (route); fixtures for columns and map in `scripts/fixtures/`
- Engine and CLI tests: `node <skill>/scripts/test-engine.mjs`
