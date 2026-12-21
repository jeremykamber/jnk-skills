# Funnel verification harness

Shared foundation for the four funnel-flow workers. Each worker proves funnel
events by driving the real app in a sandbox. None of them rebuilds the boot.

Run everything from the task root, which is the parent of `verify`.

## Quick start

    node verify/flows/harness-selftest.mjs     # boots a sandbox, proves capture works
    node verify/flows/stub-contract.mjs        # drives a run to COMPLETED, ERROR, CANCELLED
    node verify/flows/flow1-landing.mjs        # flow 1: hero/footer CTA + distinct_id edges
    node verify/flows/flow1-landing-edge.mjs   # flow 1's adversarial cases (keys, back, private)

Both exit non-zero when a check fails and write evidence under `verify/evidence`.

## Modules

| File | What it gives you |
| --- | --- |
| `harness/sandbox.mjs` | `createSandbox({ name, posthogKey, funnelEndpoint, stub })` clones the app, writes its dot-env, starts `bun run next dev`, waits for HTTP 200. |
| `harness/stub.mjs` | `createStub({ port })` is the scriptable VPS backend and the PostHog ingest host. |
| `harness/capture.mjs` | `attachCapture(page)` records funnel events. `probeMechanisms(page)` proves which mechanism sees a beacon. `watchHydration(page)` catches a page that never hydrated. |
| `harness/evidence.mjs` | `writeEvidence({ flow, checks, captures, screenshots, meta })` writes the JSON, transcript and PASS/FAIL table. |
| `harness/fixtures.mjs` | Valid `persona-result`, `analyze-result` and progress bodies. Import these instead of retyping a persona. |

## Sandbox

    import { createStub } from "../harness/stub.mjs";
    import { createSandbox, stubPortForName } from "../harness/sandbox.mjs";

    const stub = await createStub({ port: stubPortForName("landing") });
    const sandbox = await createSandbox({ name: "landing", posthogKey: "phc_test", stub });
    // sandbox.url is http://localhost:3402

Ports are reserved per name, so two workers never collide:

| name | app port | stub port |
| --- | --- | --- |
| `harness` | 3401 | 3501 |
| `landing` | 3402 | 3502 |
| `persona` | 3403 | 3503 |
| `terminal` | 3404 | 3504 |
| `default` | 3405 | 3505 |

A sandbox is a directory under `verify/sandboxes/`. Its dot-env holds exactly:

    NEXT_PUBLIC_POSTHOG_KEY=<key, omitted when not given>
    NEXT_PUBLIC_FUNNEL_ENDPOINT=<endpoint, omitted when not given>
    NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:<stubPort>
    IS_VPS=false
    VPS_BACKEND_URL=http://127.0.0.1:<stubPort>
    VPS_AUTH_TOKEN=verify

`NEXT_PUBLIC_` values are inlined at compile time, which is why each
configuration needs its own directory and its own dev server.

`createSandbox` reuses a sandbox whose configuration matches and whose server
still answers 200. Pass `restart: true` after changing the key or the endpoint.
`node_modules` is cloned once into `verify/sandboxes/_nm-cache` and copied from
there. It must be a real directory: Turbopack rejects a symlinked
`node_modules`.

Do not delete another worker's sandbox. `verify/sandboxes/<your name>` is yours.

## Stub

    stub.script("analyze-progress", { found: false });                             // first call
    stub.script("analyze-progress", { found: true, progress: { step: "DONE" } });  // then, forever
    stub.setQueue("persona-result", [personaResult()]);                            // replace the queue
    stub.callsFor("analyze-progress").length;                                       // calls to one endpoint
    stub.calls;                                                                     // every call
    stub.reset();

A queue is consumed in order and the last entry repeats. `script` pushes one
entry; `setQueue` replaces the queue. Every call records `endpoint`, `method`,
`path`, `query`, `authorization`, `contentType` and `body`.

Endpoints: `generate-personas`, `generate-personas-from-interviews`,
`generate-similar-personas`, `analyze`, `analyze-progress`, `analyze-result`,
`analyze-screenshot`, `persona-result`, `requests`, `record-step`,
`chat-with-persona`, `chat-with-panel`, `debate`.

