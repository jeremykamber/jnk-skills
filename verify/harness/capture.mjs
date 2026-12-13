/**
 * Records the funnel events a page sends, and returns a handle a flow can
 * assert on.
 *
 * Why two mechanisms, and what each one sees:
 *
 *   - `page.on("request")` is fed by the browser's network stack. It reports
 *     every request the page makes, including a `navigator.sendBeacon`, which
 *     is not a normal XHR and has no response the page waits for.
 *   - `page.route(pattern, handler)` intercepts at the CDP Fetch domain. A
 *     sendBeacon should pass through it too, and fulfilment lets us answer 200
 *     so the page never stalls. Whether that layer surfaces beacons is
 *     browser-version dependent, so this file MEASURES it instead of assuming:
 *     `probeMechanisms(page)` reports which of the two saw a beacon, and the
 *     self-test writes that answer into the evidence.
 *
 * The PostHog body is read from the request's POST data. The adapter sends
 * `{ api_key, event, distinct_id, properties, timestamp }` as a JSON Blob, so
 * `postDataJSON()` works and `postData()` is the fallback.
 */
export const CAPTURE_GLOB = "**/i/v0/e/**";
export const CAPTURE_MARK = "/i/v0/e/";

function parseBody(request) {
  try {
    const json = request.postDataJSON();
    if (json) return json;
  } catch {}
  const raw = request.postData();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Attach capture to `page`. Returns { requests, events, count(name),
 * waitFor(name, n), bodiesFor(name), mechanismsFor(match), teardown }.
 * `events` holds parsed bodies in arrival order; `requests` holds the raw
 * record, so a body that fails to parse still appears in the transcript.
 */
export function attachCapture(page, { captureGlob = CAPTURE_GLOB, fulfill = true, log = () => {} } = {}) {
  const requests = [];
  const events = [];
  const waiters = [];

  const isCapture = (url) => url.includes(CAPTURE_MARK);

  /** One entry per real request. Both mechanisms that see it add a source. */
  const byRequest = new Map();

  function record(request, source) {
    if (!isCapture(request.url())) return;
    const known = byRequest.get(request);
    if (known) {
      if (!known.sources.includes(source)) known.sources.push(source);
      return;
    }
    const body = parseBody(request);
    let contentType = null;
    try {
      contentType = request.headers()["content-type"] ?? null;
    } catch {}
    const entry = {
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType ? request.resourceType() : "unknown",
      contentType,
      body,
      sources: [source],
      at: new Date().toISOString(),
    };
    byRequest.set(request, entry);
    requests.push(entry);
    if (body && body.event) events.push({ ...body, _source: source, _sources: entry.sources, _at: entry.at });
    wake();
  }

  function count(name) {
    return events.filter((e) => e.event === name).length;
  }

  function wake() {
    for (const w of waiters) {
      if (!w.done && count(w.name) >= w.n) {
        w.done = true;
        clearTimeout(w.timer);
        w.resolve(events.filter((e) => e.event === w.name));
      }
    }
  }

  /** Resolve once `n` events named `name` have arrived. */
  function waitFor(name, n = 1, timeoutMs = 10_000) {
    return new Promise((resolve, reject) => {
      const already = events.filter((e) => e.event === name);
      if (already.length >= n) return resolve(already);
      const w = { name, n, done: false, resolve, timer: null };
      w.timer = setTimeout(() => {
        if (w.done) return;
        w.done = true;
        const seen = [...new Set(events.map((e) => e.event))].join(", ") || "none";
        reject(new Error(`capture: timed out after ${timeoutMs} ms waiting for "${name}" x${n}; saw ${count(name)}; all events: ${seen}`));
      }, timeoutMs);
      waiters.push(w);
    });
  }

  function bodiesFor(name) {
    return events.filter((e) => e.event === name);
  }

  function mechanismsFor(match) {
    const seen = new Set();
    const needle = String(match ?? "");
    for (const r of requests) if (needle.length === 0 || r.url.includes(needle)) for (const s of r.sources) seen.add(s);
    return [...seen];
  }

  /** Every distinguishing detail of one event: all mechanisms that saw it. */
  function sourcesFor(name, index = 0) {
    const hit = events.filter((e) => e.event === name)[index];
    return hit ? [...hit._sources] : [];
  }

  const onRequest = (request) => record(request, "request");
  page.on("request", onRequest);

  if (fulfill) {
    page
      .route(captureGlob, async (route) => {
        record(route.request(), "route");
        await route
          .fulfill({ status: 200, contentType: "application/json", body: "{}", headers: { "access-control-allow-origin": "*" } })
          .catch(() => {});
      })
      .catch((err) => log(`capture: page.route attach failed: ${err.message}`));
  }

  return {
    requests,
    events,
    count,
    waitFor,
    bodiesFor,
    mechanismsFor,
    sourcesFor,
    teardown() {
      page.off("request", onRequest);
      return page.unroute(captureGlob).catch(() => {});
    },
  };
}

/**
 * Watch for the silent killer: a page that renders but never hydrates. Next 16
 * answers 403 to chunk requests it judges cross-origin, and a page missing a
 * chunk keeps its HTML and loses every click handler, so a funnel event simply
 * never happens and nothing looks broken. Call this before `page.goto`:
 *
 *   const blocked = watchHydration(page);
 *   await page.goto(url);
 *   assert(blocked.list.length === 0)
 */
export function watchHydration(page) {
  const list = [];
  page.on("response", (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    if (url.includes("/_next/") || url.endsWith(".js") || url.endsWith(".css")) list.push(`${status} ${url}`);
  });
  page.on("pageerror", (err) => list.push(`pageerror: ${err.message}`));
  return { list, get hydrated() { return list.length === 0; } };
}

/**
 * Report how the browser delivered each captured request. A `sendBeacon` is
 * reported by Chromium as a POST with no response body, so the useful signal is
 * whether the page could send it at all: `navigator.sendBeacon` returning true,
 * and the request appearing with the JSON content type. This helper exists so a
 * flow can state the delivery it actually observed instead of assuming.
 */
export function describeDelivery(request) {
  return {
    method: request.method,
    contentType: request.contentType,
    resourceType: request.resourceType,
    url: request.url,
  };
}

/**
 * Prove which capture mechanism sees a `navigator.sendBeacon`, by sending one
 * beacon and one `fetch(keepalive)` to a capture URL and reporting the
 * mechanism that recorded each. The page must already be on an http origin, so
 * `page.route` applies.
 */
export async function probeMechanisms(page, { captureUrl = "http://127.0.0.1:1/i/v0/e/", log = () => {} } = {}) {
  const cap = attachCapture(page, { log });
  const tag = `probe-${Date.now()}`;
  const sent = await page.evaluate(
    async ({ url, tag }) => {
      const beaconBody = JSON.stringify({ api_key: "phc_probe", event: "probe_beacon", distinct_id: tag, properties: { via: "sendBeacon" } });
      const beaconQueued = typeof navigator.sendBeacon === "function"
        ? navigator.sendBeacon(url, new Blob([beaconBody], { type: "application/json" }))
        : false;
      const fetchBody = JSON.stringify({ api_key: "phc_probe", event: "probe_fetch", distinct_id: tag, properties: { via: "fetch-keepalive" } });
      let fetchStatus = 0;
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: fetchBody, keepalive: true });
        fetchStatus = res.status;
      } catch {}
      return { beaconQueued, fetchStatus };
    },
    { url: captureUrl, tag },
  );

  try {
    await cap.waitFor("probe_beacon", 1, 5000);
  } catch (err) {
    log(`capture probe (beacon): ${err.message}`);
  }
  try {
    await cap.waitFor("probe_fetch", 1, 5000);
  } catch (err) {
    log(`capture probe (fetch): ${err.message}`);
  }

  const beacon = cap.bodiesFor("probe_beacon")[0];
  const keepalive = cap.bodiesFor("probe_fetch")[0];
  const result = {
    sent,
    sawBeacon: Boolean(beacon),
    sawKeepaliveFetch: Boolean(keepalive),
    beaconSeenBy: beacon ? beacon._sources.join("+") : null,
    keepaliveSeenBy: keepalive ? keepalive._sources.join("+") : null,
    beaconSources: beacon ? [...beacon._sources] : [],
    keepaliveSources: keepalive ? [...keepalive._sources] : [],
    raw: cap.requests.map((r) => ({ sources: r.sources, url: r.url, event: r.body?.event ?? null })),
  };
  await cap.teardown();
  return result;
}
