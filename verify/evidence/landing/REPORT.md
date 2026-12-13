# Flow 1 — landing CTAs and the distinct_id seam

Result: **PASS** (43/43 checks)

| Assertion | Result | Quoted body fragment | Screenshot |
| --- | --- | --- | --- |
| 1. hero CTA: one landing_cta_clicked, cta=hero, distinct_id, no runId, URL /dashboard | PASS | `{"event":"landing_cta_clicked","distinct_id":"a300097b-817a-43a7-9462-c5aab1f965b4","properties":{"cta":"hero","$lib":"kynd"}}` | 02-after-hero-click.png |
| 2. footer CTA after reload: one cta=footer, no second hero | PASS | `{"event":"landing_cta_clicked","distinct_id":"a300097b-817a-43a7-9462-c5aab1f965b4","properties":{"cta":"footer","$lib":"kynd"}}` | 03-landing-after-reload-footer.png, 04-after-footer-click.png |
| 3. distinct_id survives reload and a second tab | PASS | hero `a300097b-817a-43a7-9462-c5aab1f965b4` · footer `a300097b-817a-43a7-9462-c5aab1f965b4` · second tab `{"distinct_id":"a300097b-817a-43a7-9462-c5aab1f965b4"}` | 05-second-tab-before-click.png, 06-second-tab-after-click.png |
| 4. storage-blocked browser: no pageerror, body with anon- id | PASS | `{"event":"landing_cta_clicked","distinct_id":"anon-1797205816349-to825ze0du","properties":{"cta":"hero","$lib":"kynd"}}` | 07-storage-blocked-landing.png, 08-storage-blocked-after-click.png |
| 5. track() with no run: no runId, no pageerror | PASS | `{"event":"landing_cta_clicked","properties":{"cta":"hero","$lib":"kynd"}}` | (asserted in JSON, not pixels) |

## Navigation timing (the sendBeacon case)

- hero click: URL http://localhost:3402/dashboard after 2279 ms
- footer click: URL http://localhost:3402/dashboard after 76 ms
- second tab: URL http://localhost:3402/dashboard after 89 ms
- storage-blocked click: URL http://localhost:3402/dashboard after 94 ms

## Evidence per check

