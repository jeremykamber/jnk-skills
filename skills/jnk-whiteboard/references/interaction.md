# Interaction: what the human does on the page

The page is one self-contained HTML file: no network, no build step, no
external fonts or scripts. It renders from `file://` and works on desktop,
while the same keys work on mobile with touch. Every change lands in
`localStorage` under the board id and a hash of the source JSON, so a reload
keeps local edits; a rebuilt board with new content starts from the new source
instead of stale local state.

## Canvas

- **Pan**: drag on empty space with the Hand tool (`H`), hold `Space` and drag,
  drag with the middle mouse button, or scroll with two fingers / the wheel.
- **Zoom**: `⌘`/`Ctrl` + scroll or pinch zooms at the pointer; `+` and `−` zoom
  around the centre; `0` resets to 100%; `1` fits the whole board; `⇧2` zooms
  to the selection; the **Fit** button in the corner does the same.
- **Semantic zoom**: below 55% the canvas folds detail into titles. Card
  bodies, sources, footers and metadata hide, cards and notes shrink to their
  titles, edges reconnect to the visible boxes, and note text clamps to three
  lines. Suggestion chips hide at this level and their targets keep the gold
  ring. Zoom in and the detail returns. The zoom percentage tooltip names the
  mode.
- **Select**: click an item. `Shift`-click adds or removes it. Drag on empty
  space with the Select tool (`V`) to marquee-select everything the box
  touches. `⌘A` selects every item.
- **Move**: drag the selection. Movement snaps to an 8px grid; hold `Alt` to
  move freely. Arrow keys nudge by 1px, with `Shift` by 8px. Locked items do
  not move.
- **Lock**: `L`, the selection bar's **Lock** button, or the right-click
  menu's **Lock in place** pins an item so layout changes, drags, edits,
  deletes, nudges and agent suggestions leave it alone. Locking records its
  current position as a pin. The item shows a dashed border and a lock badge.
  `L` again unlocks it.
- **Resize**: a selected note, card, stage, node, text or column has a corner
  handle. Drag it to change the width; the height follows the content.
- **Edit**: the **Edit** button on the selection bar, `Enter`, or the right-click
  menu's **Open editor** opens the editor panel for one selected item. The
  panel holds every field, including the owner.
- **Edit in place**: double-click a note's text, a card title, a stage title or
  any other editable label. `Enter` commits; `Shift+Enter` adds a line in a
  note; `Esc` cancels and puts the old text back. Double-click a card body or a
  footer line (owner, meta) to open the editor panel.
- **Duplicate, copy, paste**: `⌘D` duplicates the selection with a small
  offset; `⌘C` / `⌘V` copy and paste items and the edges between them.
- **Delete**: `Backspace` or `Delete` removes the selection. Deleting a frame
  or column keeps its children on the board. Locked items are kept with a
  notice.
- **Undo / redo**: the **Undo** and **Redo** buttons, `⌘Z` and `⇧⌘Z` (or
  `Ctrl+Y`). Every drag, edit, check, suggestion and delete is one undo step;
  the history holds 100 steps. **History** (`⇧H`) lists those versions with
  what each step changed, a **Diff** button and a **Restore** button per
  version. **Diff** shows that version against the board as coloured outlines.
- **Diff overlay**: the **Diff** button in the top bar shows the board against
  the agent's version with green added, amber changed and removed, and dashed
  amber moved outlines. A removed item appears as a red dashed ghost box at its
  old place. The bar at the top reads the count and **Hide diff** closes it.
  When the page loads with a newer source from the agent, the overlay opens
  already on: it compares what you handed back with what the agent returned.
- **Walkthrough**: `W` or **Walkthrough** steps through the board one item at
  a time in reading order (stage, then its items, then the rest). The current
  item and its edges stay bright and everything else dims. `←` and `→` step,
  or use the buttons in the bar. `Esc` exits. Opening walkthrough closes the
  diff overlay and the other way round.
- **Group**: `⌘G` (or **Group my notes** or the selection bar) wraps the
  selection in a frame and starts editing its title. `⇧⌘G` ungroups.
- **Context menu**: right-click an item for Open editor, Edit text in place,
  Duplicate, Done, Stamp for delivery, Lock in place, Ungroup and Delete;
  right-click empty space for Add note here, Add card here, Paste, Select all
  and Fit. Right-click a connection to edit its label, reverse it, or delete
  it.

## Tools

| Tool | Key | Use |
| --- | --- | --- |
| Select | `V` | Move, select, marquee, double-click to edit |
| Pan | `H` | Drag the canvas |
| Sticky note | `N` | Click the canvas to place a note and type; an empty note vanishes when you leave it |
| Card | `C` | Place a card with a title, body and sources |
| Text | `T` | Place a plain text line |
| Stage | `S` | Add a route stage (shown on route boards only) |
| Connect | `A` | Drag from one item to another to draw an arrow; `Esc` cancels |
| Frame | `F` | Drag a box to wrap the items inside it |

The tool returns to Select after one placement, so a board is never stuck in a
creation mode. `Esc` returns to Select from anywhere, closes a panel, clears
the selection, or stops an edit.

