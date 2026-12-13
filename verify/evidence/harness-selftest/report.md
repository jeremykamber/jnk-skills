# harness-selftest

Result: **PASS** (25/25 checks)

| Check | Result | Evidence |
| --- | --- | --- |
| sandbox .env carries NEXT_PUBLIC_POSTHOG_KEY=phc_test | PASS | sandbox.env |
| sandbox .env sets NEXT_PUBLIC_POSTHOG_HOST to the stub | PASS | port 3501 |
| sandbox booted on its reserved port 3401 with HTTP 200 | PASS | boot 21073 ms |
| node_modules in the sandbox is a real directory, not a symlink | PASS | lstat node_modules: directory, not symlink |
| sandbox .env holds exactly the required keys | PASS | NEXT_PUBLIC_POSTHOG_KEY=phc_test \| NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:3501 \| IS_VPS=false \| VPS_BACKEND_URL=http://127.0.0.1:3501 \| VPS_AUTH_TOKEN=verify |
| no leaked .env from the app was copied in | PASS | no LLM keys present |
| no app chunk was blocked (the page can hydrate) | PASS | 0 blocked responses |
| the page hydrated (client bundle loaded and React flight data present) | PASS | {"heroPresent":true,"delegated":true,"reactRoot":true,"nextFlight":true,"hasHydrationMarker":true} |
| landing page rendered with the hero CTA | PASS | text=Create your first persona |
| navigator.sendBeacon was accepted by the browser | PASS | {"beaconQueued":true,"fetchStatus":200} |
| capture saw the beacon | PASS | mechanisms: request+route |
| capture saw the fetch(keepalive) fallback | PASS | mechanisms: request+route |
| the beacon is captured with a parsed body | PASS | sources request+route |
| the hero CTA sits in a hydrated React tree (its onClick is live) | PASS | {"found":true,"rootProps":"__reactFiber$2ymomwj383g"} |
| the selected link is the hero CTA | PASS | text "Create your first persona" |
| the hero section holds exactly one product CTA | PASS | 1 link(s) in the section |
| the click navigated to the product | PASS | http://localhost:3401/dashboard |
| captured landing_cta_clicked and the click survived the navigation | PASS | distinct_id 25491d3c-ac96-4b3a-abc3-1306a0308090, seen by request+route |
| captured body carries cta=hero | PASS | {"cta":"hero","$lib":"kynd"} |
| captured body carries the public project key | PASS | phc_test |
| captured body carries a distinct_id | PASS | 25491d3c-ac96-4b3a-abc3-1306a0308090 |
| captured body carries a timestamp | PASS | 2026-12-13T23:38:41.524Z |
| every captured request used the configured ingest URL | PASS | 1 request(s): http://127.0.0.1:3501/i/v0/e/ |
| capture answers 200 from the page (route fulfilment, no stall) | PASS | HTTP 200 |
| no VPS call was made by a landing click | PASS | 0 total stub calls |

Events captured: 1. Raw capture requests: 2.

Full bodies: events.json. Raw requests: requests.json. One line per event: transcript.txt.

`delivery` names the capture mechanisms that saw the request. Both mechanisms
are recorded on purpose: `request` comes from Playwright's network events and
`route` from the interception layer, and a `navigator.sendBeacon` appears in
both. Route fulfilment answers 200, so a captured request does not reach the
stub server: this file, not the stub's call log, is the record of a funnel event.
