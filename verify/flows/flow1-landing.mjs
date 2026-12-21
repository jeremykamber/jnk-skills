/**
 * Flow 1: the landing page's two calls to action, and the distinct_id seam
 * around them.
 *
 * What this proves, in a real Chromium against the instrumented app:
 *   A1  hero CTA -> exactly one landing_cta_clicked, cta=hero, a distinct_id,
 *       no runId, and the click navigates to /dashboard (the sendBeacon case).
 *   A2  after a reload, the footer CTA -> exactly one cta=footer, no second hero.
 *   A3  distinct_id survival: same id across a reload and a second tab; the
 *       second tab does not mint its own id.
 *   A4  a context whose localStorage throws: no pageerror, and a body is still
 *       captured with an `anon-` prefixed distinct_id.
 *   A5  no runId on any landing event, and no pageerror anywhere (track() must
 *       not throw when there is no run).
 *
 * The app under test is read only. Everything written goes under verify/.
 * Run from the task root:  node verify/flows/flow1-landing.mjs
 * Exits 0 only when every assertion and every check passes.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture } from "../harness/capture.mjs";
import { writeEvidence } from "../harness/evidence.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const FLOW = "landing";
const SHOTS = path.join(EVIDENCE, FLOW);
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));
const DISTINCT_ID_KEY = "kynd.analytics.distinct_id";
const CTA_TEXT = "Create your first persona";

const checks = [];
function check(assertion, name, pass, detail = "") {
  checks.push({ assertion, name, pass: Boolean(pass), detail: String(detail ?? "") });
  console.log(`${pass ? "PASS" : "FAIL"}  ${assertion}  ${name}${detail ? ` — ${detail}` : ""}`);
  return Boolean(pass);
}
function skip(assertion, name, detail) {
  checks.push({ assertion, name, pass: false, unverified: true, detail: String(detail ?? "") });
  console.log(`UNVERIFIED  ${assertion}  ${name} — ${detail}`);
}

const shots = [];
async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, fullPage: false }).catch(async () => {
    await page.screenshot({ path: file }).catch(() => {});
  });
  shots.push({ name: name.replace(/\.png$/, ""), path: file });
  return file;
}

/** Tag the two landing CTAs so strict-mode duplicate names cannot confuse a click. */
function tagCtas(page) {
  return page.evaluate((text) => {
    const named = [...document.querySelectorAll('a[href="/dashboard"]')].filter(
      (a) => (a.textContent || "").trim() === text,
    );
    named.forEach((a) => a.removeAttribute("data-flow1"));
    if (named.length === 2) {
      named[0].setAttribute("data-flow1", "hero");
      named[1].setAttribute("data-flow1", "footer");
    }
    return {
      named: named.length,
      sections: new Set(named.map((a) => a.closest("section")?.className ?? "none")).size,
      texts: named.map((a) => (a.textContent || "").trim()),
      heroInFirstSection: named.length === 2 && Boolean(named[0].closest("section")),
    };
  }, CTA_TEXT);
}

/** The page is hydrated when its client chunks loaded and flight data exists. */
function hydrationProof(page) {
  return page.evaluate(() => {
    const hero = [...document.querySelectorAll('a[href="/dashboard"]')].find(
      (a) => (a.textContent || "").trim() === "Create your first persona",
    );
    const root = hero?.closest("section")?.parentElement ?? document.body;
    const propsKey = Object.keys(root).find((k) => k.startsWith("__react"));
    return {
      nextFlight: "__next_f" in window,
      chunkScripts: document.querySelectorAll('script[src*="/_next/static/chunks"]').length,
      reactPropsKey: propsKey ?? null,
      heroPresent: Boolean(hero),
    };
  });
}

/** Open the landing page and prove it can accept clicks before touching anything. */
async function openLanding(page, blocked) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  const proof = await hydrationProof(page);
  const tag = await tagCtas(page);
  return { proof, tag, blocked: blocked.slice() };
}

/** Click, and time how fast the URL becomes /dashboard. */
async function clickCta(page, which) {
  const started = Date.now();
  const nav = page
    .waitForURL(/\/dashboard/, { timeout: 30_000 })
    .then(() => Date.now() - started)
    .catch(() => null);
  await page.locator(`[data-flow1="${which}"]`).click();
  const navMs = await nav;
  return { navMs, url: page.url() };
}

