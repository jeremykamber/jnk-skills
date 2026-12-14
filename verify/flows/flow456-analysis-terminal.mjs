/**
 * Flows 4, 5, 6 (plus 7 adversarial, plus a deliberate break) on the ANALYSIS
 * surface of the Kynd dashboard.
 *
 * Everything drives the REAL UI in Chromium against a scripted VPS stub. No
 * product code is imported and no store is poked by name: a run starts from a
 * click on "Run Analysis", and every outcome is read back from the persisted
 * analysis record in IndexedDB plus the funnel events the page really sent to
 * the capture endpoint.
 *
 * Run from the task root:  node verify/flows/flow456-analysis-terminal.mjs
 * Writes verify/evidence/analysis-terminal/ and exits 0 only when every
 * required assertion PASSes. A check whose label starts "FYI" records a fact
 * that is not part of the acceptance.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture, watchHydration } from "../harness/capture.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const FLOW = "analysis-terminal";
const OUT = path.join(EVIDENCE, FLOW);
const SHOTS = path.join(OUT, "screens");
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));

const CHECKS = [];
function check(label, pass, detail) {
  CHECKS.push({ label, pass: Boolean(pass), fyi: label.indexOf("FYI") === 0, detail: String(detail == null ? "" : detail) });
  console.log((pass ? "PASS  " : "FAIL  ") + label + (detail ? " -- " + detail : ""));
  return Boolean(pass);
}

const PASTED = [
  "Kynd verification fixture: a short feature brief.",
  "The dashboard turns an artifact into simulated persona responses.",
  "This text is pasted so the run needs no artifact fetch.",
].join(" ");

function personaResponse(overrides) {
  return Object.assign({
    id: "resp-1",
    rawAnalysis: "I read the brief and followed it.",
    overview: "A clear enough brief.",
    customerJourney: [
      { stage: "interpretation", description: "I read the headline.", sentiment: "neutral", outcome: "succeeded" },
      { stage: "understanding", description: "The value is clear.", sentiment: "positive", outcome: "succeeded" },
      { stage: "belief", description: "The claim needs proof.", sentiment: "neutral", outcome: "succeeded" },
      { stage: "motivation", description: "I would try it.", sentiment: "positive", outcome: "succeeded" },
      { stage: "action", description: "I would sign up.", sentiment: "positive", outcome: "succeeded" },
    ],
    researchQuestionAnswer: "I would try it.",
    majorFindings: [],
    pointsOfFriction: [],
    unansweredQuestions: [],
    personaProfile: {
      name: "Stub Persona",
      occupation: "Marketing lead",
      bigFive: { conscientiousness: 72, neuroticism: 38, openness: 64, extraversion: 51, agreeableness: 66 },
      values: ["clarity"],
      fears: ["wasted budget"],
      communicationStyle: "direct",
      decisionStyle: "data-driven",
      decisionRole: "economic_buyer",
    },
    verdict: "trial",
    decisiveReason: "The brief is clear but unproven.",
  }, overrides || {});
}

function synthesis() {
  return {
    overview: "Two personas read the brief.",
    researchQuestionAnswer: "They would try it.",
    topFindings: [],
    disagreements: [],
    biggestFrictions: [],
    completedCount: 2,
    failedCount: 0,
    totalPersonaCount: 2,
    verdicts: { adopt: 0, trial: 2, reject: 0, undecided: 0 },
  };
}

const resultBody = (analyses, extra) => Object.assign({
  found: true,
  analyses: analyses,
  synthesis: synthesis(),
  artifactProfile: null,
  completedAt: new Date().toISOString(),
}, extra || {});

/** The persisted analysis list, straight out of the page's IndexedDB. */
async function readAnalyses(page) {
  return page.evaluate(async () => {
    const raw = await new Promise((resolve) => {
      const req = indexedDB.open("keyval-store");
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const g = req.result.transaction("keyval", "readonly").objectStore("keyval").get("analysis-storage");
          g.onerror = () => resolve(null);
          g.onsuccess = () => resolve(g.result || null);
        } catch (e) { resolve(null); }
      };
    });
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      const list = (parsed && parsed.state && parsed.state.analyses) || [];
      return list.map((a) => ({ id: a.id, status: a.status, error: a.error || null, responses: (a.responses || []).length }));
    } catch (e) { return []; }
  });
}

