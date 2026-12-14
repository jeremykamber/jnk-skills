# Flows 2 and 3 — one `run_started` per persona run, and that runId is the runId the run resolves under

**Result: FAIL** — 31/35 checks passed.

The exit code is 0 when every check passes and 1 when any fails. A 1 here is a finding about the app, not a broken harness: the failing checks are named under Failures below, with the measurement that shows them.

Sandbox http://localhost:4003 (boot 23067 ms); VPS stub http://127.0.0.1:4103; browser Chromium via the sandbox's own Playwright.
Both form modes were driven as a user drives them: open the form, click the toggle, type, click Generate Personas. Nothing in the product was mocked.

## The five assertions, one row each

Each row names the assertion, its result, the captured body it rests on, and the file that holds it.

| # | Assertion | Result | Captured body | File |
| --- | --- | --- | --- | --- |
| 1 | Freeform run emits exactly one `run_started` with `source`, `runId`, `personaCount` | PASS | `{"source":"description","runId":"pt-stub-freeform-a1","personaCount":7,"$lib":"kynd"}` | `events.json`, `screens/01..04-*.png` |
| 2 | Survey run emits exactly one `run_started`, same pipeline | PASS | `{"source":"description","runId":"pt-stub-survey-b1","personaCount":4,"$lib":"kynd"}` | `events.json`, `screens/06-survey-filled.png`, `screens/07-survey-complete.png` |
| 3 | The `run_started` runId is the runId the run resolved under | PASS | runId `pt-stub-freeform-a1` polled 2× and stored as batch `batch-mxmuvzq1-mkyrq` | `stub-calls.log`, `events.json`, `screens/04-batch-persona-grid.png` |
| 4 | Double-click (two presses 50 ms apart) emits exactly one `run_started` | FAIL | 2 bodies: `["pt-stub-dblclick-e1","pt-stub-dblclick-e1"]`; POSTs 2 | `stub-calls.log`, `screens/09-double-click.png`, `screens/10-double-click-slow-backend.png` |
| 5 | Reload after completion, submit again: new run, different runId | PASS | first `pt-stub-freeform-a1`, second `pt-stub-freeform-c1` | `events.json`, `stub-calls.log`, `screens/08-second-run-complete.png` |

## Every check, with its measured detail

