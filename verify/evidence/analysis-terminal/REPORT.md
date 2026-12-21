# Analysis terminal events: flows 4, 5, 6, 7 and the adversarial runs

Sandbox `http://localhost:3472` (app port 3472, stub 60308, boot 62323 ms, reused=false).
Every run started from a click on Run Analysis on `/dashboard/analyses?new=1` with a pasted-text artifact,
against a scripted VPS stub. Terminal state was read back from the persisted analysis record in IndexedDB.

## Assertion results

| Assertion | Result | Detail |
| --- | --- | --- |
| 4. COMPLETED | PASS | 10 of 10 checks passed |
| 5. ERROR | PASS | 9 of 9 checks passed |
| 6. CANCELLED | PASS | 25 of 25 checks passed |
| 7. ADVERSARIAL | PASS | 4 of 4 checks passed |

## Checks

| Check | Result | Evidence |
| --- | --- | --- |
| boot: the page hydrated and the demo batch loaded | PASS | blocked=none; batch text nodes=1 |
| 4. exactly one run_started | PASS | 1 body(ies) |
| 4. exactly one run_completed | PASS | 1 body(ies) |
| 4. zero run_failed | PASS | 0 body(ies) |
| 4. run_completed.properties.source is analysis | PASS | {"source":"analysis","runId":"analysis-1797209789640-8v76f","personaCount":2,"$lib":"kynd"} |
| 4. run_completed.runId EQUALS run_started.runId | PASS | analysis-1797209789640-8v76f vs analysis-1797209789640-8v76f |
| 4. the record ends COMPLETED | PASS | status COMPLETED |
| 4. the dashboard shows the run as Completed | PASS | status chip 'Completed' visible |
| 4. the visible list text says Completed | PASS | 1 occurrence(s) of Completed on screen |
| 4. the completed run's detail page rendered the responses | PASS | persona card visible |
| 4. the visible detail text names the persona | PASS | Stub Persona on screen |
| 5. exactly one run_started | PASS | 1 body(ies) |
| 5. exactly one run_failed | PASS | 1 body(ies) |
| 5. ZERO run_completed | PASS | 0 body(ies) |
| 5. run_failed.properties.source is analysis | PASS | {"source":"analysis","runId":"analysis-1797209798579-qgr5v","reason":"stub pipeline failed on purpose","$lib":"kynd"} |
| 5. run_failed.runId EQUALS run_started.runId | PASS | analysis-1797209798579-qgr5v vs analysis-1797209798579-qgr5v |
| 5. the record ends ERROR | PASS | status ERROR |
| 5. run_failed carries the stub reason | PASS | stub pipeline failed on purpose |
| 5. the detail page tells the user why it failed | PASS | error text rendered |
| 5. the visible detail text carries the failure reason | PASS | reason visible on screen |
| 6. cancel control: the analysis list offers one | PASS | Cancel analysis Analysis — Pasted text |
| 6. cancel control: the run detail page offers one | PASS | Cancel analysis |
| 6. the control could be clicked on the list page | PASS | clicked |
| 6. the detail page control could be clicked | PASS | clicked |
| 6. cancel POSTs this run's id to the VPS (server-side abort) | PASS | 1 POST(s): [{"requestId":"analysis-1797209803731-2wjo3"}] |
| 6. the detail page cancel POSTs this run's id to the VPS | PASS | 1 POST(s): [{"requestId":"analysis-1797209829205-pk9xd"}] |
| 6. the record ends CANCELLED | PASS | status CANCELLED |
| 6. no run_completed for the cancelled runId | PASS | 0 body(ies) |
| 6. no run_failed for the cancelled runId | PASS | 0 body(ies) |
| 6. a late answer does not revive the cancelled run | PASS | status after the answer arrived is CANCELLED |
| 6. a reload keeps the run CANCELLED, not In Progress forever | PASS | status after reload is CANCELLED |
| 6. a reload emits no terminal event for the cancelled run | PASS | run_completed=0, run_failed=0 |
| 6. the screen still says Cancelled after a reload | PASS | Cancelled chip visible |
| 6. a run abandoned by a reload is still in progress (the reported symptom) | PASS | status after reloading mid-run is IN_PROGRESS |
| 6. after that reload the user is still offered a cancel control | PASS | Cancel analysis Analysis — Pasted text \| Analysis — Pasted textCancelledPasted text3 personasDec 13, 04:57 PM·Dec 13, 04:57 PM \| Analysis — Pasted textCancelledPasted text3 personasDec 13, 04:56 PM·Dec 13, 04:56 PM |
| 6. that control can still stop the abandoned run | PASS | clicked |
| 6. the abandoned run then ends CANCELLED | PASS | status CANCELLED |
| 6. stopping it POSTs to the VPS | PASS | 1 POST(s): [{"requestId":"analysis-1797209841086-mpoel"}] |
| 6. stopping an abandoned run emits no terminal event | PASS | run_completed=0, run_failed=0 |
| 6. it stays CANCELLED afterwards | PASS | status CANCELLED |
| 6. the list shows the run as Cancelled | PASS | Cancelled chip visible |
| 6. the detail-page cancel also ends CANCELLED | PASS | status CANCELLED |
| 6. an answer in flight at cancel time writes no terminal event | PASS | run_completed=0, run_failed=0 |
| 6. the record stays CANCELLED after that answer lands | PASS | status CANCELLED |
| 6. the detail page shows the run as cancelled | PASS | cancelled text visible |
| 7. the stub was polled at least twice | PASS | 2 GET(s) of analyze-result |
| 7. exactly ONE terminal event lands | PASS | run_completed=0, run_failed=1 |
| 7. the one terminal event is run_failed (the first answer wins) | PASS | run_failed=1, run_completed=0 |
| 7. the record stays ERROR, not overwritten by the later result | PASS | status ERROR |
| FYI BREAK. one run observed by two tabs emits exactly one terminal event | FAIL | dashboard poller + detail-page reconnection poller: run_completed=2, run_failed=0, record=COMPLETED |

## Every funnel event, in arrival order

```
event=run_started  runId=analysis-1797209789640-8v76f  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_completed  runId=analysis-1797209789640-8v76f  source=analysis  personaCount=2  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209798579-qgr5v  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_failed  runId=analysis-1797209798579-qgr5v  source=analysis  reason="stub pipeline failed on purpose"  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209803731-2wjo3  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209829205-pk9xd  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209841086-mpoel  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209859468-g6ekq  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_failed  runId=analysis-1797209859468-g6ekq  source=analysis  reason="first answer: the run errored"  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_started  runId=analysis-1797209872554-vpeoc  source=analysis  personaCount=3  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_completed  runId=analysis-1797209872554-vpeoc  source=analysis  personaCount=1  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
event=run_completed  runId=analysis-1797209872554-vpeoc  source=analysis  personaCount=1  distinct_id=a816915c-b549-4d2c-9070-ccf6dc4aa22e
```

Run ids: completed=analysis-1797209789640-8v76f, error=analysis-1797209798579-qgr5v, abandoned=analysis-1797209803731-2wjo3, abandonedDetail=analysis-1797209829205-pk9xd, adversarial=analysis-1797209859468-g6ekq, twoObservers=analysis-1797209872554-vpeoc.

Screenshots: screens/4-completed-list.png, screens/4-completed-detail.png, screens/5-error-detail.png, screens/6-cancel-list-control.png, screens/6-cancel-detail-control.png, screens/6-cancel-after-control.png, screens/6-cancel-after-reload.png, screens/6-cancel-detail-after.png, screens/6-cancel-after-reload-journey.png, screens/7-adversarial.png, screens/8-two-observers.png

