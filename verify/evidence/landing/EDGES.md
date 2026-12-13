# Flow 1 — adversarial edge cases

Result: **PASS** (28/28 checks; 0 UNVERIFIED)

Driven by `node verify/flows/flow1-landing-edge.mjs` against the same `landing` sandbox (port 3402).
Bodies and requests for this run: `verify/evidence/landing-edge/`. Screenshots: that folder, `01`-`09`.

| Case | Result | Detail |
| --- | --- | --- |
| E0 the edge run's landing page is hydrated with both CTAs | PASS | {"named":2,"hydrated":true} |
| E2 the header Dashboard link sent no landing event | PASS | 0 event(s), header click was not a CTA |
| E2 the See how it works anchor sent no landing event | PASS | 0 event(s) |
| E1 the hero CTA takes focus | PASS | activeElement data-flow1=hero |
| E1 Enter on the focused CTA navigated to /dashboard | PASS | http://localhost:3402/dashboard |
| E1 keyboard activation recorded exactly one landing_cta_clicked cta=hero | PASS | {"cta":"hero","$lib":"kynd"} |
| E1 the keyboard event carries a distinct_id | PASS | 19157e4f-64ec-4a25-bb03-851f64d90ba4 |
| E3 Back returned to the landing page, not an error | PASS | http://localhost:3402/ |
| E3 a click after Back navigated again | PASS | http://localhost:3402/dashboard |
| E3 a click after Back recorded one more event with the same id | PASS | 2 event(s), id 19157e4f-64ec-4a25-bb03-851f64d90ba4 vs 19157e4f-64ec-4a25-bb03-851f64d90ba4 |
| E4 the context models private mode: getItem works, setItem throws | PASS | {"readWorks":{"got":null,"readOk":true},"writeThrows":"QuotaExceededError"} |
| E4 the page still rendered and hydrated with writes blocked | PASS | {"named":2,"hydrated":true} |
| E4 the private-mode click navigated to /dashboard | PASS | http://localhost:3402/dashboard |
| E4 the private-mode click sent a body with an anon- distinct_id | PASS | anon-1797205594269-k5ssbpa7kl |
| E4 the private-mode click raised no pageerror | PASS | 0 pageerror(s) |
| E5 a whitespace stored id is reused verbatim, not repaired | PASS | "   " |
| E5 a corrupt stored id does not stop the click or throw | PASS | http://localhost:3402/dashboard, 0 pageerror(s) |
| E6 an empty stored id is treated as absent and replaced | PASS | before "", body 0cc677b1-6e8c-4761-b97f-9399ebabef99, stored 0cc677b1-6e8c-4761-b97f-9399ebabef99 |
| E7 the shim makes navigator.sendBeacon return false | PASS | {"beacon":false,"isShim":true} |
| E7 with a refused beacon the fetch(keepalive) fallback still delivered the body | PASS | {"cta":"hero","id":"16111b68-1e7f-4e21-a02e-dce01e153da9","sources":["request","route"]} |
| E8 the ingest request was actually refused | PASS | 1 aborted request(s) |
| E8 an unreachable ingest host does not stop the navigation | PASS | http://localhost:3402/dashboard |
| E8 an unreachable ingest host raises no pageerror | PASS | 0 pageerror(s) |
| E8 the request still carried the landing body before it failed | PASS | {"cta":"hero","$lib":"kynd"} |
| E9 the original tab stayed on the landing page | PASS | http://localhost:3402/ |
| E9 cmd-click recorded exactly one landing_cta_clicked on the original tab | PASS | {"cta":"hero","$lib":"kynd"} |
| E9 the cmd-click event carries the same distinct_id the original tab holds | PASS | 17967b3a-6bbf-4ba3-a9eb-759a211702ac |
| E9 the new tab loaded /dashboard | PASS | http://localhost:3402/dashboard |

## Observations worth a product decision (not assertion failures)

- A stored `kynd.analytics.distinct_id` of `"   "` is reused verbatim, so a corrupt entry produces a body whose `distinct_id` is three spaces. The adapter checks truthiness, not shape. It does not throw, and it does not repair. If a PostHog project ever receives this, the person is un-joinable.
- With the ingest host refusing the connection, the navigation still completes and nothing is thrown; the event is simply lost. That is the documented best-effort behaviour, and it means a silently dead collector looks identical to a working one from the browser.

## UNVERIFIED

- Nothing.