Terminal states, as the app's own route handlers define them:

| State | What the stub answers |
| --- | --- |
| COMPLETED | `persona-result` with `{ found: true, personas }`, or `analyze-result` with `{ found: true, analyses, synthesis }` |
| ERROR | the same call with a non-null `error` field |
| CANCELLED | no result ever; the client keeps polling and nothing renders |

## Capture

    const cap = attachCapture(page);   // attach before page.goto
    await page.goto(sandbox.url + "/");
    await cap.waitFor("landing_cta_clicked", 1, 10_000);
    cap.bodiesFor("landing_cta_clicked")[0].properties;   // { cta: "hero" }
    cap.count("run_started");
    await cap.teardown();

Two mechanisms, on purpose:

- `page.on` on the request event reads the browser's network events. It sees a
  `navigator.sendBeacon`, which is not an XHR.
- `page.route` on the capture pattern intercepts the request and fulfils it with
  `200 {}`, so capture never stalls the app.

The self-test measures which mechanism sees a beacon and records the answer in
`evidence/harness-selftest/meta.json`. At the time of writing both do:
`request+route`. Do not rely on either alone.

Two rules that cost real time to find:

1. **Use `sandbox.url` (localhost), never 127.0.0.1.** Next 16 answers 403 to
   chunk requests it judges cross-origin. The page keeps its HTML and loses its
   click handlers, so a funnel event never happens and nothing looks broken.
   `watchHydration(page)` reports this.
2. **Fulfilled requests never reach the stub server.** Route fulfilment answers
   inside Playwright, so `stub.calls` will not show a funnel event. The capture
   handle is the record. To send capture to the stub too, call
   `attachCapture(page, { fulfill: false })`.
## Evidence
writeEvidence writes to the evidence folder for the flow.
- events.json: the parsed capture bodies. This is the proof.
- requests.json: every raw request record.
- transcript.txt: one line per event, with event, distinct_id, runId, cta, timestamp and delivery mechanism.
- report.md: a PASS/FAIL table with the evidence for each check.
- meta.json: sandbox, ports, boot time, and the mechanism that saw a beacon.
- screens: screenshots, when a flow takes them.

A screenshot shows pixels. The JSON shows the event. Assert on the JSON.

## Before you drive a flow

- localhost only, and prove hydration. See rule 1 above.
- Localhost-only Chrome autofills arbitrary text inputs. If an input holds
  unexpected text, that is why. A textarea is safe.
- A persona fixture must be a full PersonaSchema. The Big Five are flat numbers
  0-100 (openness, not personality.openness), and educationLevel, interests,
  values, fears, communicationStyle and decisionStyle are required. Use
  stubPersona() from harness/fixtures.mjs.
- A completed run announces itself with a toast. The View Batch button goes to
  the dashboard, which is the batch list. The persona is one click deeper: the
  batch card is a role-button div that sets the active batch.
- IS_VPS=false makes the app's own backend routes answer 404. That is intended:
  the stub is the backend, reached through VPS_BACKEND_URL.
- A batch label is cosmetic. resolveBatchLabel asks an LLM for the name and the
  app falls back to a generic label, so do not assert on it.
- The stub echoes the caller's Origin in its CORS headers. A browser rejects a
  wildcard allow-origin for a credentialed request.
- Sandbox reuse is by configuration. Two flows that need different keys need
  different sandbox names, not one shared name.

## Doctor before you drive

    node verify/harness/doctor.mjs landing

Checks the things that waste a run: the sandbox directory, the reserved port, an
env file that matches what the sandbox was built with, HTTP 200, and HTML that
is a real page rather than an error shell. Exit 0 means the sandbox is worth
driving. In code: `doctor({ name, stub })` returns `{ ok, checks, summary() }`.

## Cleanup

    sandbox.stop()     // kills the detached next dev process group
    await stub.close()

A sandbox is left running on purpose so the next run reuses it. Stop yours when
you finish so the port is free for a sibling.
