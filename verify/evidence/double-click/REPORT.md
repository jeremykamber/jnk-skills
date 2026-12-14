# One submit gesture, one run

A double-click on **Generate Personas** started two persona runs. Each run pays
for a full LLM generation and writes its own `run_started`, so the funnel showed
twice the real intention.

**Defect:** `src/ui/hooks/usePersonaFlow.ts` cleared `isPending` when the server
action *returned*, not when the run *settled*. A fast backend re-enabled the
button mid-run, so the second press of a double-click went through.

**Fix:** `verify/evidence/double-click/fix.patch` (2 files, both under
`src/ui/hooks/`). It applies cleanly to `/Users/jeremykamber/Developer/repos/kynd`
as that checkout stands: verified with `patch -p1 --dry-run`, exit 0. That
checkout already carries one uncommitted change to the hook — a `track({
name: 'run_started' })` call added before `setIsPending(false)` — so the patch
was cut against the file with that call in it, not against bare `8be6222`.

## The guard

Two mechanisms, because the browser sends the two failure cases differently.

1. **`runInFlightRef`** is a ref written synchronously in the press handler.
   Two presses inside one task both run before React commits a disabled flag, so
   state alone cannot refuse the second one. The ref is already `true` when the
   second handler runs, and the handler returns.
2. **`isPending`** stays true for the whole run. Both submit buttons already
   read that one flag: the freeform submit at
   `SetupView.tsx:148` (`disabled={!customerProfile.trim() || isPending}`), and
   the guided survey submit at `PersonaSurveyForm.tsx:275`
   (`disabled={!isComplete || isPending}`), fed by `SetupView.tsx:161`. Both
   forms get the guard from the one hook, and no component changed.

   There are exactly two call sites of `handleGeneratePersonas` — the freeform
   `onClick` and the survey `onSubmit` adapter — and neither form has a `<form>`
   element or a keydown submit path, so a press and an Enter key cannot take two
   different routes past the guard.

### Release condition

The guard is armed at the press and released only at a terminal state:

| Path | Terminal event |
|---|---|
| Local stream | stream yields `DONE` (result saved) or `ERROR` |
| Remote/VPS poll | `getPersonaGenerationResultAction` returns `found` with a result, or with an error |
| Action throws | the `catch` |
| Action returns no `runId` | the run never started; released at once |
| User cancels | `handleCancel` |
| User leaves the completion screen | `handleClearProgress` |
| Nothing ever arrives | watchdog after **11 minutes** |
| Unmount | the timer is cleared; a dead page holds no run |

`RUN_GUARD_TIMEOUT_MS = 300 * 2000 + 60_000` (660 s). That is the poll loop's
own budget: 300 attempts two seconds apart, plus one minute of slack, so the
watchdog and the poll timeout fire together and the user sees one story. When
the watchdog fires it shows `Persona generation timed out. Please try again.`,
the same message a poll timeout shows.

### Tradeoff, stated

**What the fix gives up:** a run that hangs with no terminal signal keeps the
form locked for eleven minutes. The user sees "Generating..." that whole time.
Releasing earlier would re-open exactly the hole this closes: any release before
a terminal state lets a second press start a second paid run.

**Why not a shorter ceiling:** the stream and the poll are the only sources of
truth about a run. A shorter timer would release the guard under a live run. The
eleven minutes is not a guess about generation time; it is the longest the hook
already waits for a result.

**Second cost:** `persistPersonaBatchForRun` is untouched, but the toaster can
still observe a run this hook started. It only reads, so no behaviour changed.

**Who pays:** a user whose backend is silent for eleven minutes. Today that user
gets an enabled button after the action returns, so the guard is a visible cost
for a real one.

## Before and after, measured in a browser

Script: `verify/flows/flow23-persona-runs.mjs`, restored from history and
extended — the same-tick case is now graded, not just logged.
Run with `KYND_APP=<app copy> VERIFY_PORT_OFFSET=600`. The offset is a harness
addition in this change: `verify/harness/sandbox.mjs` now moves its reserved
port band, so two runs on one machine cannot collide.

