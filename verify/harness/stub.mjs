/**
 * Scriptable stand-in for the VPS backend (VPS_BACKEND_URL) and for the
 * PostHog ingest host. It speaks two contracts:
 *
 *   1. `/api/vps/<endpoint>` — the shape `src/actions/vpsClient.ts` calls:
 *      GET with `?runId=`, POST with a JSON body, `Authorization: Bearer ...`.
 *      Every shape below is copied from the app's own route handlers under
 *      `src/app/api/vps/` (one directory per endpoint), the reference for the
 *      real VPS.
 *   2. `/i/v0/e/` — PostHog's capture endpoint, where the app's
 *      `PostHogAnalyticsAdapter` sends funnel events. Accepting them here keeps
 *      real client code running with no network and no tokens.
 *
 * A test scripts the answers: `stub.script("analyze-progress", {...})` queues one
 * response for the next call to that endpoint. The queue is consumed in order
 * and the last entry repeats, so "found:false then found:true forever" is one
 * queue. Every inbound call is recorded in `stub.calls`.
 *
 * `running` state is per-stub, so two stubs in one process never share a port.
 */
import http from "node:http";

/** Endpoints the app's server actions call. Names are path segments. */
export const VPS_ENDPOINTS = [
  "generate-personas",
  "generate-personas-from-interviews",
  "generate-similar-personas",
  "analyze",
  "analyze-progress",
  "analyze-result",
  "analyze-screenshot",
  "persona-result",
  "requests",
  "record-step",
  "chat-with-persona",
  "chat-with-panel",
  "debate",
];

/** PostHog capture path. Any host, because NEXT_PUBLIC_POSTHOG_HOST is set to us. */
export const CAPTURE_PATH = "/i/v0/e/";

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let parsed = null;
      try {
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = raw || null;
      }
      resolve(parsed);
    });
    req.on("error", () => resolve(null));
  });
}

function normalizeResponse(entry) {
  // An entry is a plain body, or { status, body, headers, delayMs }.
  if (entry && typeof entry === "object" && ("body" in entry || "status" in entry)) {
    return {
      status: entry.status ?? 200,
      body: entry.body ?? {},
      headers: entry.headers ?? {},
      delayMs: entry.delayMs ?? 0,
    };
  }
  return { status: 200, body: entry ?? {}, headers: {}, delayMs: 0 };
}

export async function createStub({ port = 0, captureDelayMs = 0 } = {}) {
  /** endpoint -> array of scripted responses. */
  const queues = new Map();
  /** Every inbound call, oldest first. */
  const calls = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");

    // A browser preflights the cross-origin POST from the app's origin. The app
    // sends the capture request with credentials, and a browser REJECTS
    // `Access-Control-Allow-Origin: *` for a credentialed request, so echo the
    // caller's own origin back instead. With `*` the capture died in CORS while
    // page.route still saw the request, which hid the failure.
    const origin = req.headers.origin;
    const cors = {
      "access-control-allow-origin": origin ?? "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "content-type,authorization",
      "access-control-allow-credentials": "true",
      "access-control-max-age": "600",
      vary: "origin",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    const body = await readBody(req);

    const isCapture = url.pathname === CAPTURE_PATH || url.pathname.endsWith("/i/v0/e/");
    const vpsMatch = url.pathname.match(/^\/api\/vps\/([^/]+)\/?$/);
    const endpoint = isCapture ? "__capture__" : vpsMatch?.[1] ?? null;

    const record = {
      kind: isCapture ? "capture" : "vps",
      method: req.method,
      path: url.pathname,
      endpoint,
      query: Object.fromEntries(url.searchParams.entries()),
      authorization: req.headers.authorization ?? null,
      contentType: req.headers["content-type"] ?? null,
      body,
      at: new Date().toISOString(),
    };
    calls.push(record);

    if (!endpoint) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "stub: no route", path: url.pathname }));
      return;
    }

    const queue = queues.get(endpoint) ?? [];
    const entry = queue.length > 1 ? queue.shift() : queue[0];
    const shaped = normalizeResponse(entry ?? {});

    if (shaped.delayMs || (isCapture && captureDelayMs)) {
      await new Promise((r) => setTimeout(r, shaped.delayMs || captureDelayMs));
    }

    // PostHog answers a capture with a tiny JSON body. Empty is enough, and it
    // is what the task asks for: capture must never stall the app.
    const payload = isCapture ? shaped.body ?? {} : shaped.body;
    res.writeHead(shaped.status, {
      "content-type": "application/json",
      ...cors,
      ...shaped.headers,
    });
    res.end(JSON.stringify(payload));
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  const actualPort = server.address().port;
  const baseUrl = `http://127.0.0.1:${actualPort}`;

  /** Queue one response for the next call to `endpoint`. The last one repeats. */
  function script(endpoint, response) {
    const queue = queues.get(endpoint) ?? [];
    queue.push(response);
    queues.set(endpoint, queue);
    return api;
  }

  /** Replace the whole queue for `endpoint`. */
  function setQueue(endpoint, responses) {
    queues.set(endpoint, [...responses]);
    return api;
  }

  /** Calls to one endpoint (or all, when omitted). */
  function callsFor(endpoint) {
    return endpoint ? calls.filter((c) => c.endpoint === endpoint) : [...calls];
  }

  /** Captured funnel bodies, parsed. */
  function capturedBodies() {
    return calls.filter((c) => c.kind === "capture").map((c) => c.body);
  }

  function reset() {
    queues.clear();
    calls.length = 0;
    return api;
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
  }

  const api = {
    url: baseUrl,
    port: actualPort,
    captureUrl: `${baseUrl}${CAPTURE_PATH}`,
    vpsUrl: `${baseUrl}/api/vps`,
    script,
    setQueue,
    callsFor,
    capturedBodies,
    reset,
    close,
    get calls() {
      return calls;
    },
    get server() {
      return server;
    },
  };
  return api;
}

/** Convenience: a progress response the poller accepts. */
export function progressResponse(progress) {
  return { found: true, progress };
}

/** Convenience: an analysis result ready to render. */
export function analysisResultResponse({ analyses = [], synthesis = null, error = null } = {}) {
  return {
    found: true,
    analyses,
    error,
    completedAt: new Date().toISOString(),
    synthesis,
    artifactProfile: null,
  };
}

/** Convenience: a completed persona generation. */
export function personaResultResponse({ personas = [], error = null } = {}) {
  return { found: true, personas, error, completedAt: new Date().toISOString() };
}

// Allow `node verify/harness/stub.mjs` to run a bare stub for poking at.
if (import.meta.url === `file://${process.argv[1]}`) {
  const stub = await createStub({ port: Number(process.env.STUB_PORT || 3501) });
  console.log(`stub listening on ${stub.url}`);
}
