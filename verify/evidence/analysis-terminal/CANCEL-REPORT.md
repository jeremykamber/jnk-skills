# D1: a run can be cancelled

Defect from t-b1h0tx (tree 20, `verify/evidence/analysis-terminal/REPORT.md`, D1).

## The two gaps, and what closed them

**Gap (a): no control existed.** Neither `/dashboard/analyses` nor
`/dashboard/analyses/<id>` had a button, link or `role=button` matching
`/cancel|stop|abort/i`. `handleCancel` was exported by `useAnalysisFlow` and
bound to nothing.

Closed by a control on both surfaces, each labelled "Cancel analysis ...":

- `/dashboard/analyses`: a Cancel button on every card whose status is
  `IN_PROGRESS`, above the existing delete control.
- `/dashboard/analyses/<id>`: a "Cancel analysis" button inside the in-progress
  view.

Both call one function, `src/ui/analysis/cancelAnalysisRun.ts`. A new surface
cannot wire its button to half a cancel, because the two halves are one call.

**Gap (b): the cancel never left `IN_PROGRESS`.** `handleCancel` aborted the
client controller only. It never called `markCancelled`, and the `CANCELLED`
branch of the poll loop sat inside `if (streamData)`, which a remote run never
has (`runRemote` returns `{ requestId }` and no stream).

Closed by three changes:

1. `cancelAnalysisRun` marks the record `CANCELLED` **first**, then POSTs the
   run id to the VPS through the existing `cancelRequestAction`
   (`POST /api/vps/requests`). The server abort is real work stopping, not a
   local UI change. Marking first is what makes the user's click win the race:
   a server action can take seconds to compile on a cold dev server, and an
   answer arriving in that window would otherwise complete the run the user
   just stopped.
2. `handleCancel(analysisId?)` calls that function, then aborts this tab's
   poller, then clears the form state. It works for a run this hook started and
   for any run by id.
3. The poll loop stops when the record leaves `IN_PROGRESS`, and the store
   refuses to overwrite a settled record: `markComplete`, `markError` and
   `markCancelled` return early when `isSettled(id)` is true (`CANCELLED`,
   `COMPLETED`, `ERROR`). So a cancelled run gets **no `run_completed` and no
   `run_failed`**, even when its answer arrives afterwards.

No new funnel event name was added. `markCancelled` writes none, which is what
the brief asks for. Tradeoff: a cancelled run appears in the funnel as
`run_started` with no terminal event, so a funnel query must subtract
cancelled runs (they are visible in the record's status) rather than count them
as failures. If the product later wants cancellation measured, that is a new
`run_cancelled` event and a deliberately separate decision.

## Proof

Command (rerun from the task root, no environment variable needed):

```
node verify/flows/flow456-analysis-terminal.mjs
```

Result: `PASS analysis terminal (50 checks)`, exit 0, from a cold boot with an
empty module cache. Full log: `run-pass-clean-50-checks.log`. Raw record of the
run: `runs.json`.

The harness now defaults to this tree's app copy, so a plain rerun tests the
code this tree carries and never whatever another worker has left in the shared
checkout. `KYND_APP=/path/to/app` still overrides it.

Section 6 of the flow was rewritten to use the control like a user, then watch
what the product does. Three runs: one cancelled from the list, one from the detail page with an
answer deliberately in flight, and one abandoned by a mid-run reload (the
reported journey):

| check | evidence |
| --- | --- |
| a control exists on the list | `['Cancel analysis Analysis — Pasted text']` |
| a control exists on the detail page | `['Cancel analysis']` |
| the list control is clickable | clicked, run `analysis-1797207856741-5c6i5` |
| the detail control is clickable | clicked, run `analysis-1797207874809-gs5ig` |
| it aborts the run server-side | `POST /api/vps/requests` body `{"requestId": "...5c6i5"}`; same for `...gs5ig` |
| the record ends CANCELLED | `status: CANCELLED` on both runs |
| no `run_completed` | 0 bodies for both runIds |
| no `run_failed` | 0 bodies for both runIds |
| an answer that arrives later cannot revive it | run B's stub answer was delayed 3 s past the cancel; record still `CANCELLED`, `run_completed=0`, `run_failed=0` |
| a mid-run reload cannot revive it | after cancelling, the page was reloaded and left 6 s: record `CANCELLED`, `run_completed=0`, `run_failed=0`, chip still "Cancelled" |
| **the reported journey**: reload mid-run, then cancel | third run left `IN_PROGRESS` by a mid-run reload (the symptom, reproduced), a Cancel control was still offered, clicking it POSTed the run id to the VPS, the record became `CANCELLED`, and no terminal event exists |
| the screen says so | "Cancelled" chip on the list, "cancelled" text on the detail page |

Screenshots: `screens/6-cancel-list-control.png`,
`screens/6-cancel-detail-control.png`, `screens/6-cancel-after-control.png`,
`screens/6-cancel-detail-after.png`, `screens/6-cancel-after-reload.png`,
`screens/6-cancel-after-reload-journey.png`, each with its visible text beside it
as `.txt`.

Unit and type proof, run in the tested copy:

- `tsc --noEmit`: no errors.
- `vitest run` (the whole app suite): 686 tests in 98 files passed, including
  the two hook tests that call `handleCancel`, plus six new tests in
  `src/ui/stores/__tests__/analysisCancel.test.ts` that cover the cases a
  browser flow cannot time:
  - a cancel marks the record CANCELLED and emits no terminal event;
  - cancelling twice is a no-op, so the first terminal state and its timestamp
    stand;
  - an answer arriving after the cancel cannot revive the run;
  - a failure arriving after the cancel cannot overwrite it;
  - cancelling a run that already completed leaves it COMPLETED;
  - a run nobody cancelled still emits `run_completed` exactly once (so the
    guard does not silence the normal path).

## How to land this

The worker may write only inside its own tree, so the app was not modified at
`/Users/jeremykamber/Developer/repos/kynd`. The fix lives here as:

- `verify/d1-cancel.patch`: 7 files, applies with `patch -p1` (or
  `git apply`) from the app root. Verified: applying it to a copy of the current
  app produced a tree byte-identical to the copy that passed the flow.
- `verify/base-app/`: that tested copy, source only.

Files touched: `src/ui/analysis/cancelAnalysisRun.ts` (new),
`src/ui/hooks/useAnalysisFlow.ts`, `src/ui/stores/analysisStore.ts`,
`src/app/(app)/dashboard/analyses/page.tsx`,
`src/app/(app)/dashboard/analyses/[id]/page.tsx`,
`src/components/custom/AnalysisProvider.tsx` (the shared type for
`handleCancel` gained the optional run id), and the new test file
`src/ui/stores/__tests__/analysisCancel.test.ts`.

## Two things a reader must know

1. **Tree 25's sandbox holds port 3404.** The harness reserves 3404 for the
   sandbox name `terminal`, so two workers who both use that name collide: the
   second `next dev` dies with `EADDRINUSE` and the flow silently tests the
   first worker's stale app. My first run wasted on exactly that. This flow now
   uses the name `cancel24` (app 3472, stub 3572). Any other tree that reports
   passes or failures for this flow on port 3404 should be re-read.
2. **Section 8's FYI break is not new.** "One run observed by two tabs emits
   exactly one terminal event" reports `run_completed=2`. Tree 20's first-pass
   log records the same number, and it does not involve cancel. It is a separate
   defect about two observers of one run, still open.