| Assertion | Check | Result | Detail |
| --- | --- | --- | --- |
| A1 | no app chunk was blocked, so the landing page can hydrate | PASS | 0 blocked responses |
| A1 | the landing page is hydrated (client chunks + React flight data) | PASS | {"nextFlight":true,"chunkScripts":17,"reactPropsKey":"__reactFiber$oyiq1mzmzkf","heroPresent":true} |
| A1 | the page holds exactly two CTAs with the shared label, in two different sections | PASS | {"named":2,"sections":2,"texts":["Create your first persona","Create your first persona"],"heroInFirstSection":true} |
| A1 | storage starts empty for a fresh browser context | PASS | null |
| A1 | the hero click navigated to /dashboard | PASS | url http://localhost:3402/dashboard after 2279 ms |
| A1 | exactly one landing_cta_clicked was captured for the hero click | PASS | 1 landing event(s), 1 with cta=hero |
| A1 | the captured hero body is verbatim: event/dedicated id/cta and no runId | PASS | {"api_key":"phc_test","event":"landing_cta_clicked","distinct_id":"a300097b-817a-43a7-9462-c5aab1f965b4","properties":{"cta":"hero","$lib":"kynd"}} |
| A1 | properties.cta is exactly "hero" | PASS | hero |
| A1 | distinct_id is a non-empty string | PASS | a300097b-817a-43a7-9462-c5aab1f965b4 |
| A1 | the body has no runId at top level | PASS | api_key,event,distinct_id,properties,timestamp,_source,_sources,_at |
| A1 | properties has no runId key | PASS | ["cta","$lib"] |
| A1 | the body carries the configured project key | PASS | phc_test |
| A1 | the request went to the configured ingest URL | PASS | http://127.0.0.1:3502/i/v0/e/ |
| A1 | the beacon was seen by both capture mechanisms | PASS | request+route |
| A3 | the click wrote the same id to localStorage as the captured body carried | PASS | localStorage a300097b-817a-43a7-9462-c5aab1f965b4 vs body a300097b-817a-43a7-9462-c5aab1f965b4 |
| A2 | the reloaded landing page is hydrated again with both CTAs | PASS | {"nextFlight":true,"chunkScripts":17,"reactPropsKey":"__reactFiber$bad5ahatdxp","heroPresent":true,"named":2} |
| A3 | localStorage still holds the same id after a reload | PASS | a300097b-817a-43a7-9462-c5aab1f965b4 |
| A2 | the footer click navigated to /dashboard | PASS | url http://localhost:3402/dashboard after 76 ms |
| A2 | exactly one cta=footer event was captured | PASS | 1 footer event(s) |
| A2 | no second cta=hero event was captured by the footer click | PASS | 1 hero event(s), was 1 |
| A2 | the footer body is verbatim: event/dedicated id/cta and no runId | PASS | {"api_key":"phc_test","event":"landing_cta_clicked","distinct_id":"a300097b-817a-43a7-9462-c5aab1f965b4","properties":{"cta":"footer","$lib":"kynd"}} |
| A3 | the footer event after a reload carries the same distinct_id as the hero event | PASS | footer a300097b-817a-43a7-9462-c5aab1f965b4 vs hero a300097b-817a-43a7-9462-c5aab1f965b4 |
| A3 | a second reload-and-click navigated again | PASS | url http://localhost:3402/dashboard |
| A3 | the third click's body carries the original id | PASS | third a300097b-817a-43a7-9462-c5aab1f965b4 vs first a300097b-817a-43a7-9462-c5aab1f965b4 |
| A3 | one browser produced exactly one distinct_id across three clicks | PASS | 3 bodies, 1 distinct id(s) |
| A3 | the second tab opened the landing page hydrated | PASS | {"named":2,"sections":2,"texts":["Create your first persona","Create your first persona"],"heroInFirstSection":true} |
| A3 | the second tab reads the id the first tab wrote, without minting one | PASS | a300097b-817a-43a7-9462-c5aab1f965b4 vs a300097b-817a-43a7-9462-c5aab1f965b4 |
| A3 | the second tab's click sent an event | PASS | 1 event(s) |
| A3 | the second tab sent the SAME id, not a freshly minted one | PASS | tab2 a300097b-817a-43a7-9462-c5aab1f965b4 vs tab1 a300097b-817a-43a7-9462-c5aab1f965b4 |
| A3 | two tabs produced one id in total | PASS | a300097b-817a-43a7-9462-c5aab1f965b4 \| a300097b-817a-43a7-9462-c5aab1f965b4 \| a300097b-817a-43a7-9462-c5aab1f965b4 \| a300097b-817a-43a7-9462-c5aab1f965b4 |
| A3 | the second tab's click navigated too | PASS | url http://localhost:3402/dashboard |
| A5 | no landing event body carries runId anywhere | PASS | 4 bodies checked |
| A5 | track() threw no pageerror on a page with no run | PASS | 0 pageerror(s) |
| A4 | the blocked context really has a throwing localStorage | PASS | {"throws":true,"name":"SecurityError","message":"localStorage.setItem is blocked in the storage-blocked test context"} |
| A4 | the landing page still rendered with both CTAs under blocked storage | PASS | {"named":2,"sections":2,"texts":["Create your first persona","Create your first persona"],"heroInFirstSection":true} |
| A4 | the blocked page hydrated (its click handlers are live) | PASS | {"nextFlight":true,"chunkScripts":17,"reactPropsKey":"__reactFiber$kvbc1qibwu9","heroPresent":true} |
| A4 | the click still navigated to /dashboard with storage blocked | PASS | url http://localhost:3402/dashboard after 94 ms |
| A4 | exactly one event was captured with blocked storage | PASS | {"api_key":"phc_test","event":"landing_cta_clicked","distinct_id":"anon-1797205816349-to825ze0du","properties":{"cta":"hero","$lib":"kynd"}} |
| A4 | the captured body's distinct_id has the anon- prefix | PASS | anon-1797205816349-to825ze0du |
| A4 | the captured body still carries cta=hero | PASS | {"cta":"hero","$lib":"kynd"} |
| A4 | blocking localStorage raised no pageerror (the seam did not throw) | PASS | 0 pageerror(s) |
| A4 | a second click with blocked storage also sent an event | PASS | 2 event(s), anon-1797205816349-to825ze0du \| anon-1797205817215-19ndmfgle2z |
| A5 | no pageerror occurred on any page in the whole run | PASS | 0 pageerror(s) across 3 pages |

## Files

- `requests.json` — every captured request, body verbatim, with the capture mechanisms that saw it.
- `events.json` — the parsed bodies (the proof).
- `transcript.txt` — one line per event: event, distinct_id, runId, cta, timestamp, delivery.
- screenshots — one per step, in this folder.

## Rerun

From the task root (the parent of `verify/`):

    node verify/flows/flow1-landing.mjs

It boots or reuses the `landing` sandbox on port 3402 (stub 3502), drives Chromium, and rewrites this folder. Exit 0 means every check passed.

## Adversarial edge cases

`node verify/flows/flow1-landing-edge.mjs` drives keyboard activation, browser Back,
Safari-private storage (reads work, writes throw), a corrupt and an empty stored id,
a refused `sendBeacon`, an unreachable ingest host, and cmd-click into a new tab.
It writes `verify/evidence/landing-edge/` and a table at `EDGES.md` in this folder.
Its result does not change the per-assertion rows above; it is extra evidence that
the seam holds under misuse.

## UNVERIFIED

- Nothing. Every assertion drove the real app in Chromium.