## Editing a single item

The editor panel opens from the selection bar's **Edit**, `Enter`, the
right-click menu, or a double-click on a card body or footer. It edits one
item at a time. Fields depend on the kind:

- **Note**: text, optional title, owner, meta, colour swatches, checklist state
  (off, open action, done action), parent container.
- **Card**: title, body (light markdown), owner, meta, stamp, icon, sources
  (label and URL rows with add and remove), colour, parent.
- **Stage**: title, owner, meta, status, icon, badge colour.
- **Node**: title, subtitle, owner, meta, icon, fill.
- **Text**: text, size.
- **Column**: title, subtitle, tone.
- **Frame**: title.
- **Connection**: label, kind, reverse, delete.

Typing in a panel field updates the board immediately and becomes one undo
step when the field loses focus.

## Accepting suggestions

Open suggestions sit on the canvas and on every affected item. The target gets
a gold ring and a dashed gold outline, and a chip is anchored above it (below
it when there is no room). The chip keeps a fixed 11.5px screen size at every
zoom above 55%, so it stays crisp and clickable without zooming in. Below 55%
the chips hide and the target rings stay. Click the chip title to open the full
suggestion in the panel, the green tick to **Accept**, the cross to **Dismiss**.

- A suggestion anchored to a **connection** (`edge`) gets its chip at the
  connection's midpoint, and the connection turns gold.
- A suggestion with no target (such as one that adds a note) sits in the
  dashed **Staging** zone in the bottom-left margin, labelled by kind
  (`+ new`, `question`, …), with the same tick and cross.
- A suggestion that targets a locked node shows a greyed lock icon in place of
  the tick (`Locked — unlock to apply`), and the panel shows the same disabled
  button instead of **Accept**. Unlock the target and the tick returns.

The **Suggestions** pill shows the same count; click it or press `P` for the
full list. Each entry shows its kind, title, detail and chips for the nodes and
connection it affects; click a chip to select that node.

- **Accept** applies the suggestion at once; **Dismiss** closes it.
- An accepted suggestion can be **taken back**; a dismissed one can be undone.
  Both stay listed until the next build.
- If you edit a suggestion target by hand after accepting, taking the proposal
  back still restores the value it recorded.

## Composer and messages

The box at the bottom sends a message to the agent. Type, optionally pick a
layout chip, press `Enter`. The chips are labelled **Next reply layout**:
they constrain the agent's reply to this message only, and do not re-lay out
the board by themselves. Type a message and pick **Columns** to ask the agent
to return the board as columns; picking a chip alone sends nothing. The
selection is attached automatically when you press `/` or choose **Ask**
first; the chips above the input show what is attached, with a clear link. A
sent message is queued on the page until the next handback. The latest agent
message shows as a strip above the composer, centred, and opens the **Brief**
when clicked.

The placeholder follows the selection: with nothing selected it says to ask
the agent to map, critique or add ideas; with one item it names that item; with
several it counts them.

## Quick actions and promotion

A row of chips above the message box follows what you have selected. Dark chips
are local actions that happen now; outlined chips fill the message box with a
ready prompt and attach the selection as context.

| Selection | Local actions | Prompt chips |
| --- | --- | --- |
| Nothing | none | Critique this board · Find gaps · Add edge cases |
| One note | Promote to card · Lock or Unlock | Break into subtasks · Link a file |
| One card, stage or node | Lock or Unlock | Challenge this · Break into subtasks · Link a file |
| Two or more items | Group these · Promote to card (any unlocked notes) · Lock or Unlock | What is the tension here? · Find gaps |
| A connection | none | Edge cases here? · Name this flow · Add a failure branch |