| Check | Before | After |
|---|---|---|
| **A4** two presses 50 ms apart → `run_started` | **2** (FAIL) | **1** (PASS) |
| **A4** same case → `generate-personas` POSTs | **2** (FAIL) | **1** (PASS) |
| **A4** submit disabled at the second press | `false`; 2/25 disabled samples | `true`; **27/27** |
| **A4** measured gap between presses | 56 ms | 55 ms |
| **A4 slow backend (1500 ms)** | 1 / 1 (PASS) | 1 / 1 (PASS), 28/28 disabled |
| **F** same-tick double click → `run_started` | **2** (FAIL) | **1** (PASS) |
| **F** same-tick → POSTs / ids | 2 / `["pt-stub-tick-f1","pt-stub-tick-f2"]` (FAIL) | 1 / `["pt-stub-tick-f1"]` (PASS) |
| **A2** survey emits one `run_started` | 1 (PASS) | 1 (PASS) |
| **A1, A3, A5, B, C, D, G, cross-cutting** | PASS | PASS |
| Whole script | **FAIL (31/35)** | **PASS (35/35)** |

The 4 before-failures are exactly the double-click cases: A4 `run_started`, A4
POSTs, F `run_started`, F POSTs.

The script's section letters map to labels like this: **E** is the two-presses-
50-ms case (graded as `A4 DOUBLE-CLICK`), **E2** is the same case against the
slow backend (`A4 DOUBLE-CLICK against a slow backend`), and **F** is the
same-tick case. All three sections ran and passed.

Before: `before-run.log`, `before-persona-runs/` (full capture: events,
requests, stub calls, screenshots). After: `after-final.log`,
`after-persona-runs/`.

## Adversarial probe (the guard must not be wrong in the other direction)

`verify/flows/guard-probe.mjs` drives the fixed app and hunts a stuck guard, an
early release, and a leak. **PROBE PASS (7/7)**, log in `probe-final.log`, run
against the source the patch carries.

| Probe | Result |
|---|---|
| 1. An unsettled run keeps the submit disabled 5 s after the action returned | `disabled=true`, label `"Generating..."`, 7 polls for the run |
| 1. A forced press during an unsettled run starts no second run | 1 POST, 1 `run_started`, the one run kept polling (7 → 11) |
| 2. The run's terminal state releases the form in place | button back to enabled `"Generate Personas"` |
| 2. A new run accepted after the previous settled | 1 POST, 1 `run_started` |
| 3. Reload mid-run leaves the form usable | submit enabled after reload |
| 4. A failed run releases the guard and shows the error | submit usable again, error text on screen |
| 5. A survey double-click starts exactly one run | 1 POST, 1 `run_started`, `["pt-probe-survey-1"]` |

Probes 3 and 4 are the two ways the guard could over-stay. Probe 5 proves the
survey path gets the same protection as the freeform form.

## Tests

`bunx vitest run src/ui/hooks/__tests__/usePersonaFlow.test.ts` — **4 passed**.
The patch adds three:

- two presses in one task call the action **once**;
- after a fast action returns, `isPending` stays true until the stream settles,
  and a press in that window is refused;
- a run that never settles releases at the watchdog with the timeout message,
  and the next press is accepted.

**The new tests fail on the old hook** (2 of 3 failing, the third is the existing
test) and pass on the new one, so they prove the fix, not the harness.

Full suite: `vitest run` — **98 files, 689 tests, all pass**.
`npx tsc --noEmit` — **exit 0**.

## Files

- `fix.patch` — the deliverable. `src/ui/hooks/usePersonaFlow.ts` and
  `src/ui/hooks/__tests__/usePersonaFlow.test.ts`.
- `before-run.log`, `after-final.log` — the flow logs, verbatim.
- `before-persona-runs/`, `after-persona-runs/` — the captured evidence.
- `probe-final.log`, `probe.json` — the adversarial probe.
- `verify/flows/flow23-persona-runs.mjs` — the acceptance script, restored from
  commit `6b4fa9aee` and extended with the graded same-tick case.
- `verify/flows/guard-probe.mjs` — the adversarial probe.
- `verify/harness/sandbox.mjs` — `VERIFY_PORT_OFFSET` support.

## What the patch does not carry

The copy of the app used for the browser runs is `verify/app-fixed`. The patch
carries only the two hook files: those are the whole change. Flow scripts,
harness and evidence live in the tree, not in `kynd`.