/** Screenshot, and record the visible text that was on screen when it was taken. */
async function snap(page, file, shots) {
  await page.screenshot({ path: file });
  shots.push(file);
  const text = await page.evaluate(() => document.body.innerText.replace(/\n{2,}/g, "\n"));
  writeFileSync(file.replace(/\.png$/, ".txt"), text + "\n");
  return text;
}

async function recordFor(page, id) {
  const list = await readAnalyses(page);
  return list.find((a) => a.id === id) || null;
}

async function waitStatus(page, id, want, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 45000);
  let last = null;
  while (Date.now() < deadline) {
    last = await recordFor(page, id);
    if (last && want.indexOf(last.status) !== -1) return last;
    await page.waitForTimeout(500);
  }
  return last;
}

/** Start one run through the form and return its client-minted runId. */
async function startRun(page, base, tag) {
  const before = (await readAnalyses(page)).map((a) => a.id);
  await page.goto(base + "/dashboard/analyses?new=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Text" }).click();
  await page.locator("#artifact-text").fill(PASTED);
  await page.getByRole("button", { name: "Run Analysis" }).click();
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const list = await readAnalyses(page);
    const fresh = list.find((a) => before.indexOf(a.id) === -1);
    if (fresh) { console.log("[" + tag + "] runId " + fresh.id); return fresh.id; }
    await page.waitForTimeout(200);
  }
  throw new Error(tag + ": no analysis record appeared after clicking Run Analysis");
}

const forRun = (bodies, id) => bodies.filter((b) => b.properties && b.properties.runId === id);