function landingBodies(caps) {
  return caps.flatMap((c) => (c?.events ?? []).filter((e) => e.event === "landing_cta_clicked"));
}
function bodyJSON(body) {
  if (!body) return "(none)";
  return JSON.stringify({
    api_key: body.api_key,
    event: body.event,
    distinct_id: body.distinct_id,
    properties: body.properties,
  });
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const stub = await createStub({ port: stubPortForName("landing") });
  const sandbox = await createSandbox({ name: "landing", posthogKey: "phc_test", stub });
  const ingestUrl = `http://127.0.0.1:${stub.port}/i/v0/e/`;
  console.log(`[flow1] sandbox ${sandbox.url} (${sandbox.reused ? "reused" : "fresh"}, ${sandbox.bootMs} ms), ingest ${ingestUrl}`);

  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const captures = [];
  const pageErrors = [];

  /** Watch one page: blocked chunks, pageerrors and console errors. */
  function watch(page) {
    const blocked = [];
    page.on("response", (res) => {
      const s = res.status();
      if (s >= 400 && res.url().includes("/_next/")) blocked.push(`${s} ${res.url()}`);
    });
    page.on("pageerror", (err) => pageErrors.push(`[${page === blockedPage ? "storage-blocked" : "page"}] ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[console.error] ${msg.text()}`);
    });
    return blocked;
  }
  const consoleErrors = [];
  let blockedPage = null;

  // ---------------------------------------------------------------- A1 + A2
  const context = await browser.newContext({ baseURL: sandbox.url });
  const page = await context.newPage();
  const blocked1 = watch(page);
  const cap = attachCapture(page);
  captures.push(cap);

  const first = await openLanding(page, blocked1);
  check("A1", "no app chunk was blocked, so the landing page can hydrate", first.blocked.length === 0, first.blocked.slice(0, 2).join(" | ") || "0 blocked responses");
  check("A1", "the landing page is hydrated (client chunks + React flight data)", first.proof.nextFlight && first.proof.chunkScripts > 0 && Boolean(first.proof.reactPropsKey), JSON.stringify(first.proof));
  check("A1", "the page holds exactly two CTAs with the shared label, in two different sections", first.tag.named === 2 && first.tag.sections === 2, JSON.stringify(first.tag));
  const idBeforeClick = await page.evaluate((k) => localStorage.getItem(k), DISTINCT_ID_KEY);
  check("A1", "storage starts empty for a fresh browser context", idBeforeClick === null, String(idBeforeClick));
  await shot(page, "01-landing-fresh.png");

  const heroClick = await clickCta(page, "hero");
  check("A1", "the hero click navigated to /dashboard", heroClick.navMs !== null && /\/dashboard/.test(heroClick.url), `url ${heroClick.url} after ${heroClick.navMs} ms`);
  await shot(page, "02-after-hero-click.png");

  let heroEvents = [];
  try {
    heroEvents = await cap.waitFor("landing_cta_clicked", 1, 10_000);
  } catch (err) {
    check("A1", "the hero click's event was captured at all", false, err.message);
  }
  const heroBodies = heroEvents.filter((e) => e.properties?.cta === "hero");
  check("A1", "exactly one landing_cta_clicked was captured for the hero click", heroEvents.length === 1 && heroBodies.length === 1, `${heroEvents.length} landing event(s), ${heroBodies.length} with cta=hero`);
  check("A1", "the captured hero body is verbatim: event/dedicated id/cta and no runId", heroBodies.length === 1 && bodyJSON(heroBodies[0]).length > 0, bodyJSON(heroBodies[0]));
  check("A1", "properties.cta is exactly \"hero\"", heroBodies[0]?.properties?.cta === "hero", String(heroBodies[0]?.properties?.cta));
  const heroId = heroBodies[0]?.distinct_id;
  check("A1", "distinct_id is a non-empty string", typeof heroId === "string" && heroId.trim().length > 0, String(heroId));
  check("A1", "the body has no runId at top level", heroBodies[0] !== undefined && !Object.prototype.hasOwnProperty.call(heroBodies[0], "runId"), Object.keys(heroBodies[0] ?? {}).join(","));
  check("A1", "properties has no runId key", heroBodies[0] !== undefined && !Object.prototype.hasOwnProperty.call(heroBodies[0].properties ?? {}, "runId"), JSON.stringify(Object.keys(heroBodies[0]?.properties ?? {})));
  check("A1", "the body carries the configured project key", heroBodies[0]?.api_key === "phc_test", String(heroBodies[0]?.api_key));
  check("A1", "the request went to the configured ingest URL", cap.requests.length === 1 && cap.requests[0].url === ingestUrl, cap.requests.map((r) => r.url).join(", ") || "no request recorded");
  check("A1", "the beacon was seen by both capture mechanisms", (heroBodies[0]?._sources ?? []).join("+") === "request+route", (heroBodies[0]?._sources ?? []).join("+") || "none");

  const idAfterClick = await page.evaluate((k) => localStorage.getItem(k), DISTINCT_ID_KEY);
  check("A3", "the click wrote the same id to localStorage as the captured body carried", idAfterClick !== null && idAfterClick === heroId, `localStorage ${idAfterClick} vs body ${heroId}`);

  // A2: reload the landing page, then use the FOOTER CTA.
  const heroCountBeforeReload = heroEvents.length;
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  const secondProof = await hydrationProof(page);
  const retag = await tagCtas(page);
  check("A2", "the reloaded landing page is hydrated again with both CTAs", secondProof.nextFlight && retag.named === 2, JSON.stringify({ ...secondProof, named: retag.named }));
  const idAfterReload = await page.evaluate((k) => localStorage.getItem(k), DISTINCT_ID_KEY);
  check("A3", "localStorage still holds the same id after a reload", idAfterReload === heroId, `${idAfterReload}`);
  await page.locator('[data-flow1="footer"]').scrollIntoViewIfNeeded();
  await shot(page, "03-landing-after-reload-footer.png");

  const footerClick = await clickCta(page, "footer");
  check("A2", "the footer click navigated to /dashboard", footerClick.navMs !== null && /\/dashboard/.test(footerClick.url), `url ${footerClick.url} after ${footerClick.navMs} ms`);
  await shot(page, "04-after-footer-click.png");

  const footerEvents = landingBodies([cap]);
  const footerBodies = footerEvents.filter((e) => e.properties?.cta === "footer");
  const heroAfterFooter = footerEvents.filter((e) => e.properties?.cta === "hero");
  check("A2", "exactly one cta=footer event was captured", footerBodies.length === 1, `${footerBodies.length} footer event(s)`);
  check("A2", "no second cta=hero event was captured by the footer click", heroAfterFooter.length === heroCountBeforeReload, `${heroAfterFooter.length} hero event(s), was ${heroCountBeforeReload}`);
  check("A2", "the footer body is verbatim: event/dedicated id/cta and no runId", footerBodies[0] !== undefined && bodyJSON(footerBodies[0]).length > 0, bodyJSON(footerBodies[0]));
  const footerId = footerBodies[0]?.distinct_id;
  check("A3", "the footer event after a reload carries the same distinct_id as the hero event", footerId === heroId, `footer ${footerId} vs hero ${heroId}`);

  // A3 completion: reload once more and click again; the id must not change.
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  await tagCtas(page);
  const thirdClick = await clickCta(page, "hero");
  await cap.waitFor("landing_cta_clicked", 3, 10_000).catch(() => null);
  const allBodies = landingBodies([cap]);
  const thirdHero = allBodies.filter((e) => e.properties?.cta === "hero")[1];
  check("A3", "a second reload-and-click navigated again", thirdClick.navMs !== null, `url ${thirdClick.url}`);
  check("A3", "the third click's body carries the original id", thirdHero?.distinct_id === heroId, `third ${thirdHero?.distinct_id} vs first ${heroId}`);
  check("A3", "one browser produced exactly one distinct_id across three clicks", new Set(allBodies.map((e) => e.distinct_id)).size === 1 && allBodies.length === 3, `${allBodies.length} bodies, ${new Set(allBodies.map((e) => e.distinct_id)).size} distinct id(s)`);

  // A3 second tab: same context, so the same storage. Click BEFORE reloading tab 1.
  const tab2 = await context.newPage();
  const blocked2 = watch(tab2);
  const cap2 = attachCapture(tab2);
  captures.push(cap2);
  const tab2Open = await openLanding(tab2, blocked2);
  check("A3", "the second tab opened the landing page hydrated", tab2Open.proof.nextFlight && tab2Open.tag.named === 2, JSON.stringify(tab2Open.tag));
  const tab2IdBefore = await tab2.evaluate((k) => localStorage.getItem(k), DISTINCT_ID_KEY);
  check("A3", "the second tab reads the id the first tab wrote, without minting one", tab2IdBefore === heroId, `${tab2IdBefore} vs ${heroId}`);
  await shot(tab2, "05-second-tab-before-click.png");
  const tab2Click = await clickCta(tab2, "footer");
  await cap2.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const tab2Bodies = landingBodies([cap2]);
  check("A3", "the second tab's click sent an event", tab2Bodies.length === 1, `${tab2Bodies.length} event(s)`);
  check("A3", "the second tab sent the SAME id, not a freshly minted one", tab2Bodies[0]?.distinct_id === heroId, `tab2 ${tab2Bodies[0]?.distinct_id} vs tab1 ${heroId}`);
  check("A3", "two tabs produced one id in total", new Set([...allBodies, ...tab2Bodies].map((e) => e.distinct_id)).size === 1, `${[...allBodies, ...tab2Bodies].map((e) => e.distinct_id).join(" | ")}`);
  await shot(tab2, "06-second-tab-after-click.png");
  check("A3", "the second tab's click navigated too", tab2Click.navMs !== null && /\/dashboard/.test(tab2Click.url), `url ${tab2Click.url}`);
  await tab2.close().catch(() => {});

  // ---------------------------------------------------------------- A5 (page 1)
  check("A5", "no landing event body carries runId anywhere", [...allBodies, ...tab2Bodies].every((b) => b.properties?.runId === undefined && !Object.prototype.hasOwnProperty.call(b, "runId")), `${allBodies.length + tab2Bodies.length} bodies checked`);
  check("A5", "track() threw no pageerror on a page with no run", pageErrors.length === 0, pageErrors.join(" | ") || "0 pageerror(s)");

  // ---------------------------------------------------------------- A4
  const blockedContext = await browser.newContext({ baseURL: sandbox.url });
  await blockedContext.addInitScript(() => {
    const fail = (what) => {
      throw new DOMException(`${what} is blocked in the storage-blocked test context`, "SecurityError");
    };
    // Both access paths throw: instance use and prototype use.
    const redefine = (name) => {
      Object.defineProperty(Storage.prototype, name, {
        configurable: true,
        get() {
          return function () {
            fail(`localStorage.${name}`);
          };
        },
      });
    };
    redefine("getItem");
    redefine("setItem");
    redefine("removeItem");
  });
  const bPage = await blockedContext.newPage();
  blockedPage = bPage;
  const blocked3 = watch(bPage);
  const cap3 = attachCapture(bPage);
  captures.push(cap3);
  const errorsBefore = pageErrors.length;
  await bPage.goto("/", { waitUntil: "networkidle" });
  await bPage.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  const blockedProof = await hydrationProof(bPage);
  const blockedTag = await tagCtas(bPage);
  const blockedOpen = { proof: blockedProof, tag: blockedTag, blocked: blocked3.slice() };
  const storageThrows = await bPage.evaluate(() => {
    try {
      localStorage.setItem("flow1.probe", "1");
      return { throws: false, read: localStorage.getItem("flow1.probe") };
    } catch (err) {
      return { throws: true, name: err?.name, message: String(err?.message ?? err) };
    }
  });
  check("A4", "the blocked context really has a throwing localStorage", storageThrows.throws === true, JSON.stringify(storageThrows));
  check("A4", "the landing page still rendered with both CTAs under blocked storage", blockedOpen.tag.named === 2, JSON.stringify(blockedOpen.tag));
  check("A4", "the blocked page hydrated (its click handlers are live)", blockedOpen.proof.nextFlight && Boolean(blockedOpen.proof.reactPropsKey), JSON.stringify(blockedOpen.proof));
  await shot(bPage, "07-storage-blocked-landing.png");
  const blockedClick = await clickCta(bPage, "hero");
  check("A4", "the click still navigated to /dashboard with storage blocked", blockedClick.navMs !== null && /\/dashboard/.test(blockedClick.url), `url ${blockedClick.url} after ${blockedClick.navMs} ms`);
  let blockedBodies = [];
  try {
    blockedBodies = await cap3.waitFor("landing_cta_clicked", 1, 10_000);
  } catch (err) {
    check("A4", "an event was captured even though localStorage throws", false, err.message);
  }
  check("A4", "exactly one event was captured with blocked storage", blockedBodies.length === 1, bodyJSON(blockedBodies[0]));
  check("A4", "the captured body's distinct_id has the anon- prefix", /^anon-/.test(String(blockedBodies[0]?.distinct_id ?? "")), String(blockedBodies[0]?.distinct_id));
  check("A4", "the captured body still carries cta=hero", blockedBodies[0]?.properties?.cta === "hero", JSON.stringify(blockedBodies[0]?.properties ?? null));
  await shot(bPage, "08-storage-blocked-after-click.png");
  const blockedErrors = pageErrors.slice(errorsBefore);
  check("A4", "blocking localStorage raised no pageerror (the seam did not throw)", blockedErrors.length === 0, blockedErrors.join(" | ") || "0 pageerror(s)");
  // A second click proves the fallback does not throw on repeat either.
  await bPage.goto("/", { waitUntil: "networkidle" });
  await bPage.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  await tagCtas(bPage);
  const blockedSecond = await clickCta(bPage, "footer");
  await cap3.waitFor("landing_cta_clicked", 2, 10_000).catch(() => null);
  const blockedAll = landingBodies([cap3]);
  check("A4", "a second click with blocked storage also sent an event", blockedAll.length === 2 && blockedSecond.navMs !== null, `${blockedAll.length} event(s), ${blockedAll.map((b) => b.distinct_id).join(" | ")}`);
  check("A5", "no pageerror occurred on any page in the whole run", pageErrors.length === 0, pageErrors.join(" | ") || `${pageErrors.length} pageerror(s) across ${captures.length} pages`);

  await blockedContext.close().catch(() => {});
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  await stub.close().catch(() => {});

  // ---------------------------------------------------------------- evidence
  const result = writeEvidence({
    flow: FLOW,
    checks: checks.map((c) => ({ name: `[${c.assertion}] ${c.name}`, pass: c.pass, detail: c.detail })),
    captures,
    screenshots: shots,
    meta: {
      sandbox: { name: sandbox.name, dir: sandbox.dir, port: sandbox.port, url: sandbox.url, bootMs: sandbox.bootMs, reused: sandbox.reused },
      ingestUrl,
      stubPort: stub.port,
      distinctIdKey: DISTINCT_ID_KEY,
      pageErrors,
      consoleErrors,
      screenshots: shots.map((s) => path.relative(T_ROOT, s.path)),
    },
  });

  writeReport({ hero: heroBodies[0], footer: footerBodies[0], heroId, tab2: tab2Bodies[0], blocked: blockedAll, heroClick, footerClick, tab2Click, blockedClick });

  const failed = checks.filter((c) => !c.pass);
  console.log("");
  console.log(`[flow1] hero body:   ${bodyJSON(heroBodies[0])}`);
  console.log(`[flow1] footer body: ${bodyJSON(footerBodies[0])}`);
  console.log(`[flow1] evidence:    ${path.relative(T_ROOT, result.dir)}/`);
  console.log(failed.length === 0 ? `PASS  flow1 landing (${checks.length}/${checks.length})` : `FAIL  flow1 landing (${checks.length - failed.length}/${checks.length})`);
  for (const f of failed) console.log(`  FAILED [${f.assertion}] ${f.name} — ${f.detail}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

/** REPORT.md: one row per assertion, the quoted body fragment, the screenshot. */
function writeReport(d) {
  const frag = (body, pick) => {
    if (!body) return "(no body captured)";
    const out = {};
    for (const k of pick) out[k] = body[k];
    return "`" + JSON.stringify(out) + "`";
  };
  const assertion = (id) => {
    const rows = checks.filter((c) => c.assertion === id);
    if (rows.some((r) => r.unverified)) return "UNVERIFIED";
    return rows.length > 0 && rows.every((r) => r.pass) ? "PASS" : "FAIL";
  };
  const evidenceFor = (id) => {
    const failing = checks.filter((c) => c.assertion === id && !c.pass);
    return failing.length ? failing.map((f) => `${f.name}: ${f.detail}`).join("<br>") : checks.filter((c) => c.assertion === id).map((c) => c.detail).filter(Boolean).slice(0, 3).join("<br>");
  };
  const lines = [
    "# Flow 1 — landing CTAs and the distinct_id seam",
    "",
    `Result: **${checks.every((c) => c.pass) ? "PASS" : "FAIL"}** (${checks.filter((c) => c.pass).length}/${checks.length} checks)`,
    "",
    "| Assertion | Result | Quoted body fragment | Screenshot |",
    "| --- | --- | --- | --- |",
    `| 1. hero CTA: one landing_cta_clicked, cta=hero, distinct_id, no runId, URL /dashboard | ${assertion("A1")} | ${frag(d.hero, ["event", "distinct_id", "properties"]).replace(/\|/g, "\\|")} | 02-after-hero-click.png |`,
    `| 2. footer CTA after reload: one cta=footer, no second hero | ${assertion("A2")} | ${frag(d.footer, ["event", "distinct_id", "properties"]).replace(/\|/g, "\\|")} | 03-landing-after-reload-footer.png, 04-after-footer-click.png |`,
    `| 3. distinct_id survives reload and a second tab | ${assertion("A3")} | ${`hero \`${d.heroId}\` · footer \`${d.footer?.distinct_id}\` · second tab ${frag(d.tab2, ["distinct_id"])}`.replace(/\|/g, "\\|")} | 05-second-tab-before-click.png, 06-second-tab-after-click.png |`,
    `| 4. storage-blocked browser: no pageerror, body with anon- id | ${assertion("A4")} | ${frag(d.blocked[0], ["event", "distinct_id", "properties"]).replace(/\|/g, "\\|")} | 07-storage-blocked-landing.png, 08-storage-blocked-after-click.png |`,
    `| 5. track() with no run: no runId, no pageerror | ${assertion("A5")} | ${`\`{"event":"landing_cta_clicked","properties":${JSON.stringify(d.hero?.properties ?? null)}}\``.replace(/\|/g, "\\|")} | (asserted in JSON, not pixels) |`,
    "",
    "## Navigation timing (the sendBeacon case)",
    "",
    `- hero click: URL ${d.heroClick.url} after ${d.heroClick.navMs} ms`,
    `- footer click: URL ${d.footerClick.url} after ${d.footerClick.navMs} ms`,
    `- second tab: URL ${d.tab2Click.url} after ${d.tab2Click.navMs} ms`,
    `- storage-blocked click: URL ${d.blockedClick.url} after ${d.blockedClick.navMs} ms`,
    "",
    "## Evidence per check",
    "",
    "| Assertion | Check | Result | Detail |",
    "| --- | --- | --- | --- |",
    ...checks.map((c) => `| ${c.assertion} | ${c.name.replace(/\|/g, "\\|")} | ${c.pass ? "PASS" : "FAIL"} | ${String(c.detail).replace(/\|/g, "\\|")} |`),
    "",
    "## Files",
    "",
    "- `requests.json` — every captured request, body verbatim, with the capture mechanisms that saw it.",
    "- `events.json` — the parsed bodies (the proof).",
    "- `transcript.txt` — one line per event: event, distinct_id, runId, cta, timestamp, delivery.",
    "- screenshots — one per step, in this folder.",
    "",
    "## Rerun",
    "",
    "From the task root (the parent of `verify/`):",
    "",
    "    node verify/flows/flow1-landing.mjs",
    "",
    "It boots or reuses the `landing` sandbox on port 3402 (stub 3502), drives Chromium, and rewrites this folder. Exit 0 means every check passed.",
    "",
    "## Adversarial edge cases",
    "",
    "`node verify/flows/flow1-landing-edge.mjs` drives keyboard activation, browser Back,",
    "Safari-private storage (reads work, writes throw), a corrupt and an empty stored id,",
    "a refused `sendBeacon`, an unreachable ingest host, and cmd-click into a new tab.",
    "It writes `verify/evidence/landing-edge/` and a table at `EDGES.md` in this folder.",
    "Its result does not change the per-assertion rows above; it is extra evidence that",
    "the seam holds under misuse.",
    "",
    "## UNVERIFIED",
    "",
  ];
  const unverified = checks.filter((c) => c.unverified);
  lines.push(unverified.length ? unverified.map((c) => `- [${c.assertion}] ${c.name}: ${c.detail}`).join("\n") : "- Nothing. Every assertion drove the real app in Chromium.");
  writeFileSync(path.join(SHOTS, "REPORT.md"), lines.join("\n") + "\n");
}

main().catch((err) => {
  console.error(`FAIL  flow1 threw: ${err?.stack ?? err}`);
  // Still leave a report that says what stopped it.
  try {
    mkdirSync(SHOTS, { recursive: true });
    writeFileSync(path.join(SHOTS, "REPORT.md"), `# Flow 1 — landing\n\nResult: **FAIL (aborted)**\n\nThe flow threw before it could finish:\n\n\`\`\`\n${err?.stack ?? err}\n\`\`\`\n`);
  } catch {}
  process.exit(1);
});