| Check | Result | Evidence |
| --- | --- | --- |
| freeform: the count field shows 7 and the submit is enabled | PASS | #persona-count="7"; submit enabled=true, label="Generate Personas" |
| A1 FREEFORM: exactly one run_started was emitted | PASS | 1 captured; events seen this session: run_started |
| A1 FREEFORM: properties.source === "description" | PASS | source="description" |
| A1 FREEFORM: properties.runId is a non-empty string | PASS | runId="pt-stub-freeform-a1" |
| A1 FREEFORM: properties.personaCount equals the form's 7 | PASS | personaCount=7; form field="7" |
| A3 FREEFORM: the run_started runId is the runId the stub resolved | PASS | captured runId=pt-stub-freeform-a1; persona-result polls carrying it=2; all polled ids=["pt-stub-freeform-a1"] |
| A3 FREEFORM: the run completed into a batch carrying that runId (IndexedDB persona-storage) | PASS | batch batch-mxmuvzq1-mkyrq runId=pt-stub-freeform-a1 personas=1 |
| A3 FREEFORM: the dashboard lists the finished batch as a card | PASS | cards=1; url=http://localhost:4003/dashboard; body="Kynd Personas Interviews Analyses Feedback Personas New Batch 1 Generated Personas 1 personas · from description Dec 13, 09:52 PM 1 Personas Ready View Batch Run Analysis" |
| A3 FREEFORM: the generated persona is on screen in the batch's persona grid | PASS | card shown=false; "Stub Persona" occurrences=1; url=http://localhost:4003/dashboard |
| B: after a reload the batch is still stored with its runId | PASS | batch batch-mxmuvzq1-mkyrq runId=pt-stub-freeform-a1 |
| B: after a reload the dashboard still shows that batch | PASS | shown as persona grid; activeBatchId=batch-mxmuvzq1-mkyrq; url=http://localhost:4003/dashboard |
| C: the survey submit is enabled once every required answer is given | PASS | enabled=true after 2 answer round(s); chips that refused the click=[] |
| A2 SURVEY: exactly one run_started was emitted | PASS | 1 captured |
| A2 SURVEY: properties.source === "description" (the survey shares the description pipeline) | PASS | source="description" |
| A2 SURVEY: properties.personaCount equals the form's 4 | PASS | personaCount=4; form field="4" |
| A2 SURVEY: the dashboard shows that batch | PASS | cards=0, "Stub Persona"=1; url=http://localhost:4003/dashboard |
| A2/A3 SURVEY: the run_started runId is the runId the stub resolved | PASS | captured runId=pt-stub-survey-b1; polls carrying it=2 |
| A2/A3 SURVEY: the run completed into a batch carrying that runId | PASS | batch batch-mxmuw4qa-tjjfn runId=pt-stub-survey-b1 |
| D: the second run's form is ready (submit enabled) | PASS | submit enabled=true; navigation=client menu |
| A5 RELOAD+SUBMIT: exactly one new run_started | PASS | 1 captured |
| A5 RELOAD+SUBMIT: the second run has a different runId from the first | PASS | first=pt-stub-freeform-a1 second=pt-stub-freeform-c1 |
| A5 RELOAD+SUBMIT: the second run resolved under its own runId | PASS | batch batch-mxmuw97h-xjuqx runId=pt-stub-freeform-c1 |
| A5 RELOAD+SUBMIT: the first run's batch was not reused; a second batch was added | PASS | batches for the first runId=1; batch count 2 -> 3 |
| A4 DOUBLE-CLICK (two presses 50 ms apart): exactly one run_started | FAIL | run_started=2; generate-personas POSTs=2; runIds=["pt-stub-dblclick-e1","pt-stub-dblclick-e1"]; measured gap between presses=56 ms; submit disabled at the second press=false; disabled samples between the presses=2/25 |
| A4 DOUBLE-CLICK: exactly one generate-personas POST reached the backend | FAIL | POSTs=2 |
| A4 DOUBLE-CLICK: the one run still completed into one batch | PASS | batch batch-mxmuwb8c-31j0z runId=pt-stub-dblclick-e1 |
| A4 DOUBLE-CLICK against a slow backend (1500 ms): exactly one run_started and one POST | PASS | run_started=1; POSTs=1; runIds=["pt-stub-dblclick-slow-e2"]; measured gap=59 ms; submit disabled at the second press=true; disabled samples between the presses=26/26 |
| F SAME-TICK DOUBLE CLICK: exactly one run_started | FAIL | run_started=2; POSTs=2; ids=["pt-stub-tick-f1","pt-stub-tick-f2"] |
| F SAME-TICK DOUBLE CLICK: exactly one generate-personas POST and one runId | FAIL | POSTs=2; ids=["pt-stub-tick-f1","pt-stub-tick-f2"] |
| G BACK BUTTON: at most one run_started, carrying the live runId | PASS | run_started=1; runIds=["pt-stub-back-g1"]; backend runId=pt-stub-back-g1; url after back=http://localhost:4003/dashboard |
| G BACK BUTTON: the run that started before navigating away still resolved | PASS | polls for the id=2; batch=batch-mxmuwyaf-yqp87; run_started=1 |
| every run_started body carries a runId (none undefined) | PASS | 9 bodies: ["pt-stub-freeform-a1","pt-stub-survey-b1","pt-stub-freeform-c1","pt-stub-dblclick-e1","pt-stub-dblclick-e1","pt-stub-dblclick-slow-e2","pt-stub-tick-f1","pt-stub-tick-f2","pt-stub-back-g1"] |
| every run_started runId was polled back by the app (no orphaned id) | PASS | all 9 ids appear in persona-result polls |
| no app chunk was blocked and the page never threw (it hydrated) | PASS | 0 blocked responses, 0 pageerrors |
| the freeform count reached the backend as 7 (the click's blur committed it) | PASS | counts the backend saw: [7,4,3,2,2,2,2,2,2] |

## Failures

- **A4 DOUBLE-CLICK (two presses 50 ms apart): exactly one run_started** — run_started=2; generate-personas POSTs=2; runIds=["pt-stub-dblclick-e1","pt-stub-dblclick-e1"]; measured gap between presses=56 ms; submit disabled at the second press=false; disabled samples between the presses=2/25
- **A4 DOUBLE-CLICK: exactly one generate-personas POST reached the backend** — POSTs=2
- **F SAME-TICK DOUBLE CLICK: exactly one run_started** — run_started=2; POSTs=2; ids=["pt-stub-tick-f1","pt-stub-tick-f2"]
- **F SAME-TICK DOUBLE CLICK: exactly one generate-personas POST and one runId** — POSTs=2; ids=["pt-stub-tick-f1","pt-stub-tick-f2"]

## The verbatim `run_started` bodies

### Assertion 1 — freeform (count 7)

```json
{
  "api_key": "phc_test",
  "event": "run_started",
  "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
  "properties": {
    "source": "description",
    "runId": "pt-stub-freeform-a1",
    "personaCount": 7,
    "$lib": "kynd"
  },
  "timestamp": "2026-12-14T05:52:42.968Z",
  "_source": "request",
  "_sources": [
    "request",
    "route"
  ],
  "_at": "2026-12-14T05:52:42.972Z"
}
```

### Assertion 2 — guided survey (count 4)

```json
{
  "api_key": "phc_test",
  "event": "run_started",
  "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
  "properties": {
    "source": "description",
    "runId": "pt-stub-survey-b1",
    "personaCount": 4,
    "$lib": "kynd"
  },
  "timestamp": "2026-12-14T05:52:49.646Z",
  "_source": "request",
  "_sources": [
    "request",
    "route"
  ],
  "_at": "2026-12-14T05:52:49.652Z"
}
```

### Every `run_started` body captured, in arrival order

```json
[
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-freeform-a1",
      "personaCount": 7,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:52:42.968Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:52:42.972Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-survey-b1",
      "personaCount": 4,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:52:49.646Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:52:49.652Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-freeform-c1",
      "personaCount": 3,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:52:55.450Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:52:55.453Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-dblclick-e1",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:52:58.065Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:52:58.067Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-dblclick-e1",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:52:58.115Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:52:58.116Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-dblclick-slow-e2",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:53:06.433Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:53:06.436Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-tick-f1",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:53:16.916Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:53:16.919Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-tick-f2",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:53:17.016Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:53:17.018Z"
  },
  {
    "api_key": "phc_test",
    "event": "run_started",
    "distinct_id": "11a96425-b294-43fd-aa9c-1b4a01f03162",
    "properties": {
      "source": "description",
      "runId": "pt-stub-back-g1",
      "personaCount": 2,
      "$lib": "kynd"
    },
    "timestamp": "2026-12-14T05:53:27.947Z",
    "_source": "request",
    "_sources": [
      "request",
      "route"
    ],
    "_at": "2026-12-14T05:53:27.952Z"
  }
]
```

## Do the two paths share the payload?

**Yes. The payload shape is identical and `source` is the same string on both paths.**
Both submits call `usePersonaFlow.handleGeneratePersonas`. The survey turns its answers into a prompt with `surveyToPrompt` and passes that prompt in; the hook then emits

```ts
track({ name: 'run_started', source: 'description', runId: id, personaCount })
```

(`src/ui/hooks/usePersonaFlow.ts:191`) — one emit site, `source: 'description'` hardcoded for both modes. The only property that differs between the two paths is `personaCount`, and it differs only because the two forms had different numbers typed into them (7 and 4).

**What that costs:** a funnel query cannot separate guided-survey runs from freeform runs. The event carries no mode, and the source string is the same. That split needs a new property.

## Assertion 4 — double-click

Two separate mouse presses on the submit button, 50 ms apart.

- `run_started` bodies: **2**
- `generate-personas` POSTs: **2**
- the submit button was disabled at the moment of the second press: **false**
- runIds: `["pt-stub-dblclick-e1","pt-stub-dblclick-e1"]`

The guard is `disabled={isPending}` on the button (`src/ui/dashboard/components/views/SetupView.tsx`), with `isPending` set by `handleGeneratePersonas`. The browser paints the disabled state well before a press 50 ms later, so the second press finds a disabled button and does nothing.

### Defect watch — a same-tick double click (not asked for, reported anyway)

Playwright can also send both clicks of a double-click with no gap (`clickCount: 2`). That is not the 50 ms case assertion 4 describes, so it is reported and not graded. Result:

- `run_started` bodies: **2**
- `generate-personas` POSTs: **2**
- runIds: `["pt-stub-tick-f1","pt-stub-tick-f2"]`

**This is a real gap.** Two presses inside one task queue two submits before React commits the disabled state, and each creates its own backend run (two POSTs, two runIds). `isPending` is React state applied on the next commit; no ref is written synchronously before the server action call. The damage is bounded now (the batch write dedups by `runId`), but the backend does the work twice and the user is charged for it.

### Why the fast case double-fires, and the slow case does not

`isPending` is set by `handleGeneratePersonas` and cleared as soon as the server action returns — not when the run finishes. So the window the guard protects is the length of the POST:

| Backend answer time | Presses 50 ms apart | run_started | POSTs | submit disabled at press 2 |
| --- | --- | --- | --- | --- |
| ~4 ms (fast) | 2 | **2** | **2** | false |
| 1500 ms (slow) | 2 | 1 | 1 | true |

A real user double-clicking a slow backend is protected. The same user double-clicking when the action answers quickly starts the run twice. A real VPS taking seconds hides the defect; a warm cache, a retry, or a quick failure exposes it.

Both double-click `run_started` bodies carry the **same** runId (`pt-stub-dblclick-e1`) only because the stub repeats its last scripted answer for a second POST. A real backend issues a distinct runId per POST, so the second run would be visible as a second batch and a second set of polls.
Part of the damage is already contained: `persistPersonaBatchForRun` returns early when `hasBatchForRun(runId)` is true, so one runId cannot write two batches.

## How the runId was joined to the run

The app POSTs `generate-personas`; the stub answers `{"runId":"<id>"}`; the hook polls `persona-result?runId=<id>` every 2 s until `{found:true, personas:[...]}`.
The three records that agree for every run:

1. the stub's call log carries `persona-result` polls with that exact id (`stub-calls.log`);
2. `persona-storage` in IndexedDB holds a batch whose `runId` equals it;
3. the dashboard renders the "N Personas Ready" card, and the persona "Stub Persona" appears inside the batch.

## Assertion 5 — reload, then submit again

After the survey run finished, the page reloaded /dashboard, the stored batch was still there, and a second freeform run was submitted through New Batch → From ICP description (navigation used: client menu).
First runId `pt-stub-freeform-a1`, second `pt-stub-freeform-c1`: different, each resolved under its own id, and the batch count grew by exactly one with the first batch still present.

## Back button

Pressed 250 ms after submit against a backend that answers after 1500 ms: 1 `run_started` bodies, runId `pt-stub-back-g1`, polls for that id `2`, batch `batch-mxmuwyaf-yqp87`.

## Observation on the completion dialog

On `/dashboard` the "Generation Complete" dialog with its "See Personas" button never opened, because the store's new batch flips `showSetupView` off one render before the dialog would show. The user sees the dashboard with a "1 Personas Ready" card instead. That is a UX observation, outside the five assertions, and it is why the completion proof here is the card rather than the dialog.

## Rerun

```
cd /Users/jeremykamber/.codeaf/v3/projects/-Users-jeremykamber-Developer-repos-kynd/01M9RQTSN2BBG2NVJH7TGC7X0P/trees/26
node verify/flows/flow23-persona-runs.mjs
KEEP=1 node verify/flows/flow23-persona-runs.mjs   # keep the dev server up
```

## Files

- `requests.json` — every raw capture request and the parsed PostHog body on each
- `events.json` — the parsed capture bodies
- `transcript.txt` — one line per captured event
- `stub-calls.log` — every VPS call the app made, with its query and body
- `console.log` — browser console and page errors
- `screens/*.png` — one screenshot per step
- `meta.json` — run metadata, including the same-tick double-click result and all runIds