async function main() {
  mkdirSync(SHOTS, { recursive: true });

  // A fresh stub on an OS-assigned port per run. The sandbox directory is
  // reused, so the app on 3404 survives and only .env is rewritten to point at
  // this run's stub: no script left over from an earlier run can be mistaken
  // for this one's answers.
  const stub = await createStub({ port: 0 });
  const sandbox = await createSandbox({ name: "cancel24", posthogKey: "phc_test", stub });
  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const captures = [];
  const shots = [];
  const runs = {};
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
    const hydration = watchHydration(page);
    const cap = attachCapture(page);
    captures.push(cap);

    // A persona batch is the precondition of every run. Use the product's own button.
    await page.goto(sandbox.url + "/dashboard", { waitUntil: "domcontentloaded" });
    const demo = page.getByRole("button", { name: "Load Demo Persona Batch" });
    await demo.waitFor({ state: "visible", timeout: 90000 });
    await demo.click();
    await page.waitForTimeout(800);
    const batchReady = await page.getByText("B2B SaaS Founders", { exact: false }).count();
    check("boot: the page hydrated and the demo batch loaded", hydration.list.length === 0 && batchReady > 0,
      "blocked=" + (hydration.list.slice(0, 3).join(" | ") || "none") + "; batch text nodes=" + batchReady);
    await page.goto(sandbox.url + "/dashboard/analyses", { waitUntil: "domcontentloaded" });

    // ------------------------------------------------------------- 4 COMPLETED
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 1 } }]);
    stub.setQueue("analyze-result", [resultBody([personaResponse(), personaResponse({ id: "resp-2", verdict: "reject" })])]);

    const id4 = await startRun(page, sandbox.url, "4-completed");
    const rec4 = await waitStatus(page, id4, ["COMPLETED", "ERROR", "CANCELLED"], 45000);
    await page.waitForTimeout(1500);

    const s4 = forRun(cap.bodiesFor("run_started"), id4);
    const c4 = forRun(cap.bodiesFor("run_completed"), id4);
    const f4 = forRun(cap.bodiesFor("run_failed"), id4);
    runs.completed = { runId: id4, record: rec4, run_started: s4, run_completed: c4, run_failed: f4 };

    check("4. exactly one run_started", s4.length === 1, s4.length + " body(ies)");
    check("4. exactly one run_completed", c4.length === 1, c4.length + " body(ies)");
    check("4. zero run_failed", f4.length === 0, f4.length + " body(ies)");
    check("4. run_completed.properties.source is analysis", Boolean(c4[0] && c4[0].properties && c4[0].properties.source === "analysis"),
      JSON.stringify(c4[0] && c4[0].properties ? c4[0].properties : null));
    check("4. run_completed.runId EQUALS run_started.runId",
      Boolean(s4[0] && c4[0]) && s4[0].properties.runId === c4[0].properties.runId,
      (s4[0] ? s4[0].properties.runId : "-") + " vs " + (c4[0] ? c4[0].properties.runId : "-"));
    check("4. the record ends COMPLETED", Boolean(rec4) && rec4.status === "COMPLETED", "status " + (rec4 ? rec4.status : "missing"));

    await page.goto(sandbox.url + "/dashboard/analyses", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
    const chip = page.getByText("Completed", { exact: true }).first();
    const chipOk = await chip.waitFor({ state: "visible", timeout: 20000 }).then(() => true).catch(() => false);
    check("4. the dashboard shows the run as Completed", chipOk, chipOk ? "status chip 'Completed' visible" : "no Completed chip");
    const text4list = await snap(page, path.join(SHOTS, "4-completed-list.png"), shots);
    check("4. the visible list text says Completed", /Completed/.test(text4list), (text4list.match(/Completed/g) || []).length + " occurrence(s) of Completed on screen");

    await page.goto(sandbox.url + "/dashboard/analyses/" + id4, { waitUntil: "domcontentloaded" });
    const cardOk = await page.getByText("Stub Persona").first().waitFor({ state: "visible", timeout: 20000 }).then(() => true).catch(() => false);
    check("4. the completed run's detail page rendered the responses", cardOk, cardOk ? "persona card visible" : "no persona card");
    const text4detail = await snap(page, path.join(SHOTS, "4-completed-detail.png"), shots);
    check("4. the visible detail text names the persona", /Stub Persona/.test(text4detail), "Stub Persona on screen");

    // ----------------------------------------------------------------- 5 ERROR
    // Forcing method: analyze-result answers found:true WITH an `error` field.
    // That is the shape the VPS returns when its pipeline died server-side, and
    // it is the branch useAnalysisFlow turns into markError. Chosen over an HTTP
    // 500 on `analyze`, which throws in runRemote and is caught by the outer
    // catch: that would prove only transport failure, never the polling branch a
    // user hits after a server restart or a failed pipeline.
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 0 } }]);
    stub.setQueue("analyze-result", [{ found: true, analyses: [], error: "stub pipeline failed on purpose", completedAt: new Date().toISOString() }]);

    const id5 = await startRun(page, sandbox.url, "5-error");
    const rec5 = await waitStatus(page, id5, ["COMPLETED", "ERROR", "CANCELLED"], 45000);
    await page.waitForTimeout(1500);

    const s5 = forRun(cap.bodiesFor("run_started"), id5);
    const c5 = forRun(cap.bodiesFor("run_completed"), id5);
    const f5 = forRun(cap.bodiesFor("run_failed"), id5);
    runs.error = { runId: id5, record: rec5, run_started: s5, run_completed: c5, run_failed: f5 };

    check("5. exactly one run_started", s5.length === 1, s5.length + " body(ies)");
    check("5. exactly one run_failed", f5.length === 1, f5.length + " body(ies)");
    check("5. ZERO run_completed", c5.length === 0, c5.length + " body(ies)");
    check("5. run_failed.properties.source is analysis", Boolean(f5[0] && f5[0].properties && f5[0].properties.source === "analysis"),
      JSON.stringify(f5[0] && f5[0].properties ? f5[0].properties : null));
    check("5. run_failed.runId EQUALS run_started.runId",
      Boolean(s5[0] && f5[0]) && s5[0].properties.runId === f5[0].properties.runId,
      (s5[0] ? s5[0].properties.runId : "-") + " vs " + (f5[0] ? f5[0].properties.runId : "-"));
    check("5. the record ends ERROR", Boolean(rec5) && rec5.status === "ERROR", "status " + (rec5 ? rec5.status : "missing"));
    check("5. run_failed carries the stub reason", Boolean(f5[0] && f5[0].properties && String(f5[0].properties.reason).indexOf("stub pipeline failed") !== -1),
      f5[0] ? String(f5[0].properties.reason) : "no body");

    await page.goto(sandbox.url + "/dashboard/analyses/" + id5, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const errShown = await page.getByText("stub pipeline failed on purpose").first().waitFor({ state: "visible", timeout: 15000 }).then(() => true).catch(() => false);
    check("5. the detail page tells the user why it failed", errShown, errShown ? "error text rendered" : "no error text on the detail page");
    const text5 = await snap(page, path.join(SHOTS, "5-error-detail.png"), shots);
    check("5. the visible detail text carries the failure reason", /stub pipeline failed on purpose/.test(text5), "reason visible on screen");

    // ------------------------------------------------------------- 6 CANCELLED
    // What a user does: start a run, watch it, decide to stop it. The product
    // must offer a control, that control must stop the work on the VPS (not
    // only in this tab), the record must end CANCELLED, and the run must get
    // NO run_completed and NO run_failed. Two runs, one cancelled from each
    // surface, so both surfaces are proven rather than assumed.
    stub.setQueue("requests", [{ success: true, message: "Request cancelled on the VPS." }]);
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 1 } }]);
    stub.setQueue("analyze-result", [{ found: false }]);

    // ---- run A: cancelled from the list page
    const id6 = await startRun(page, sandbox.url, "6-cancel");
    await page.goto(sandbox.url + "/dashboard/analyses", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);

    const scanControls = () => page.evaluate((src) => {
      const pat = new RegExp(src, "i");
      const nodes = Array.from(document.querySelectorAll("button, a, [role=button]"));
      return nodes.map((n) => (n.getAttribute("aria-label") || n.textContent || "").replace(/\s+/g, " ").trim())
        .filter((t) => t.length > 0 && pat.test(t));
    }, "cancel|stop|abort");
    const listControls = await scanControls();
    await snap(page, path.join(SHOTS, "6-cancel-list-control.png"), shots);

    // The run's own page is where a user looks first; prove it offers one too.
    await page.goto(sandbox.url + "/dashboard/analyses/" + id6, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const detailControls = await scanControls();
    await snap(page, path.join(SHOTS, "6-cancel-detail-control.png"), shots);

    // Back to the list and use the control a user would use.
    await page.goto(sandbox.url + "/dashboard/analyses", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const requestsBefore = stub.callsFor("requests").length;
    const cancelButton = page.getByRole("button", { name: /cancel/i }).first();
    const clicked = await cancelButton.click({ timeout: 10000 }).then(() => true).catch(() => false);
    const rec6Mid = await waitStatus(page, id6, ["CANCELLED"], 15000);
    const text6 = await snap(page, path.join(SHOTS, "6-cancel-after-control.png"), shots);
    await page.waitForTimeout(4500);

    // Let the abandoned run's answer arrive anyway and watch what the product does.
    stub.setQueue("analyze-result", [resultBody([personaResponse()])]);
    await page.waitForTimeout(6000);
    const rec6After = await recordFor(page, id6);
    const c6b = forRun(cap.bodiesFor("run_completed"), id6);
    const f6b = forRun(cap.bodiesFor("run_failed"), id6);
    const cancelCalls6 = stub.callsFor("requests").slice(requestsBefore)
      .filter((c) => c.method === "POST" && c.body && c.body.requestId === id6);

    // The reported symptom was a run that survives a reload as "In Progress"
    // forever. A cancelled run must survive a reload as cancelled, and the
    // reload must not restart polling that emits a terminal event.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    const rec6Reload = await recordFor(page, id6);
    const text6Reload = await snap(page, path.join(SHOTS, "6-cancel-after-reload.png"), shots);
    const c6r = forRun(cap.bodiesFor("run_completed"), id6);
    const f6r = forRun(cap.bodiesFor("run_failed"), id6);

    // ---- run B: cancelled from the run's detail page, with an answer already
    // in flight, so the race is real: the poller must not write a terminal.
    stub.setQueue("requests", [{ success: false, message: "No active request found with that ID." }]);
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 1 } }]);
    stub.setQueue("analyze-result", [{ delayMs: 3000, body: resultBody([personaResponse()]) }]);

    const id6b = await startRun(page, sandbox.url, "6-cancel-detail");
    await page.goto(sandbox.url + "/dashboard/analyses/" + id6b, { waitUntil: "domcontentloaded" });
    const detailButton = page.getByRole("button", { name: /cancel/i }).first();
    const clickedDetail = await detailButton.waitFor({ state: "visible", timeout: 15000 })
      .then(() => true).catch(() => false);
    const requestsBeforeB = stub.callsFor("requests").length;
    const clickedB = clickedDetail
      ? await detailButton.click({ timeout: 5000 }).then(() => true).catch(() => false)
      : false;
    const rec6B = await waitStatus(page, id6b, ["CANCELLED"], 15000);
    // Longer than the delayed answer, so a late result would have landed by now.
    await page.waitForTimeout(7000);
    const rec6BAfter = await recordFor(page, id6b);
    const c6B = forRun(cap.bodiesFor("run_completed"), id6b);
    const f6B = forRun(cap.bodiesFor("run_failed"), id6b);
    const cancelCalls6B = stub.callsFor("requests").slice(requestsBeforeB)
      .filter((c) => c.method === "POST" && c.body && c.body.requestId === id6b);
    const text6B = await snap(page, path.join(SHOTS, "6-cancel-detail-after.png"), shots);

    // ---- run C: the reported journey. The user starts a run, reloads the page
    // mid-run (abandoning the only poller, which is how the defect was found),
    // comes back, and must still be able to stop the run.
    stub.setQueue("requests", [{ success: true, message: "Request cancelled on the VPS." }]);
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 1 } }]);
    stub.setQueue("analyze-result", [{ found: false }]);
    const id6c = await startRun(page, sandbox.url, "6-cancel-after-reload");
    await page.goto(sandbox.url + "/dashboard/analyses/" + id6c, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const rec6cAbandoned = await recordFor(page, id6c);
    await page.goto(sandbox.url + "/dashboard/analyses", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const controls6c = await scanControls();
    const requestsBeforeC = stub.callsFor("requests").length;
    const cancel6c = page.getByRole("button", { name: /cancel/i }).first();
    const clickedC = await cancel6c.click({ timeout: 10000 }).then(() => true).catch(() => false);
    const rec6c = await waitStatus(page, id6c, ["CANCELLED"], 15000);
    await page.waitForTimeout(5000);
    const rec6cAfter = await recordFor(page, id6c);
    const c6c = forRun(cap.bodiesFor("run_completed"), id6c);
    const f6c = forRun(cap.bodiesFor("run_failed"), id6c);
    const cancelCalls6c = stub.callsFor("requests").slice(requestsBeforeC)
      .filter((c) => c.method === "POST" && c.body && c.body.requestId === id6c);
    const text6c = await snap(page, path.join(SHOTS, "6-cancel-after-reload-journey.png"), shots);

    runs.cancelled = {
      runId: id6,
      listControls, detailControls,
      clicked, clickedDetail,
      cancelPosts: cancelCalls6.map((c) => ({ method: c.method, path: c.path, body: c.body })),
      run_started: forRun(cap.bodiesFor("run_started"), id6),
      record_after_control: rec6Mid,
      record_after_answer_arrived: rec6After,
      run_completed_total: c6b,
      run_failed_total: f6b,
      record_after_reload: rec6Reload,
      reloadJourney: {
        runId: id6c,
        record_after_abandoning_reload: rec6cAbandoned,
        controls_offered_after_reload: controls6c,
        clicked: clickedC,
        cancelPosts: cancelCalls6c.map((c) => ({ method: c.method, path: c.path, body: c.body })),
        record_after_control: rec6c,
        record_after_answer: rec6cAfter,
        run_completed_total: c6c.length,
        run_failed_total: f6c.length,
      },
      run_completed_after_reload: c6r.length,
      run_failed_after_reload: f6r.length,
      detailRun: {
        runId: id6b,
        clicked: clickedB,
        cancelPosts: cancelCalls6B.map((c) => ({ method: c.method, path: c.path, body: c.body })),
        run_started: forRun(cap.bodiesFor("run_started"), id6b),
        record_after_control: rec6B,
        record_after_late_answer: rec6BAfter,
        run_completed_total: c6B,
        run_failed_total: f6B,
      },
    };

    check("6. cancel control: the analysis list offers one", listControls.length > 0,
      listControls.length ? listControls.slice(0, 5).join(" | ") : "NONE");
    check("6. cancel control: the run detail page offers one", detailControls.length > 0,
      detailControls.length ? detailControls.slice(0, 5).join(" | ") : "NONE");
    check("6. the control could be clicked on the list page", clicked,
      clicked ? "clicked" : "no clickable control found");
    check("6. the detail page control could be clicked", clickedB,
      clickedB ? "clicked" : "no clickable control found on the detail page");
    check("6. cancel POSTs this run's id to the VPS (server-side abort)",
      cancelCalls6.length === 1 && Boolean(cancelCalls6[0].path.indexOf("/api/vps/requests") !== -1),
      cancelCalls6.length + " POST(s): " + JSON.stringify(cancelCalls6.map((c) => c.body)));
    check("6. the detail page cancel POSTs this run's id to the VPS",
      cancelCalls6B.length === 1,
      cancelCalls6B.length + " POST(s): " + JSON.stringify(cancelCalls6B.map((c) => c.body)));
    check("6. the record ends CANCELLED", Boolean(rec6Mid) && rec6Mid.status === "CANCELLED",
      "status " + (rec6Mid ? rec6Mid.status : "missing"));
    check("6. no run_completed for the cancelled runId", c6b.length === 0, c6b.length + " body(ies)");
    check("6. no run_failed for the cancelled runId", f6b.length === 0, f6b.length + " body(ies)");
    check("6. a late answer does not revive the cancelled run", Boolean(rec6After) && rec6After.status === "CANCELLED",
      "status after the answer arrived is " + (rec6After ? rec6After.status : "missing"));
    check("6. a reload keeps the run CANCELLED, not In Progress forever",
      Boolean(rec6Reload) && rec6Reload.status === "CANCELLED",
      "status after reload is " + (rec6Reload ? rec6Reload.status : "missing"));
    check("6. a reload emits no terminal event for the cancelled run",
      c6r.length === 0 && f6r.length === 0,
      "run_completed=" + c6r.length + ", run_failed=" + f6r.length);
    check("6. the screen still says Cancelled after a reload", /Cancelled/i.test(text6Reload),
      /Cancelled/i.test(text6Reload) ? "Cancelled chip visible" : "no Cancelled text on screen");
    check("6. a run abandoned by a reload is still in progress (the reported symptom)",
      Boolean(rec6cAbandoned) && rec6cAbandoned.status === "IN_PROGRESS",
      "status after reloading mid-run is " + (rec6cAbandoned ? rec6cAbandoned.status : "missing"));
    check("6. after that reload the user is still offered a cancel control",
      controls6c.length > 0,
      controls6c.length ? controls6c.slice(0, 5).join(" | ") : "NONE");
    check("6. that control can still stop the abandoned run", clickedC,
      clickedC ? "clicked" : "no clickable control found");
    check("6. the abandoned run then ends CANCELLED", Boolean(rec6c) && rec6c.status === "CANCELLED",
      "status " + (rec6c ? rec6c.status : "missing"));
    check("6. stopping it POSTs to the VPS", cancelCalls6c.length === 1,
      cancelCalls6c.length + " POST(s): " + JSON.stringify(cancelCalls6c.map((c) => c.body)));
    check("6. stopping an abandoned run emits no terminal event",
      c6c.length === 0 && f6c.length === 0,
      "run_completed=" + c6c.length + ", run_failed=" + f6c.length);
    check("6. it stays CANCELLED afterwards",
      Boolean(rec6cAfter) && rec6cAfter.status === "CANCELLED" && /Cancelled/i.test(text6c),
      "status " + (rec6cAfter ? rec6cAfter.status : "missing"));
    check("6. the list shows the run as Cancelled", /Cancelled/i.test(text6),
      /Cancelled/i.test(text6) ? "Cancelled chip visible" : "no Cancelled text on screen");
    check("6. the detail-page cancel also ends CANCELLED", Boolean(rec6B) && rec6B.status === "CANCELLED",
      "status " + (rec6B ? rec6B.status : "missing"));
    check("6. an answer in flight at cancel time writes no terminal event",
      c6B.length === 0 && f6B.length === 0,
      "run_completed=" + c6B.length + ", run_failed=" + f6B.length);
    check("6. the record stays CANCELLED after that answer lands",
      Boolean(rec6BAfter) && rec6BAfter.status === "CANCELLED",
      "status " + (rec6BAfter ? rec6BAfter.status : "missing"));
    check("6. the detail page shows the run as cancelled", /cancelled/i.test(text6B),
      /cancelled/i.test(text6B) ? "cancelled text visible" : "no cancelled text on screen");

    // ------------------------------------------------------------ 7 ADVERSARIAL
    // First poll: found:false but the progress endpoint answers 500. The poller
    // retries (its try/catch covers both calls), so the run is still in flight.
    // Second poll: found:true WITH an error. Third poll onwards: a full result.
    // Only one terminal event may land, and it must be the error.
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [
      { status: 500, body: { error: "progress endpoint exploded" } },
      { found: true, progress: { step: "ANALYZING", completedCount: 0 } },
    ]);
    stub.setQueue("analyze-result", [
      { found: false },
      { found: true, analyses: [], error: "first answer: the run errored", completedAt: new Date().toISOString() },
      resultBody([personaResponse()]),
    ]);

    const id7 = await startRun(page, sandbox.url, "7-adversarial");
    const rec7 = await waitStatus(page, id7, ["COMPLETED", "ERROR", "CANCELLED"], 45000);
    await page.waitForTimeout(6000);

    const s7 = forRun(cap.bodiesFor("run_started"), id7);
    const c7 = forRun(cap.bodiesFor("run_completed"), id7);
    const f7 = forRun(cap.bodiesFor("run_failed"), id7);
    const polls7 = stub.callsFor("analyze-result").filter((c) => c.query && c.query.runId === id7);
    runs.adversarial = { runId: id7, record: rec7, run_started: s7, run_completed: c7, run_failed: f7, analyzeResultPolls: polls7.length, pollKinds: polls7.map((p) => p.kind) };

    check("7. the stub was polled at least twice", polls7.length >= 2, polls7.length + " GET(s) of analyze-result");
    check("7. exactly ONE terminal event lands", c7.length + f7.length === 1, "run_completed=" + c7.length + ", run_failed=" + f7.length);
    check("7. the one terminal event is run_failed (the first answer wins)", f7.length === 1 && c7.length === 0,
      "run_failed=" + f7.length + ", run_completed=" + c7.length);
    check("7. the record stays ERROR, not overwritten by the later result", Boolean(rec7) && rec7.status === "ERROR", "status " + (rec7 ? rec7.status : "missing"));

    await page.goto(sandbox.url + "/dashboard/analyses/" + id7, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await snap(page, path.join(SHOTS, "7-adversarial.png"), shots);

    // ------------------------------------- BREAK: two observers on one run
    // The dashboard poller and the run detail page's own reconnection poller both
    // watch the same run. A second tab is how a user produces exactly that.
    stub.setQueue("analyze", [{ __echoRunId: true }]);
    stub.setQueue("analyze-progress", [{ found: true, progress: { step: "ANALYZING", completedCount: 1 } }]);
    stub.setQueue("analyze-result", [{ found: false }]);

    const id8 = await startRun(page, sandbox.url, "8-two-observers");
    const tabB = await context.newPage();
    const capB = attachCapture(tabB);
    captures.push(capB);
    await tabB.goto(sandbox.url + "/dashboard/analyses/" + id8, { waitUntil: "domcontentloaded" });
    await tabB.waitForTimeout(3000);
    stub.setQueue("analyze-result", [resultBody([personaResponse()])]);
    await page.waitForTimeout(7000);

    const rec8 = await recordFor(page, id8);
    const c8 = forRun(cap.bodiesFor("run_completed"), id8).length + forRun(capB.bodiesFor("run_completed"), id8).length;
    const f8 = forRun(cap.bodiesFor("run_failed"), id8).length + forRun(capB.bodiesFor("run_failed"), id8).length;
    runs.twoObservers = {
      runId: id8, record: rec8, run_completed: c8, run_failed: f8,
      bodies: forRun(cap.bodiesFor("run_completed"), id8).concat(forRun(capB.bodiesFor("run_completed"), id8)),
    };

    check("FYI BREAK. one run observed by two tabs emits exactly one terminal event", c8 + f8 === 1,
      "dashboard poller + detail-page reconnection poller: run_completed=" + c8 + ", run_failed=" + f8 + ", record=" + (rec8 ? rec8.status : "missing"));

    await snap(tabB, path.join(SHOTS, "8-two-observers.png"), shots);

    for (const c of captures) { try { await c.teardown(); } catch (e) {} }
    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }

  // ------------------------------------------------------------------ evidence
  const events = captures.flatMap((c) => c.events || []);
  const requests = captures.flatMap((c) => c.requests || []);
  writeFileSync(path.join(OUT, "requests.json"), JSON.stringify(requests, null, 2) + "\n");
  writeFileSync(path.join(OUT, "stub-calls.log"), stub.calls.map((c) => {
    const q = c.query && Object.keys(c.query).length ? "?" + new URLSearchParams(c.query).toString() : "";
    let b = "";
    if (c.body && typeof c.body === "object") {
      const small = Object.assign({}, c.body);
      for (const k of ["personas", "input", "artifact"]) if (small[k]) small[k] = "[omitted]";
      b = "  " + JSON.stringify(small).slice(0, 400);
    }
    return c.at + "  " + c.method + "  " + c.path + q + "  " + c.kind + b;
  }).join("\n") + "\n");

  const line = (b) => {
    const p = b.properties || {};
    return "event=" + b.event + "  runId=" + (p.runId || "-") + "  source=" + (p.source || "-")
      + (p.reason ? '  reason="' + p.reason + '"' : "") + (p.personaCount != null ? "  personaCount=" + p.personaCount : "")
      + "  distinct_id=" + (b.distinct_id || "-");
  };
  writeFileSync(path.join(OUT, "transcript.txt"), [
    "flow: " + FLOW,
    "written: " + new Date().toISOString(),
    "sandbox: " + sandbox.url + " (boot " + sandbox.bootMs + " ms, reused=" + sandbox.reused + ")",
    "stub: " + stub.url,
    "captured events: " + events.length,
    "page errors: " + (pageErrors.length ? pageErrors.join(" | ") : "none"),
    "",
    ...events.map((b, i) => "#" + String(i + 1).padStart(2, "0") + "  " + line(b)),
  ].join("\n") + "\n");
  writeFileSync(path.join(OUT, "runs.json"), JSON.stringify(runs, null, 2) + "\n");

  const verdicts = {};
  for (const c of CHECKS) {
    if (c.fyi) continue;
    const m = c.label.match(/^([4567])\./);
    const key = m ? m[1] : "extra";
    if (!verdicts[key]) verdicts[key] = { pass: 0, fail: 0, failed: [] };
    if (c.pass) { verdicts[key].pass += 1; } else { verdicts[key].fail += 1; verdicts[key].failed.push(c.label + " (" + c.detail + ")"); }
  }
  const row = (k, name) => {
    const v = verdicts[k];
    if (!v) return "| " + k + ". " + name + " | UNVERIFIED | no checks ran |";
    return "| " + k + ". " + name + " | " + (v.fail === 0 ? "PASS" : "FAIL") + " | " + v.pass + " of " + (v.pass + v.fail) + " checks passed"
      + (v.fail ? "; failed: " + v.failed.join("; ") : "") + " |";
  };
  const report = [
    "# Analysis terminal events: flows 4, 5, 6, 7 and the adversarial runs",
    "",
    "Sandbox `" + sandbox.url + "` (app port " + sandbox.port + ", stub " + stub.port + ", boot " + sandbox.bootMs + " ms, reused=" + sandbox.reused + ").",
    "Every run started from a click on Run Analysis on `/dashboard/analyses?new=1` with a pasted-text artifact,",
    "against a scripted VPS stub. Terminal state was read back from the persisted analysis record in IndexedDB.",
    "",
    "## Assertion results",
    "",
    "| Assertion | Result | Detail |",
    "| --- | --- | --- |",
    row("4", "COMPLETED"),
    row("5", "ERROR"),
    row("6", "CANCELLED"),
    row("7", "ADVERSARIAL"),
    "",
    "## Checks",
    "",
    "| Check | Result | Evidence |",
    "| --- | --- | --- |",
    ...CHECKS.map((c) => "| " + c.label + " | " + (c.pass ? "PASS" : "FAIL") + " | " + c.detail.split("|").join("\\|") + " |"),
    "",
    "## Every funnel event, in arrival order",
    "",
    "```",
    ...events.map((b) => line(b)),
    "```",
    "",
    "Run ids: completed=" + (runs.completed && runs.completed.runId) + ", error=" + (runs.error && runs.error.runId)
      + ", abandoned=" + (runs.cancelled && runs.cancelled.runId)
      + ", abandonedDetail=" + (runs.cancelled && runs.cancelled.detailRun && runs.cancelled.detailRun.runId) + ", adversarial=" + (runs.adversarial && runs.adversarial.runId)
      + ", twoObservers=" + (runs.twoObservers && runs.twoObservers.runId) + ".",
    "",
    "Screenshots: " + shots.map((s) => path.relative(OUT, s)).join(", "),
    "",
  ].join("\n");
  writeFileSync(path.join(OUT, "REPORT.md"), report + "\n");

  await stub.close();
  const failed = CHECKS.filter((c) => !c.pass && !c.fyi);
  console.log("");
  console.log("evidence: " + path.relative(T_ROOT, OUT) + "/");
  console.log(failed.length === 0
    ? "PASS  analysis terminal (" + CHECKS.length + " checks)"
    : "FAIL  analysis terminal; " + failed.length + " failed: " + failed.map((f) => f.label).join("; "));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("FLOW THREW: " + (err && err.stack ? err.stack : err));
  process.exit(1);
});
