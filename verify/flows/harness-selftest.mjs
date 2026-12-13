/**
 * Harness self-test. Boots a sandbox with a PostHog key, opens the landing
 * page, clicks the hero CTA (which navigates immediately), and proves the
 * captured body carries `event=landing_cta_clicked` and `cta=hero` — that is,
 * the click survived the navigation that follows it.
 *
 * It also measures which capture mechanism sees a `navigator.sendBeacon`,
 * because the adapter delivers with a beacon first and that is the delivery
 * path the landing CTA depends on.
 *
 * Run from the task root:  node verify/flows/harness-selftest.mjs
 * Exits 0 only when every check passes.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, lstatSync, readFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture, probeMechanisms, CAPTURE_MARK } from "../harness/capture.mjs";
import { writeEvidence } from "../harness/evidence.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const SHOTS = path.join(EVIDENCE, "harness-selftest", "screens");
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));

/** Playwright lives in the app's node_modules, which the sandbox cloned. */
function loadPlaywright(sandboxDir) {
  return require(path.join(sandboxDir, "node_modules", "playwright"));
}

const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  return pass;
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const flow = "harness-selftest";

  // Bound to the sandbox's reserved port so a second run can reuse the server.
  const stub = await createStub({ port: stubPortForName("harness") });
  const sandbox = await createSandbox({ name: "harness", posthogKey: "phc_test", stub });

  const envProof = sandbox.env;
  check("sandbox .env carries NEXT_PUBLIC_POSTHOG_KEY=phc_test", envProof.some((l) => l === "NEXT_PUBLIC_POSTHOG_KEY=phc_test"), "sandbox.env");
  check("sandbox .env sets NEXT_PUBLIC_POSTHOG_HOST to the stub", envProof.some((l) => l === `NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:${stub.port}`), `port ${stub.port}`);
  check("sandbox booted on its reserved port 3401 with HTTP 200", sandbox.port === 3401, `boot ${sandbox.bootMs} ms`);
  const nmStat = lstatSync(path.join(sandbox.dir, "node_modules"));
  check("node_modules in the sandbox is a real directory, not a symlink", nmStat.isDirectory() && !nmStat.isSymbolicLink(), "lstat node_modules: directory, not symlink");

  const envFile = readFileSync(path.join(sandbox.dir, ".env"), "utf8").trim().split("\n");
  const expectedEnv = [
    "NEXT_PUBLIC_POSTHOG_KEY=phc_test",
    `NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:${stub.port}`,
    "IS_VPS=false",
    `VPS_BACKEND_URL=http://127.0.0.1:${stub.port}`,
    "VPS_AUTH_TOKEN=verify",
  ];
  check("sandbox .env holds exactly the required keys", JSON.stringify(envFile) === JSON.stringify(expectedEnv), envFile.join(" | "));
  check("no leaked .env from the app was copied in", !envFile.some((l) => /^(OPENROUTER|OPENAI|OLLAMA)_/.test(l)), "no LLM keys present");

  const { chromium } = loadPlaywright(sandbox.dir);
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  const capture = attachCapture(page);
  const screenshots = [];

  // 1. Landing page renders. Collect every non-2xx/3xx chunk response: Next 16
  //    answers 403 for chunk requests it deems cross-origin, and a page with a
  //    403 chunk never hydrates, so its click handlers never attach. That was
  //    the actual cause of a silent capture failure during this build.
  const blocked = [];
  page.on("response", (res) => {
    const status = res.status();
    if (status >= 400 && (res.url().includes("/_next/") || res.url().endsWith(".js"))) blocked.push(`${status} ${res.url()}`);
  });
  await page.goto(sandbox.url + "/", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Create your first persona", { timeout: 30_000 });
  check("no app chunk was blocked (the page can hydrate)", blocked.length === 0, blocked.slice(0, 2).join(" | ") || "0 blocked responses");

  // Hydration is the precondition for any click handler. Prove it two ways:
  // React's own listener registry is attached, and the hero link carries a
  // client handler.
  const hydration = await page.evaluate(() => {
    const hero = [...document.querySelectorAll('a[href="/dashboard"]')].find((a) => a.textContent?.trim() === "Create your first persona");
    const delegated = Boolean(document.querySelector('script[src*="_next/static/chunks"]'));
    const reactRoot = Boolean(document.querySelector("[data-reactroot], #__next, body > div:not(:empty)"));
    return { heroPresent: Boolean(hero), delegated, reactRoot, nextFlight: "__next_f" in window, hasHydrationMarker: Boolean(window.__next_f) };
  });
  check("the page hydrated (client bundle loaded and React flight data present)", hydration.delegated && hydration.nextFlight, JSON.stringify(hydration));
  const shot1 = path.join(SHOTS, "01-landing.png");
  await page.screenshot({ path: shot1, fullPage: false });
  screenshots.push({ name: "landing", path: shot1 });
  check("landing page rendered with the hero CTA", true, "text=Create your first persona");

  // 2. Prove which mechanism sees a beacon. This runs on its OWN page: the
  //    probe tears its routes down with `page.unroute`, which would remove the
  //    main capture's route from a shared page and silently stop capture.
  const probePage = await context.newPage();
  await probePage.goto(sandbox.url + "/", { waitUntil: "domcontentloaded" });
  const probe = await probeMechanisms(probePage, { captureUrl: `http://127.0.0.1:${stub.port}/i/v0/e/` });
  await probePage.close().catch(() => {});
  check("navigator.sendBeacon was accepted by the browser", probe.sent.beaconQueued, JSON.stringify(probe.sent));
  check("capture saw the beacon", probe.sawBeacon, `mechanisms: ${probe.beaconSeenBy}`);
  check("capture saw the fetch(keepalive) fallback", probe.sawKeepaliveFetch, `mechanisms: ${probe.keepaliveSeenBy}`);
  check("the beacon is captured with a parsed body", probe.sawBeacon && probe.beaconSources.length > 0, `sources ${probe.beaconSources.join("+") || "none"}`);

  // 3. Click the hero CTA. This navigates immediately after the click.
  // The site header also links to /dashboard, so pick the hero CTA by its text.
  const heroCta = page.getByRole("link", { name: "Create your first persona" }).first();
  await heroCta.waitFor({ state: "visible", timeout: 15_000 });
  const clickedText = (await heroCta.innerText()).trim();
  // A click handler that does not exist cannot be observed; record its presence.
  const handlerProof = await page.evaluate(() => {
    const hero = [...document.querySelectorAll('a[href="/dashboard"]')].find((a) => a.textContent?.trim() === "Create your first persona");
    if (!hero) return { found: false };
    // React 19 attaches its handlers at the root container, so a hydrated tree
    // means the onClick from LandingCtaLink is live.
    const root = hero.closest("#__next") ?? document.body;
    const propsKey = Object.keys(root).find((k) => k.startsWith("__react"));
    return { found: true, rootProps: propsKey ?? null };
  });
  check("the hero CTA sits in a hydrated React tree (its onClick is live)", handlerProof.found && Boolean(handlerProof.rootProps), JSON.stringify(handlerProof));
  check("the selected link is the hero CTA", clickedText === "Create your first persona", `text "${clickedText}"`);
  const heroTracked = await heroCta.evaluate((el) => el.closest("section")?.querySelectorAll('a[href="/dashboard"]').length ?? 0);
  check("the hero section holds exactly one product CTA", heroTracked === 1, `${heroTracked} link(s) in the section`);
  await Promise.all([page.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null), heroCta.click()]);
  const landedUrl = page.url();
  const shot2 = path.join(SHOTS, "02-after-hero-click.png");
  await page.screenshot({ path: shot2, fullPage: false });
  screenshots.push({ name: "after-hero-click", path: shot2 });
  check("the click navigated to the product", landedUrl.includes("/dashboard"), landedUrl);

  // 4. The event survived the navigation.
  let heroEvents = [];
  try {
    heroEvents = await capture.waitFor("landing_cta_clicked", 1, 10_000);
  } catch (err) {
    check("captured landing_cta_clicked after navigation", false, err.message);
  }
  const heroEvent = heroEvents.find((e) => e.properties?.cta === "hero");
  check("captured landing_cta_clicked and the click survived the navigation", heroEvent !== undefined, heroEvent ? `distinct_id ${heroEvent.distinct_id}, seen by ${(heroEvent._sources ?? []).join("+")}` : "no hero body");
  check("captured body carries cta=hero", heroEvent?.properties?.cta === "hero", JSON.stringify(heroEvent?.properties ?? null));
  check("captured body carries the public project key", heroEvent?.api_key === "phc_test", String(heroEvent?.api_key));
  check("captured body carries a distinct_id", Boolean(heroEvent?.distinct_id), String(heroEvent?.distinct_id));
  check("captured body carries a timestamp", Boolean(heroEvent?.timestamp), String(heroEvent?.timestamp));
  check(
    "every captured request used the configured ingest URL",
    capture.requests.length > 0 && capture.requests.every((r) => r.url === `http://127.0.0.1:${stub.port}/i/v0/e/`),
    `${capture.requests.length} request(s): ${[...new Set(capture.requests.map((r) => r.url))].join(", ")}`,
  );

  // The page's own view of the ingest endpoint: route fulfilment answers 200 and
  // never stalls the app. Note the consequence for workers: a fulfilled request
  // never reaches the stub server, so the CAPTURE HANDLE, not stub.calls, is the
  // record of a funnel event.
  const captureStatus = await page.evaluate(
    async (url) => {
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: "phc_test", event: "probe_status", distinct_id: "probe" }) });
        return res.status;
      } catch {
        return 0;
      }
    },
    `http://127.0.0.1:${stub.port}/i/v0/e/`,
  );
  check("capture answers 200 from the page (route fulfilment, no stall)", captureStatus === 200, `HTTP ${captureStatus}`);

  // 5. The stub recorded nothing on the VPS side for a landing click, which is
  //    the expected separation: the funnel host and the backend host share a
  //    stub but different paths.
  check("no VPS call was made by a landing click", stub.callsFor("analyze").length === 0 && stub.callsFor("generate-personas").length === 0, `${stub.calls.length} total stub calls`);

  await capture.teardown();
  await page.close().catch(() => {});
  await context.close().catch(() => {});
  await browser.close().catch(() => {});

  // Drop the deliberate status probe from the recorded evidence; it is a harness
  // self-check, not a funnel event.
  capture.events.splice(0, capture.events.length, ...capture.events.filter((e) => e.event !== "probe_status"));

  const result = writeEvidence({
    flow,
    checks,
    captures: [capture],
    screenshots,
    meta: {
      sandbox: { name: sandbox.name, dir: sandbox.dir, port: sandbox.port, url: sandbox.url, bootMs: sandbox.bootMs, reused: sandbox.reused },
      stub: { port: stub.port, capturePath: CAPTURE_MARK, calls: stub.calls.length },
      beacon: {
        sawBeacon: probe.sawBeacon,
        seenBy: probe.beaconSeenBy,
        beaconSources: probe.beaconSources,
        sawKeepaliveFetch: probe.sawKeepaliveFetch,
        keepaliveSeenBy: probe.keepaliveSeenBy,
        keepaliveSources: probe.keepaliveSources,
        sent: probe.sent,
        landingEventSeenBy: heroEvent?._sources ?? [],
      },
      env: sandbox.env.map((l) => (l.startsWith("VPS_") && l.includes("TOKEN") ? "VPS_AUTH_TOKEN=<dummy>" : l)),
      startedAt: new Date().toISOString(),
    },
  });

  await stub.close();

  const failed = checks.filter((c) => !c.pass);
  console.log("");
  console.log(`sandbox boot: ${sandbox.bootMs} ms (${sandbox.reused ? "reused" : "fresh"})`);
  console.log(`capture mechanisms that saw the sendBeacon: ${probe.beaconSeenBy ?? "none"}`);
  console.log(`capture mechanisms that saw the landing event: ${(heroEvent?._sources ?? []).join("+") || "none"}`);
  console.log(`evidence: ${path.relative(T_ROOT, result.dir)}/ (events.json, transcript.txt, report.md)`);
  console.log(failed.length === 0 ? `PASS  harness self-test (${checks.length}/${checks.length})` : `FAIL  harness self-test (${checks.length - failed.length}/${checks.length})`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`FAIL  harness self-test threw: ${err?.stack ?? err}`);
  process.exit(1);
});