**Promote to card** turns a sticky note into a structured card: the text moves
to the body, a title is taken from the first few words (or the note's title),
the card gets a `DRAFT` stamp and a document icon, and the width grows to 312.
It is also in the note's editor panel and the right-click menu. Undo reverses
it.

## Walkthrough

`W`, the **Walkthrough** button, or the bar's `←`/`→` buttons step through the
board. The order is authored: on a route, each stage and its attached items in
turn, then anything loose; on columns, each column's items; elsewhere, spatial
reading order left to right and top to bottom. The current item keeps its
outline in the selection colour, connected edges turn blue, everything else
dims. `Esc` or the bar's `×` exits. Entering walkthrough closes the diff
overlay.

## Brief

The **Brief** button opens a live summary built from the board: stages done,
actions done, delivered results with their sources, accepted decisions,
questions the human asked, answers from the agent, notes from `brief.notes`,
and the next step. **Copy brief** copies a Markdown version to the clipboard.

## Handing back

The **Hand back…** button, `⌘↵` (`Ctrl+Enter`), or `⌘↵` in the composer opens
the hand back panel. It shows, before anything is sent:

- the **destination** and mode (`File mode` or `Live link`);
- **Unresolved suggestions** when any are open: each one with **Accept** and
  **Dismiss** buttons, so the call is made here or left open for the agent;
  locked targets show `Locked — unlock to apply` instead of **Accept**;
- **Changes since the agent's version**, the same list `board.mjs apply` will
  print, with a preview of the change list JSON;
- the **cover note**: any text in the message box is attached to the handback
  as `note` and clears after sending. **Leave it out** removes it from the
  payload without sending;
- what is sent: the full board state plus that change list and cover note.

**Save handback file** (or **Send handback** when linked) saves it and closes
the panel; **Copy JSON** copies the same payload; **Show changes on canvas**
closes the panel and opens the diff overlay for your changes against the
agent's version. The browser's own save shortcut stays free for saving the
page.

The button label follows the board: with unsent changes it reads
`Hand back (N)…`, where `N` is the change count. It is dark when there are
changes and no open suggestions, amber-outlined while suggestions are still
open, and quiet outlined when nothing has changed. The state pill beside the
title reads `saved` (local only), `unsent` (local edits not handed back),
`handed back` (after a handback) or `linked` when served.

The payload:

```json
{
  "board": "coffee-cart-launch",
  "rev": 1,
  "exportedAt": "2026-12-19T09:00:00.000Z",
  "state": { /* the full working board: nodes, edges, proposals, messages, title, shape, brief */ },
  "changes": { /* board-core diffState(sourceBoard, state) */ }
}
```

- **File mode** (page opened from disk): the page downloads
  `<board-id>.handback.json` to the browser's download folder (macOS:
  `~/Downloads/`) and copies the JSON to the clipboard. The agent reads that
  file: `node board.mjs apply docs/boards/<slug>.board.json ~/Downloads/<id>.handback.json`.
- **Live mode** (`board.mjs serve docs/boards/<slug>.board.json`): the page
  POSTs the same payload to `/handback`; the server writes
  `docs/boards/<board-id>.handback.json` next to the board JSON. Reloading the
  URL rebuilds the page from the current board JSON, so the loop needs no
  rebuilding command and no download.

The handback is a snapshot, not a stream: the `changes` block is for the
agent's summary, `note` is the optional cover note, and `state` is what
`apply` writes back. The original board JSON stays on disk, so a bad handback
is one `git checkout` away. Repeated file-mode handbacks get a suffix from the
browser (`<id>.handback (2).json`); the newest file is the current one.

## Board menu

The three-dot menu beside the title holds **Version history**, **Show diff on
canvas**, **Walkthrough**, the theme toggle, the shortcut sheet, **Export board
JSON** and **Reset to the agent's version**. The mobile layout hides the
Undo/Redo and view buttons from the top bar, so this menu is the way to reach
history, diff and walkthrough on a small screen.

## What the page keeps

| Thing | Where | Survives |
| --- | --- | --- |
| Local edits | `localStorage` keyed by board id and source hash | Reload, until the board JSON changes |
| Theme choice | `localStorage` (`jnk-whiteboard-theme`) | Reload |
| Agent messages | board JSON `messages`, read-only on the page | Reload |
| Suggestion status | board JSON `proposals[].status` | Reload, reopen, and take back |
| Locked items | board JSON `nodes[].locked` with pinned `x`/`y` | Reload, rebuild, and apply |
| Undo history | page memory (`history` / `future`) | Until reload |
| Last handback state | `localStorage` (`jnk-whiteboard:handoff:<id>`) | Reload, to diff the agent's next source against it |
| Last source seen | `localStorage` (`jnk-whiteboard:prev-source:<id>`) | Reload, for the agent-edit diff fallback |

**Reset to the agent's version** in the menu clears local edits and reloads the
source board. **Export board JSON** in the menu downloads the current working
state as a board file.

## Accessibility and small screens

- Real `button` controls, visible `:focus-visible` rings, `aria-label` on icon
  buttons, `aria-pressed` on checkboxes, `aria-checked` on shape chips.
- The page respects `prefers-reduced-motion` and `prefers-color-scheme` on
  first load; the sun button or `⇧D` toggles the theme.
- At 390px the top bar wraps, the composer spans the width, the zoom bar moves
  above it, and nothing scrolls sideways. Undo and Redo labels collapse to
  icons; History stays a button.
- Colour is never the only signal: stages show ticks and status text, stamps
  show words, tones show their label in the panel.

## What to tell the human

Five lines or fewer, before the first round:

1. What the board shows and the one question you want answered.
2. Drag to move, double-click to edit, `N` for a note, `A` to connect. The
   chips above the message box act on the selection; **Walkthrough** (`W`)
   reads the board to you.
3. `Space`+drag or scroll to pan, `⌘`+scroll to zoom, `1` or **Fit** to fit.
   Below 55% zoom the board folds details into titles.
4. Accept or dismiss suggestions on the canvas chips (or in **Suggestions**).
   Lock anything the agent must leave alone with `L`.
5. `⌘↵` opens **Hand back…**: check the destination, resolve or leave the open
   suggestions, add a cover note in the message box if useful, confirm, then
   say "handed back" in chat. Use **Diff** to see an agent's edit on the map.

After each rebuild mention only what changed: which messages you answered, what
you delivered, and the next open question.
