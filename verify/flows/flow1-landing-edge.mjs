/**
 * Flow 1, adversarial half. Everything here is a thing a real visitor does or
 * a real browser does to the analytics seam:
 *
 *   E1  keyboard activation (focus the CTA, press Enter) still records the event
 *   E2  negative control: the header "Dashboard" link and the "See how it works"
 *       anchor record NO landing event, so "exactly one" is meaningful
 *   E3  browser Back returns to the landing page and a click there records one
 *       more event with the same id
 *   E4  Safari-private-mode storage (getItem works, setItem throws QuotaExceeded)
 *       still sends a body with an anon- id and raises no pageerror
 *   E5  a corrupt (whitespace) stored id is not repaired: report what is sent
 *   E6  an empty stored id is treated as absent and replaced with a fresh id
 *   E7  navigator.sendBeacon returning false falls back to fetch(keepalive) and
 *       the event is still captured
 *   E8  an unreachable ingest host does not stop the navigation and throws nothing
 *   E9  cmd-click (open in new tab), when the browser performs it
 *
 * Each check states the mechanism it used. A case the browser would not perform
 * is reported UNVERIFIED with the reason, never as a pass.
 *
 * Run from the task root:  node verify/flows/flow1-landing-edge.mjs
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture, CAPTURE_GLOB } from "../harness/capture.mjs";
import { writeEvidence } from "../harness/evidence.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const FLOW = "landing-edge";
const LANDING_EVIDENCE = path.join(EVIDENCE, "landing");
const SHOTS = path.join(EVIDENCE, FLOW);
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));
const KEY = "kynd.analytics.distinct_id";
const CTA_TEXT = "Create your first persona";

const checks = [];
function check(id, name, pass, detail = "") {
  checks.push({ id, name, pass: Boolean(pass), detail: String(detail ?? "") });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? ` — ${detail}` : ""}`);
}
function unverified(id, name, reason) {
  checks.push({ id, name, pass: false, unverified: true, detail: String(reason) });
  console.log(`UNVERIFIED  ${id}  ${name} — ${reason}`);
}

const shots = [];
async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file }).catch(() => {});
  shots.push({ name: name.replace(/\.png$/, ""), path: file });
}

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
    const root = named[0]?.closest("section")?.parentElement ?? document.body;
    return {
      named: named.length,
      hydrated: "__next_f" in window && Boolean(Object.keys(root).find((k) => k.startsWith("__react"))),
    };
  }, CTA_TEXT);
}

async function open(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  return tagCtas(page);
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const stub = await createStub({ port: stubPortForName("landing") });
  const sandbox = await createSandbox({ name: "landing", posthogKey: "phc_test", stub });
  const ingestUrl = `http://127.0.0.1:${stub.port}/i/v0/e/`;
  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const captures = [];
  const pageErrors = [];
  const listener = (label) => (page) => {
    page.on("pageerror", (e) => pageErrors.push(`[${label}] ${e.message}`));
  };
  console.log(`[edge] sandbox ${sandbox.url} (${sandbox.reused ? "reused" : "fresh"})`);

  // -------------------------------------------------- E1 keyboard, E2 control, E3 back
  const ctx = await browser.newContext({ baseURL: sandbox.url });
  const page = await ctx.newPage();
  listener("main")(page);
  const cap = attachCapture(page);
  captures.push(cap);
  const landed = await open(page);
  check("E0", "the edge run's landing page is hydrated with both CTAs", landed.named === 2 && landed.hydrated, JSON.stringify(landed));

  // E2 first, while nothing has been clicked: the negative controls.
  const eventsBefore = cap.count("landing_cta_clicked");
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    page.locator('header a[href="/dashboard"]').click(),
  ]);
  await page.waitForTimeout(1500);
  check("E2", "the header Dashboard link sent no landing event", cap.count("landing_cta_clicked") === eventsBefore, `${cap.count("landing_cta_clicked")} event(s), header click was not a CTA`);
  await page.goBack({ waitUntil: "networkidle" }).catch(() => null);
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  await tagCtas(page);
  await page.locator('a[href="#how-it-works"]').first().click();
  await page.waitForTimeout(1500);
  check("E2", "the See how it works anchor sent no landing event", cap.count("landing_cta_clicked") === eventsBefore, `${cap.count("landing_cta_clicked")} event(s)`);
  await shot(page, "01-anchor-jump.png");

  // E1: keyboard activation, the accessibility path.
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  await tagCtas(page);
  const hero = page.locator('[data-flow1="hero"]');
  await hero.focus();
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-flow1"));
  const navByEnter = page.waitForURL(/\/dashboard/, { timeout: 30_000 }).then(() => true).catch(() => false);
  await page.keyboard.press("Enter");
  const entered = await navByEnter;
  await cap.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const kb = cap.bodiesFor("landing_cta_clicked")[0];
  check("E1", "the hero CTA takes focus", focused === "hero", `activeElement data-flow1=${focused}`);
  check("E1", "Enter on the focused CTA navigated to /dashboard", entered, page.url());
  check("E1", "keyboard activation recorded exactly one landing_cta_clicked cta=hero", cap.count("landing_cta_clicked") === 1 && kb?.properties?.cta === "hero", JSON.stringify(kb?.properties ?? null));
  const keyboardId = kb?.distinct_id;
  check("E1", "the keyboard event carries a distinct_id", typeof keyboardId === "string" && keyboardId.length > 0, String(keyboardId));
  await shot(page, "02-after-keyboard-enter.png");

  // E3: browser Back to the landing page, then click again.
  await page.goBack({ waitUntil: "networkidle" });
  await page.waitForSelector(`text=${CTA_TEXT}`, { timeout: 30_000 });
  await tagCtas(page);
  const backURL = page.url();
  const navBack = page.waitForURL(/\/dashboard/, { timeout: 30_000 }).then(() => true).catch(() => false);
  await page.locator('[data-flow1="hero"]').click();
  const backNav = await navBack;
  await cap.waitFor("landing_cta_clicked", 2, 10_000).catch(() => null);
  const afterBack = cap.bodiesFor("landing_cta_clicked")[1];
  check("E3", "Back returned to the landing page, not an error", backURL === `${sandbox.url}/`, backURL);
  check("E3", "a click after Back navigated again", backNav, page.url());
  check("E3", "a click after Back recorded one more event with the same id", cap.count("landing_cta_clicked") === 2 && afterBack?.distinct_id === keyboardId, `${cap.count("landing_cta_clicked")} event(s), id ${afterBack?.distinct_id} vs ${keyboardId}`);
  await shot(page, "03-after-back-and-click.png");
  const mainId = keyboardId;

  // -------------------------------------------------- E4 Safari-private storage
  const pCtx = await browser.newContext({ baseURL: sandbox.url });
  await pCtx.addInitScript(() => {
    // Private-mode shape: reads work (and return null), writes throw.
    Object.defineProperty(Storage.prototype, "setItem", {
      configurable: true,
      get() {
        return function () {
          throw new DOMException("QuotaExceededError: private browsing", "QuotaExceededError");
        };
      },
    });
  });
  const pPage = await pCtx.newPage();
  listener("private-mode")(pPage);
  const pCap = attachCapture(pPage);
  captures.push(pCap);
  const pLanded = await open(pPage);
  const readWorks = await pPage.evaluate((k) => {
    try {
      return { got: localStorage.getItem(k), readOk: true };
    } catch (e) {
      return { readOk: false, error: String(e) };
    }
  }, KEY);
  const writeThrows = await pPage.evaluate(() => {
    try {
      localStorage.setItem("probe", "1");
      return false;
    } catch (e) {
      return e.name;
    }
  });
  check("E4", "the context models private mode: getItem works, setItem throws", readWorks.readOk && writeThrows === "QuotaExceededError", JSON.stringify({ readWorks, writeThrows }));
  check("E4", "the page still rendered and hydrated with writes blocked", pLanded.named === 2 && pLanded.hydrated, JSON.stringify(pLanded));
  await shot(pPage, "04-private-mode-landing.png");
  const errMark = pageErrors.length;
  await Promise.all([
    pPage.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    pPage.locator('[data-flow1="hero"]').click(),
  ]);
  await pCap.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const pBody = pCap.bodiesFor("landing_cta_clicked")[0];
  check("E4", "the private-mode click navigated to /dashboard", /\/dashboard/.test(pPage.url()), pPage.url());
  check("E4", "the private-mode click sent a body with an anon- distinct_id", /^anon-/.test(String(pBody?.distinct_id ?? "")), String(pBody?.distinct_id));
  check("E4", "the private-mode click raised no pageerror", pageErrors.length === errMark, pageErrors.slice(errMark).join(" | ") || "0 pageerror(s)");
  await shot(pPage, "05-private-mode-after-click.png");
  await pCtx.close().catch(() => {});

  // -------------------------------------------------- E5 corrupt id, E6 empty id
  const cCtx = await browser.newContext({ baseURL: sandbox.url });
  await cCtx.addInitScript((k) => {
    try {
      localStorage.setItem(k, "   ");
    } catch {}
  }, KEY);
  const cPage = await cCtx.newPage();
  listener("corrupt-id")(cPage);
  const cCap = attachCapture(cPage);
  captures.push(cCap);
  const cLanded = await open(cPage);
  await shot(cPage, "06-corrupt-id-landing.png");
  await Promise.all([
    cPage.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    cPage.locator('[data-flow1="hero"]').click(),
  ]);
  await cCap.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const cBody = cCap.bodiesFor("landing_cta_clicked")[0];
  check("E5", "a whitespace stored id is reused verbatim, not repaired", cBody?.distinct_id === "   ", JSON.stringify(cBody?.distinct_id ?? null));
  check("E5", "a corrupt stored id does not stop the click or throw", cLanded.hydrated && /\/dashboard/.test(cPage.url()) && pageErrors.filter((e) => e.startsWith("[corrupt-id]")).length === 0, `${cPage.url()}, ${pageErrors.filter((e) => e.startsWith("[corrupt-id]")).join(" | ") || "0 pageerror(s)"}`);
  await cCtx.close().catch(() => {});

  const eCtx = await browser.newContext({ baseURL: sandbox.url });
  await eCtx.addInitScript((k) => {
    try {
      localStorage.setItem(k, "");
    } catch {}
  }, KEY);
  const ePage = await eCtx.newPage();
  listener("empty-id")(ePage);
  const eCap = attachCapture(ePage);
  captures.push(eCap);
  await open(ePage);
  const beforeEmpty = await ePage.evaluate((k) => localStorage.getItem(k), KEY);
  await Promise.all([
    ePage.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    ePage.locator('[data-flow1="hero"]').click(),
  ]);
  await eCap.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const eBody = eCap.bodiesFor("landing_cta_clicked")[0];
  const afterEmpty = await ePage.evaluate((k) => localStorage.getItem(k), KEY);
  check("E6", "an empty stored id is treated as absent and replaced", typeof eBody?.distinct_id === "string" && eBody.distinct_id.trim().length > 0 && eBody.distinct_id === afterEmpty, `before ${JSON.stringify(beforeEmpty)}, body ${eBody?.distinct_id}, stored ${afterEmpty}`);
  await eCtx.close().catch(() => {});

  // -------------------------------------------------- E7 sendBeacon refuses
  const bCtx = await browser.newContext({ baseURL: sandbox.url });
  await bCtx.addInitScript(() => {
    navigator.sendBeacon = () => false;
    window.__beaconCalls = 0;
    window.__fetchCalls = 0;
    const realFetch = window.fetch.bind(window);
    window.fetch = (...args) => {
      window.__fetchCalls += 1;
      return realFetch(...args);
    };
  });
  const bPage = await bCtx.newPage();
  listener("beacon-refused")(bPage);
  const bCap = attachCapture(bPage);
  captures.push(bCap);
  const bLanded = await open(bPage);
  const shim = await bPage.evaluate(() => ({ beacon: navigator.sendBeacon("data:text/plain,x"), isShim: String(navigator.sendBeacon).includes("() => false") }));
  await Promise.all([
    bPage.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    bPage.locator('[data-flow1="hero"]').click(),
  ]);
  await bCap.waitFor("landing_cta_clicked", 1, 10_000).catch(() => null);
  const bBody = bCap.bodiesFor("landing_cta_clicked")[0];
  check("E7", "the shim makes navigator.sendBeacon return false", shim.beacon === false && bLanded.named === 2, JSON.stringify(shim));
  check("E7", "with a refused beacon the fetch(keepalive) fallback still delivered the body", bBody?.properties?.cta === "hero" && typeof bBody?.distinct_id === "string", JSON.stringify({ cta: bBody?.properties?.cta, id: bBody?.distinct_id, sources: bBody?._sources }));
  await shot(bPage, "07-beacon-refused-after-click.png");
  await bCtx.close().catch(() => {});

  // -------------------------------------------------- E8 ingest unreachable
  const oCtx = await browser.newContext({ baseURL: sandbox.url });
  const oPage = await oCtx.newPage();
  listener("ingest-down")(oPage);
  const oCap = attachCapture(oPage, { fulfill: false });
  captures.push(oCap);
  let aborted = 0;
  await oPage.route(CAPTURE_GLOB, async (route) => {
    aborted += 1;
    await route.abort("connectionrefused").catch(() => {});
  });
  const oLanded = await open(oPage);
  await Promise.all([
    oPage.waitForURL(/\/dashboard/, { timeout: 30_000 }).catch(() => null),
    oPage.locator('[data-flow1="hero"]').click(),
  ]);
  await oPage.waitForTimeout(1500);
  check("E8", "the ingest request was actually refused", aborted > 0, `${aborted} aborted request(s)`);
  check("E8", "an unreachable ingest host does not stop the navigation", /\/dashboard/.test(oPage.url()), oPage.url());
  check("E8", "an unreachable ingest host raises no pageerror", pageErrors.filter((e) => e.startsWith("[ingest-down]")).length === 0, pageErrors.filter((e) => e.startsWith("[ingest-down]")).join(" | ") || "0 pageerror(s)");
  check("E8", "the request still carried the landing body before it failed", oCap.bodiesFor("landing_cta_clicked")[0]?.properties?.cta === "hero", JSON.stringify(oCap.bodiesFor("landing_cta_clicked")[0]?.properties ?? null));
  await shot(oPage, "08-ingest-refused-after-click.png");
  await oCtx.close().catch(() => {});

  // -------------------------------------------------- E9 cmd-click new tab
  const nCtx = await browser.newContext({ baseURL: sandbox.url });
  const nPage = await nCtx.newPage();
  listener("cmd-click")(nPage);
  const nCap = attachCapture(nPage);
  captures.push(nCap);
  const nLanded = await open(nPage);
  const popupP = nCtx.waitForEvent("page", { timeout: 10_000 }).catch(() => null);
  await nPage.locator('[data-flow1="hero"]').click({ modifiers: ["Meta"] }).catch(() => null);
  const popup = await popupP;
  let popupUrl = null;
  if (popup) {
    popupUrl = await popup
      .waitForURL(/\/dashboard/, { timeout: 15_000 })
      .then(() => popup.url())
      .catch(() => popup.url());
    await popup.waitForLoadState("domcontentloaded").catch(() => {});
    const popupCap = attachCapture(popup);
    captures.push(popupCap);
    await nCap.waitFor("landing_cta_clicked", 1, 8000).catch(() => null);
    const nBody = nCap.bodiesFor("landing_cta_clicked")[0];
    check("E9", "the original tab stayed on the landing page", nPage.url() === `${sandbox.url}/`, nPage.url());
    check("E9", "cmd-click recorded exactly one landing_cta_clicked on the original tab", nCap.count("landing_cta_clicked") === 1 && nBody?.properties?.cta === "hero", JSON.stringify(nBody?.properties ?? null));
    check("E9", "the cmd-click event carries the same distinct_id the original tab holds", nBody?.distinct_id === (await nPage.evaluate((k) => localStorage.getItem(k), KEY)), String(nBody?.distinct_id));
    if (/\/dashboard/.test(popupUrl ?? "")) {
      check("E9", "the new tab loaded /dashboard", true, popupUrl);
    } else {
      unverified("E9", "the new tab loaded /dashboard", `Playwright created the tab but it stayed at ${popupUrl}; the browser, not the app, decides a Meta-modified Link navigation, so this case is not evidence either way`);
    }
    await shot(nPage, "09-cmd-click-original-tab.png");
    await popup.close().catch(() => {});
  } else {
    unverified("E9", "cmd-click (open in new tab)", `Chromium under Playwright did not create a tab for a Meta-modified click; original tab stayed on ${nPage.url()}`);
  }
  await nCtx.close().catch(() => {});

  await ctx.close().catch(() => {});
  await browser.close().catch(() => {});
  await stub.close().catch(() => {});

  const result = writeEvidence({
    flow: FLOW,
    checks: checks.map((c) => ({ name: `[${c.id}] ${c.name}`, pass: c.pass, detail: c.detail })),
    captures,
    screenshots: shots,
    meta: {
      sandbox: { name: sandbox.name, url: sandbox.url, port: sandbox.port, reused: sandbox.reused },
      ingestUrl,
      pageErrors,
      screenshots: shots.map((s) => path.relative(T_ROOT, s.path)),
    },
  });

  // A human-readable note beside the required evidence folder, so the flow-1
  // report and its adversarial half stay one story. writeEvidence never writes
  // this name, so it survives a rerun of either flow.
  const edgeLines = [
    "# Flow 1 — adversarial edge cases",
    "",
    `Result: **${checks.every((c) => c.pass) ? "PASS" : "FAIL"}** (${checks.filter((c) => c.pass).length}/${checks.length} checks; ${checks.filter((c) => c.unverified).length} UNVERIFIED)`,
    "",
    "Driven by `node verify/flows/flow1-landing-edge.mjs` against the same `landing` sandbox (port 3402).",
    "Bodies and requests for this run: `verify/evidence/landing-edge/`. Screenshots: that folder, `01`-`09`.",
    "",
    "| Case | Result | Detail |",
    "| --- | --- | --- |",
    ...checks.map((c) => `| ${c.id} ${c.name.replace(/\|/g, "\\|")} | ${c.unverified ? "UNVERIFIED" : c.pass ? "PASS" : "FAIL"} | ${String(c.detail).replace(/\|/g, "\\|")} |`),
    "",
    "## Observations worth a product decision (not assertion failures)",
    "",
  ];
  const obs = [];
  const e5 = checks.find((c) => c.id === "E5" && c.name.includes("whitespace"));
  if (e5?.pass) obs.push("- A stored `kynd.analytics.distinct_id` of `\"   \"` is reused verbatim, so a corrupt entry produces a body whose `distinct_id` is three spaces. The adapter checks truthiness, not shape. It does not throw, and it does not repair. If a PostHog project ever receives this, the person is un-joinable.");
  else obs.push("- The whitespace-id case did not behave as predicted; see the table.");
  const e8 = checks.find((c) => c.id === "E8" && c.name.includes("before it failed"));
  if (e8?.pass) obs.push("- With the ingest host refusing the connection, the navigation still completes and nothing is thrown; the event is simply lost. That is the documented best-effort behaviour, and it means a silently dead collector looks identical to a working one from the browser.");
  edgeLines.push(obs.join("\n"));
  const unv = checks.filter((c) => c.unverified);
  edgeLines.push("", "## UNVERIFIED", "", unv.length ? unv.map((c) => `- ${c.id} ${c.name}: ${c.detail}`).join("\n") : "- Nothing.");
  mkdirSync(LANDING_EVIDENCE, { recursive: true });
  writeFileSync(path.join(LANDING_EVIDENCE, "EDGES.md"), edgeLines.join("\n") + "\n");

  const failed = checks.filter((c) => !c.pass && !c.unverified);
  console.log("");
  console.log(`[edge] evidence: ${path.relative(T_ROOT, result.dir)}/ and ${path.relative(T_ROOT, path.join(LANDING_EVIDENCE, "EDGES.md"))}`);
  console.log(failed.length === 0 ? `PASS  flow1 landing edges (${checks.length - checks.filter((c) => c.unverified).length}/${checks.length - checks.filter((c) => c.unverified).length} driven checks, ${checks.filter((c) => c.unverified).length} unverified)` : `FAIL  flow1 landing edges (${checks.length - failed.length - checks.filter((c) => c.unverified).length}/${checks.length})`);
  for (const f of checks.filter((c) => !c.pass)) console.log(`  ${f.unverified ? "UNVERIFIED" : "FAILED"} [${f.id}] ${f.name} — ${f.detail}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`FAIL  flow1 edges threw: ${err?.stack ?? err}`);
  process.exit(1);
});
