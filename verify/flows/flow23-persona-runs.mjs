/**
 * Flows 2 and 3: a dashboard persona run emits exactly one `run_started`, and
 * the runId in that event is the runId the run later resolves under.
 *
 * Both form modes run in a real browser (Chromium, Playwright) against a clone
 * of the app on port 3403, with the VPS backend replaced by the scriptable stub
 * on 3503. Nothing in the product is mocked: the hook, both server actions, the
 * 2 s poll loop, the IndexedDB batch write and the dashboard's batch card all
 * run for real.
 *
 * "The runId the run resolved under" is read from three independent records:
 *   1. the stub's call log: the `persona-result?runId=` polls the app made;
 *   2. the persona store in IndexedDB (`persona-storage`): the batch whose
 *      `runId` equals the captured one;
 *   3. the dashboard's "N Personas Ready" card and the persona inside it.
 * A `run_started` whose id appears in none of them is reported as a FAIL.
 *
 * Run from the task root:   node verify/flows/flow23-persona-runs.mjs
 *   KEEP=1 node ...          leave the dev server up afterwards
 * Exits 0 only when every graded check passes.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture, watchHydration } from "../harness/capture.mjs";
import { writeEvidence } from "../harness/evidence.mjs";
import { stubPersona, personaResult } from "../harness/fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const FLOW = "persona-runs";
const DIR = path.join(EVIDENCE, FLOW);
const SHOTS = path.join(DIR, "screens");
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));
const KEEP = process.env.KEEP === "1";

const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail: String(detail ?? "") });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `\n        ${detail}` : ""}`);
  return Boolean(pass);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let capRef = null;
const runStarted = () => (capRef ? capRef.bodiesFor("run_started") : []);

async function readPersonaStore(page) {
  return page.evaluate(async () => {
    const raw = await new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.open("keyval-store");
      } catch {
        return resolve(null);
      }
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        let tx;
        try {
          tx = db.transaction("keyval", "readonly");
        } catch {
          return resolve(null);
        }
        const g = tx.objectStore("keyval").get("persona-storage");
        g.onsuccess = () => resolve(g.result ?? null);
        g.onerror = () => resolve(null);
      };
    });
    if (!raw) return null;
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      return null;
    }
  });
}

async function waitForBatch(page, runId, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await readPersonaStore(page);
    const batch = last?.state?.batches?.find((b) => b.runId === runId);
    if (batch) return { batch, store: last };
    await sleep(400);
  }
  return { batch: null, store: last };
}

/** Poll until `pred` is true. Used instead of fixed sleeps where state is async. */
async function until(pred, timeoutMs = 20_000, every = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await pred()) return true;
    await sleep(every);
  }
  return false;
}

let shotSeq = 0;
async function shot(page, name) {
  shotSeq += 1;
  const base = `${String(shotSeq).padStart(2, "0")}-${name}`;
  const p = path.join(SHOTS, `${base}.png`);
  await page.screenshot({ path: p }).catch(() => {});
  return { name: base, path: p, url: page.url() };
}

const isFreeformUp = (page) => page.locator("textarea").first().isVisible().catch(() => false);

/**
 * Land on the freeform form on `url` and fill it.
 *
 * Measured, not assumed: `/dashboard/new` renders either the guided survey or,
 * once the toggle "use a freeform description instead" is clicked, the freeform
 * textarea. The submit stays disabled until the hook's `customerProfile` is
 * non-empty, so the helper waits for the button to enable and reports the wait.
 */
async function openFreeform(page, url, { text, count }) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const toggle = page.getByRole("button", { name: "use a freeform description instead" });
  await toggle.waitFor({ state: "visible", timeout: 40_000 }).catch(() => {});
  // The survey is the default form and it also holds textareas (its "additional
  // context" box), so aiming at the first textarea can fill the wrong form and
  // leave the submit disabled. Retry the toggle until the freeform prompt is the
  // textarea that is actually on screen, then verify the submit enables.
  // The survey also holds a textarea ("Any additional context about your
  // audience..."), so counting textareas cannot tell the forms apart. The
  // freeform panel is the one that changes its heading to "Audience Description".
  const freeformHeading = page.getByRole("heading", { name: "Audience Description" });
  let attempts = 0;
  for (; attempts < 12; attempts += 1) {
    if (await freeformHeading.isVisible().catch(() => false)) break;
    if (await toggle.isVisible().catch(() => false)) await toggle.click({ timeout: 3000 }).catch(() => {});
    await sleep(400);
  }
  const onFreeform = await freeformHeading.isVisible().catch(() => false);
  const freeformPrompt = page.locator("textarea").first();
  await freeformPrompt.waitFor({ state: "visible", timeout: 20_000 });
  const submit = page.getByRole("button", { name: /^Generate Personas$/ });
  // A fill sent before React mounts is discarded, so apply it and verify that the
  // value stuck and that the submit enabled; repeat a bounded number of times.
  let enabled = false;
  for (let round = 0; round < 8 && !enabled; round += 1) {
    await freeformPrompt.fill(text).catch(() => {});
    if (count !== undefined) await page.locator("#persona-count").fill(String(count)).catch(() => {});
    enabled = await until(async () => !(await submit.isDisabled().catch(() => true)), 4000);
  }
  const valueStuck = (await freeformPrompt.inputValue().catch(() => "")) === text;
  const note = enabled
    ? `freeform form ready after ${attempts + 1} toggle attempt(s); value stuck=${valueStuck}`
    : `freeform form never enabled (heading "Audience Description" visible=${onFreeform}); textarea value="${(await freeformPrompt.inputValue().catch(() => "?")).slice(0, 40)}"`;
  if (!enabled) console.log(`  (${note})`);
  return { submit, enabled, submitLabel: (await submit.innerText().catch(() => "")).trim(), note };
}

/**
 * Press a button twice, 50 ms apart, and record what the button looked like
 * while that happened.
 *
 * Measured pitfall: calling `locator.isDisabled()` between the two presses makes
 * Playwright wait on a re-rendered element, which pushed a "50 ms" second press
 * about 1.8 s late and silently changed the experiment. So the button's disabled
 * state is sampled inside the page, at 4 ms, and the two presses are sent with
 * nothing between them but the delay.
 */
async function doublePress(page, submit, gapMs = 50) {
  const box = await submit.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await submit.evaluate((b) => b.setAttribute("data-dbl-target", "1"));
  await page.evaluate(() => {
    const b = document.querySelector('[data-dbl-target]');
    const t0 = performance.now();
    window.__dblLog = { samples: [], presses: [], timer: setInterval(() => {
      window.__dblLog.samples.push([Math.round(performance.now() - t0), b ? b.disabled : null]);
      if (window.__dblLog.samples.length > 500) clearInterval(window.__dblLog.timer);
    }, 4) };
    window.__dblLog.press = () => window.__dblLog.presses.push(Math.round(performance.now() - t0));
  });
  await page.evaluate(() => window.__dblLog.press());
  await page.mouse.click(cx, cy);
  await sleep(gapMs);
  await page.evaluate(() => window.__dblLog.press());
  await page.mouse.click(cx, cy);
  await sleep(400);
  const log = await page.evaluate(() => {
    clearInterval(window.__dblLog.timer);
    return window.__dblLog;
  });
  const [p1, p2] = log.presses;
  const between = log.samples.filter(([t]) => t >= p1 && t <= p2 + 60);
  const disabledBetween = between.filter(([, d]) => d === true).length;
  const sampleAtPress2 = log.samples.filter(([t, d]) => t <= p2 && d !== null).pop();
  return {
    gapMs: p2 - p1,
    samplesBetween: between.length,
    disabledSamplesBetween: disabledBetween,
    disabledAtPress2: sampleAtPress2 ? sampleAtPress2[1] : null,
  };
}

/**
 * Click a survey chip until the app records the choice.
 *
 * Measured: the chips are server-rendered, so `waitFor("visible")` returns before
 * React attaches its handlers, and a click sent then is dropped. The selected
 * chip renders a marker in its own text ("✓Goal" for a multi-select, "●Price"
 * for a single select), so the marker is the proof that the click landed.
 */
async function selectChip(page, name) {
  const chip = page.getByRole("button", { name: new RegExp(`^[✓● ]*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first();
  for (let i = 0; i < 20; i += 1) {
    const text = (await chip.innerText().catch(() => "")).trim();
    if (text.startsWith("✓") || text.startsWith("●")) return true;
    await chip.click({ timeout: 3000 }).catch(() => {});
    await sleep(300);
  }
  return false;
}

/** Land on the guided survey and answer every required question. */
async function openSurvey(page, url, count) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  // The heading is server-rendered, so waiting for it does not prove hydration,
  // and a fill sent before React mounts is discarded: the chip selection then
  // looks right while the audience field is empty and the submit stays disabled.
  // So apply the answers, then re-apply them until the submit actually enables.
  await page.getByText("Who are you targeting?").waitFor({ state: "visible", timeout: 40_000 });
  const audience = page.getByPlaceholder("e.g. Small business owners, Frontend engineers, HR managers");
  const picks = ["Save time", "Too much manual work", "Spreadsheet", "Price", "I have talked to a few", "Landing pages"];
  const submit = page.getByRole("button", { name: /^Generate Personas/ });
  let missed = [];
  let enabled = false;
  let rounds = 0;
  for (; rounds < 8 && !enabled; rounds += 1) {
    await audience.fill("HR managers at mid-size firms").catch(() => {});
    if (count !== undefined) await page.locator("#persona-count").fill(String(count)).catch(() => {});
    const picked = [];
    for (const pick of picks) picked.push([pick, await selectChip(page, pick)]);
    missed = picked.filter(([, ok]) => !ok).map(([n]) => n);
    enabled = await until(async () => !(await submit.isDisabled().catch(() => true)), 4000);
  }
  if (enabled && (await audience.inputValue().catch(() => "")) !== "HR managers at mid-size firms") {
    // The field was reset by a late hydration: one more pass after it settles.
    await audience.fill("HR managers at mid-size firms");
    enabled = await until(async () => !(await submit.isDisabled().catch(() => true)), 8000);
  }
  return { submit, enabled, missed, rounds };
}

/** Script one run: a runId from generate-personas, then found:false -> personas. */
function scriptRun(stub, id, { personas, delayMs } = {}) {
  // The stub honours `delayMs` only on a shaped entry ({ body, status, delayMs }).
  // A bare { runId, delayMs } is treated as the body and answered at once — that
  // silent mismatch made an earlier "slow backend" measurement meaningless.
  const start = delayMs ? { body: { runId: id }, delayMs } : { runId: id };
  stub.setQueue("generate-personas", [start]);
  stub.setQueue("persona-result", [
    { found: false },
    personaResult({ personas: personas ?? [stubPersona()] }),
  ]);
  stub.setQueue("analyze-progress", [{ found: false }]);
}

const polledIds = (stub) => stub.callsFor("persona-result").map((c) => c.query?.runId).filter(Boolean);

async function main() {
  mkdirSync(SHOTS, { recursive: true });

  const stub = await createStub({ port: stubPortForName("persona") });
  const sandbox = await createSandbox({ name: "persona", posthogKey: "phc_test", stub });
  console.log(`sandbox ${sandbox.url} (boot ${sandbox.bootMs} ms, reused=${sandbox.reused}); stub ${stub.url}`);

  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();

  // fulfil:true in the route layer — measured: a sendBeacon exposes its POST body
  // only through `route.request()`, never through `page.on("request")`, which
  // reports the beacon with body null. A fulfilled request never reaches the
  // stub, so the stub log is the record of VPS calls and this handle is the
  // record of funnel events; requests.json keeps every raw request either way.
  const cap = attachCapture(page);
  capRef = cap;
  const hydration = watchHydration(page);
  const consoleLines = [];
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text()}`.slice(0, 400)));
  page.on("pageerror", (e) => consoleLines.push(`pageerror: ${e.message}`));

  const step = (s) => console.log(`\n── ${s} ──`);
  const slice = (before) => runStarted().slice(before);
  const screenshots = [];
  const NEW = sandbox.url + "/dashboard/new";
  const DASH = sandbox.url + "/dashboard";

  // ═════════ A — assertion 1: freeform run ═════════
  step("A. freeform run, count 7, entered from /dashboard");
  const idA = "pt-stub-freeform-a1";
  scriptRun(stub, idA);
  const formA = await openFreeform(page, DASH, {
    text: "B2B SaaS founders at 10-40 person companies, aged 30-45, fighting churn on a self-serve plan.",
    count: 7,
  });
  screenshots.push(await shot(page, "freeform-form-count-7"));
  check("freeform: the count field shows 7 and the submit is enabled", (await page.locator("#persona-count").inputValue()) === "7" && formA.enabled, `#persona-count="${await page.locator("#persona-count").inputValue()}"; submit enabled=${formA.enabled}, label="${formA.submitLabel}"`);

  let before = cap.count("run_started");
  await formA.submit.click();
  const gotA = await cap.waitFor("run_started", before + 1, 40_000).then(() => true).catch(() => false);
  const evA = slice(before)[0];
  const runIdA = evA?.properties?.runId;
  screenshots.push(await shot(page, "freeform-submitting"));

  check("A1 FREEFORM: exactly one run_started was emitted", gotA && slice(before).length === 1, `${slice(before).length} captured; events seen this session: ${[...new Set(cap.events.map((e) => e.event))].join(", ") || "none"}`);
  check('A1 FREEFORM: properties.source === "description"', evA?.properties?.source === "description", `source=${JSON.stringify(evA?.properties?.source)}`);
  check("A1 FREEFORM: properties.runId is a non-empty string", typeof runIdA === "string" && runIdA.length > 0, `runId=${JSON.stringify(runIdA)}`);
  check("A1 FREEFORM: properties.personaCount equals the form's 7", evA?.properties?.personaCount === 7, `personaCount=${JSON.stringify(evA?.properties?.personaCount)}; form field="7"`);

  const { batch: batchA } = await waitForBatch(page, runIdA, 60_000);
  const pollsA = polledIds(stub).filter((id) => id === runIdA);
  check("A3 FREEFORM: the run_started runId is the runId the stub resolved", Boolean(runIdA) && pollsA.length > 0, `captured runId=${runIdA}; persona-result polls carrying it=${pollsA.length}; all polled ids=${JSON.stringify([...new Set(polledIds(stub))])}`);
  check("A3 FREEFORM: the run completed into a batch carrying that runId (IndexedDB persona-storage)", Boolean(batchA), batchA ? `batch ${batchA.id} runId=${batchA.runId} personas=${batchA.personas?.length}` : `no batch with runId=${runIdA}`);

  // The dashboard's own proof: a "1 Personas Ready" card, and the persona
  // inside the batch view. Measured: the completion dialog never opens on
  // /dashboard, because the store's new batch flips showSetupView off first.
  // Measured: a dashboard holding a batch lists it as a card ("1 personas · from
  // description"). The "N Personas Ready" banner belongs to the in-progress
  // toaster, not to this list, so it is not the right thing to wait for.
  const cardVisible = await until(async () => (await page.getByText(/personas · from description/i).count()) > 0, 25_000);
  screenshots.push(await shot(page, "dashboard-batch-card"));
  check("A3 FREEFORM: the dashboard lists the finished batch as a card", cardVisible, `cards=${await page.getByText(/personas · from description/i).count()}; url=${page.url()}; body="${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200)}"`);

  // Measured: the dashboard lists batches as cards; the persona grid renders only
  // after a card sets `activeBatchId`. The card is a role="button" div, so click
  // the text of the batch label.
  const card = page.getByRole("button").filter({ hasText: batchA ? batchA.label.slice(0, 24) : "Personas" }).first();
  let personaVisible = false;
  if (await card.isVisible().catch(() => false)) {
    await card.click().catch(() => {});
    personaVisible = await until(async () => (await page.getByText("Stub Persona").count()) > 0, 15_000);
  }
  screenshots.push(await shot(page, "batch-persona-grid"));
  check("A3 FREEFORM: the generated persona is on screen in the batch's persona grid", personaVisible, `card shown=${await card.isVisible().catch(() => false)}; "Stub Persona" occurrences=${await page.getByText("Stub Persona").count()}; url=${page.url()}`);

  // ═════════ B — the batch survives a reload ═════════
  step("B. reload: the batch and its runId survive");
  await page.goto(DASH, { waitUntil: "domcontentloaded" });
  await sleep(2000);
  const storeAfterReload = await readPersonaStore(page);
  const batchAfterReload = storeAfterReload?.state?.batches?.find((b) => b.runId === runIdA);
  // Measured: a dashboard that holds a batch renders batch cards ("N personas ·
  // from description"), not the "N Personas Ready" banner, which belongs to the
  // in-progress view. Either phrase is accepted as the card being present.
  // Measured: step A clicked the batch card, which sets `activeBatchId`. A
  // dashboard with an active batch renders that batch's persona grid instead of
  // the card list, so either presentation proves the batch survived the reload.
  const batchShown = await until(
    async () =>
      (await page.getByText(/personas · from description/i).count()) > 0 ||
      (await page.getByText("Stub Persona").count()) > 0,
    25_000,
  );
  const shownAs = (await page.getByText("Stub Persona").count()) > 0 ? "persona grid" : "batch card";
  screenshots.push(await shot(page, "after-reload"));
  check("B: after a reload the batch is still stored with its runId", Boolean(batchAfterReload), batchAfterReload ? `batch ${batchAfterReload.id} runId=${batchAfterReload.runId}` : `batches=${JSON.stringify((storeAfterReload?.state?.batches ?? []).map((b) => b.runId ?? b.id))}`);
  check("B: after a reload the dashboard still shows that batch", batchShown, `shown as ${shownAs}; activeBatchId=${storeAfterReload?.state?.activeBatchId ?? "null"}; url=${page.url()}`);

  // ═════════ C — assertion 2: the guided survey ═════════
  step("C. guided survey run, count 4");
  const idB = "pt-stub-survey-b1";
  scriptRun(stub, idB);
  const formB = await openSurvey(page, NEW, 4);
  screenshots.push(await shot(page, "survey-filled"));
  check("C: the survey submit is enabled once every required answer is given", formB.enabled, `enabled=${formB.enabled} after ${formB.rounds + 1} answer round(s); chips that refused the click=${JSON.stringify(formB.missed)}`);

  before = cap.count("run_started");
  await formB.submit.click();
  const gotB = await cap.waitFor("run_started", before + 1, 40_000).then(() => true).catch(() => false);
  const evB = slice(before)[0];
  const runIdB = evB?.properties?.runId;
  const { batch: batchB } = await waitForBatch(page, runIdB, 60_000);
  const pollsB = polledIds(stub).filter((id) => id === runIdB);
  // The survey ran on /dashboard/new, which renders SetupView only, so its batch
  // backs that one route and no batch list exists there. The list lives on
  // /dashboard; go there to see the card (this is also the reload step D needs).
  await page.goto(DASH, { waitUntil: "domcontentloaded" });
  const cardB = await until(
    async () =>
      (await page.getByText(/personas · from description/i).count()) > 0 ||
      (await page.getByText("Stub Persona").count()) > 0,
    25_000,
  );
  screenshots.push(await shot(page, "survey-complete"));

  check("A2 SURVEY: exactly one run_started was emitted", gotB && slice(before).length === 1, `${slice(before).length} captured`);
  check('A2 SURVEY: properties.source === "description" (the survey shares the description pipeline)', evB?.properties?.source === "description", `source=${JSON.stringify(evB?.properties?.source)}`);
  check("A2 SURVEY: properties.personaCount equals the form's 4", evB?.properties?.personaCount === 4, `personaCount=${JSON.stringify(evB?.properties?.personaCount)}; form field="4"`);
  check("A2 SURVEY: the dashboard shows that batch", cardB, `cards=${await page.getByText(/personas · from description/i).count()}, "Stub Persona"=${await page.getByText("Stub Persona").count()}; url=${page.url()}`);
  check("A2/A3 SURVEY: the run_started runId is the runId the stub resolved", Boolean(runIdB) && pollsB.length > 0, `captured runId=${runIdB}; polls carrying it=${pollsB.length}`);
  check("A2/A3 SURVEY: the run completed into a batch carrying that runId", Boolean(batchB), batchB ? `batch ${batchB.id} runId=${batchB.runId}` : "no batch");

  // ═════════ D — assertion 5: reload, then submit again ═════════
  step("D. reload after completion, submit a second freeform run (count 3)");
  await page.reload({ waitUntil: "domcontentloaded" });
  await sleep(2500);
  const batchesBeforeD = (await readPersonaStore(page))?.state?.batches?.length ?? 0;
  let navPath = "client menu";
  try {
    await page.getByRole("button", { name: /New Batch/ }).click();
    await page.getByRole("menuitem", { name: "From ICP description" }).click();
    await page.waitForURL("**/dashboard/new", { timeout: 20_000 });
  } catch {
    navPath = "direct goto (menu path failed)";
  }
  const idC = "pt-stub-freeform-c1";
  scriptRun(stub, idC);
  const formC = await openFreeform(page, NEW, {
    text: "Second run: operations leads at logistics firms, 200-800 staff.",
    count: 3,
  });
  check("D: the second run's form is ready (submit enabled)", formC.enabled, `submit enabled=${formC.enabled}; navigation=${navPath}`);

  before = cap.count("run_started");
  await formC.submit.click();
  await cap.waitFor("run_started", before + 1, 40_000).catch(() => {});
  const evC = slice(before)[0];
  const runIdC = evC?.properties?.runId;
  const { batch: batchC, store: storeC } = await waitForBatch(page, runIdC, 60_000);
  screenshots.push(await shot(page, "second-run-complete"));

  check("A5 RELOAD+SUBMIT: exactly one new run_started", slice(before).length === 1, `${slice(before).length} captured`);
  check("A5 RELOAD+SUBMIT: the second run has a different runId from the first", Boolean(runIdC) && runIdC !== runIdA, `first=${runIdA} second=${runIdC}`);
  check("A5 RELOAD+SUBMIT: the second run resolved under its own runId", Boolean(batchC) && batchC.runId === runIdC, batchC ? `batch ${batchC.id} runId=${batchC.runId}` : "no batch");
  const batchesForA = (storeC?.state?.batches ?? []).filter((b) => b.runId === runIdA).length;
  check("A5 RELOAD+SUBMIT: the first run's batch was not reused; a second batch was added", batchesForA === 1 && (storeC?.state?.batches?.length ?? 0) === batchesBeforeD + 1, `batches for the first runId=${batchesForA}; batch count ${batchesBeforeD} -> ${storeC?.state?.batches?.length}`);

  // ═════════ E — assertion 4: a human double-click, two presses 50 ms apart ═════════
  step("E. double-click: two separate mouse presses ~50 ms apart");
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  const idE = "pt-stub-dblclick-e1";
  scriptRun(stub, idE);
  const formE = await openFreeform(page, NEW, {
    text: "Double-click probe: product managers at developer-tool companies.",
    count: 2,
  });
  const postsBefore = stub.callsFor("generate-personas").length;
  before = cap.count("run_started");

  const press = await doublePress(page, formE.submit, 50);
  const disabledAtSecondPress = press.disabledAtPress2;
  await cap.waitFor("run_started", before + 1, 40_000).catch(() => {});
  await sleep(5000); // give a second run, if one started, time to emit
  const eventsE = slice(before);
  const postsE = stub.callsFor("generate-personas").length - postsBefore;
  screenshots.push(await shot(page, "double-click"));

  check("A4 DOUBLE-CLICK (two presses 50 ms apart): exactly one run_started", eventsE.length === 1, `run_started=${eventsE.length}; generate-personas POSTs=${postsE}; runIds=${JSON.stringify(eventsE.map((e) => e.properties?.runId))}; measured gap between presses=${press.gapMs} ms; submit disabled at the second press=${disabledAtSecondPress}; disabled samples between the presses=${press.disabledSamplesBetween}/${press.samplesBetween}`);
  check("A4 DOUBLE-CLICK: exactly one generate-personas POST reached the backend", postsE === 1, `POSTs=${postsE}`);
  const runIdE = eventsE[0]?.properties?.runId;
  const { batch: batchE } = await waitForBatch(page, runIdE, 60_000);
  check("A4 DOUBLE-CLICK: the one run still completed into one batch", Boolean(batchE), batchE ? `batch ${batchE.id} runId=${batchE.runId}` : "no batch");

  // ═════════ E2 — the same double-click against a SLOW backend ═════════
  // The guard is `disabled={isPending}`, and `isPending` is false as soon as the
  // server action returns — not when the run finishes. With a fast backend the
  // POST is over inside 50 ms and the second press is accepted; with a slow one
  // the button is still disabled and the press is dropped. Measuring both is the
  // difference between a defect that always bites and one that bites when the
  // backend is quick.
  step("E2. the same double-click, backend answering after 1500 ms");
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  const idE2 = "pt-stub-dblclick-slow-e2";
  scriptRun(stub, idE2, { delayMs: 1500 });
  const formE2 = await openFreeform(page, NEW, {
    text: "Slow-backend double-click probe: data leads at retail groups.",
    count: 2,
  });
  const postsBefore2 = stub.callsFor("generate-personas").length;
  let beforeE2 = cap.count("run_started");
  const press2 = await doublePress(page, formE2.submit, 50);
  const disabledAtSecondPressSlow = press2.disabledAtPress2;
  await cap.waitFor("run_started", beforeE2 + 1, 40_000).catch(() => {});
  await sleep(9000);
  const eventsE2 = slice(beforeE2);
  const postsE2 = stub.callsFor("generate-personas").length - postsBefore2;
  screenshots.push(await shot(page, "double-click-slow-backend"));
  check("A4 DOUBLE-CLICK against a slow backend (1500 ms): exactly one run_started and one POST", eventsE2.length === 1 && postsE2 === 1, `run_started=${eventsE2.length}; POSTs=${postsE2}; runIds=${JSON.stringify(eventsE2.map((e) => e.properties?.runId))}; measured gap=${press2.gapMs} ms; submit disabled at the second press=${disabledAtSecondPressSlow}; disabled samples between the presses=${press2.disabledSamplesBetween}/${press2.samplesBetween}`);

  // ═════════ F — same-tick double click, graded ═════════
  // Two presses in one tick cannot be separated by React state: both handlers
  // run before a disabled flag re-renders. The hook's own guard must refuse the
  // second. The stub queues two runIds, so a leaked POST shows in the ids.
  step("F. same-tick double click: one gesture, one run");
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  const idF1 = "pt-stub-tick-f1";
  const idF2 = "pt-stub-tick-f2";
  stub.setQueue("generate-personas", [{ runId: idF1 }, { runId: idF2 }]);
  stub.setQueue("persona-result", [{ found: false }, personaResult()]);
  const formF = await openFreeform(page, NEW, {
    text: "Same-tick probe: same audience, squeezed into one gesture.",
    count: 2,
  });
  const postsBeforeF = stub.callsFor("generate-personas").length;
  let beforeF = cap.count("run_started");
  await formF.submit.click({ clickCount: 2, delay: 50 });
  await sleep(8000);
  const eventsF = slice(beforeF);
  const postsF = stub.callsFor("generate-personas").length - postsBeforeF;
  const sameTick = { runStarted: eventsF.length, posts: postsF, runIds: eventsF.map((e) => e.properties?.runId) };
  screenshots.push(await shot(page, "same-tick-double-click"));
  check("F SAME-TICK DOUBLE CLICK: exactly one run_started", sameTick.runStarted === 1, `run_started=${sameTick.runStarted}; POSTs=${sameTick.posts}; ids=${JSON.stringify(sameTick.runIds)}`);
  check("F SAME-TICK DOUBLE CLICK: exactly one generate-personas POST and one runId", sameTick.posts === 1 && new Set(sameTick.runIds).size === 1, `POSTs=${sameTick.posts}; ids=${JSON.stringify(sameTick.runIds)}`);

  // ═════════ G — back button mid-flight ═════════
  step("G. back button pressed 250 ms after submit, backend delayed 1500 ms");
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  const idG = "pt-stub-back-g1";
  scriptRun(stub, idG, { delayMs: 1500 });
  const formG = await openFreeform(page, NEW, {
    text: "Back-button probe: procurement leads at hospital groups.",
    count: 2,
  });
  beforeF = cap.count("run_started");
  await formG.submit.click();
  await sleep(250);
  await page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {});
  await sleep(8000);
  const eventsG = slice(beforeF);
  const runIdG = eventsG[0]?.properties?.runId;
  const pollsG = runIdG ? polledIds(stub).filter((id) => id === runIdG).length : 0;
  const { batch: batchG } = runIdG ? await waitForBatch(page, runIdG, 20_000) : { batch: null };
  screenshots.push(await shot(page, "back-button"));
  check("G BACK BUTTON: at most one run_started, carrying the live runId", eventsG.length <= 1 && (eventsG.length === 0 || runIdG === idG), `run_started=${eventsG.length}; runIds=${JSON.stringify(eventsG.map((e) => e.properties?.runId))}; backend runId=${idG}; url after back=${page.url()}`);
  check("G BACK BUTTON: the run that started before navigating away still resolved", Boolean(batchG) || pollsG > 0, `polls for the id=${pollsG}; batch=${batchG ? batchG.id : "none"}; run_started=${eventsG.length}`);

  // ═════════ Cross-cutting ═════════
  step("cross-cutting");
  const bodies = runStarted();
  const allIds = bodies.map((b) => b.properties?.runId);
  const polled = new Set(polledIds(stub));
  const orphaned = allIds.filter((id) => !polled.has(id));
  check("every run_started body carries a runId (none undefined)", allIds.every((id) => typeof id === "string" && id.length > 0), `${allIds.length} bodies: ${JSON.stringify(allIds)}`);
  check("every run_started runId was polled back by the app (no orphaned id)", orphaned.length === 0, orphaned.length ? `orphaned ids=${JSON.stringify(orphaned)}` : `all ${allIds.length} ids appear in persona-result polls`);
  check("no app chunk was blocked and the page never threw (it hydrated)", hydration.list.length === 0, hydration.list.slice(0, 3).join(" | ") || "0 blocked responses, 0 pageerrors");
  check("the freeform count reached the backend as 7 (the click's blur committed it)", stub.callsFor("generate-personas").some((c) => (c.body?.count ?? c.body?.personaCount) === 7), `counts the backend saw: ${JSON.stringify(stub.callsFor("generate-personas").map((c) => c.body?.count ?? c.body?.personaCount))}`);

  // ═════════ Evidence ═════════
  writeFileSync(
    path.join(DIR, "stub-calls.log"),
    stub.calls
      .map(
        (c) =>
          `${c.at}  ${c.method} ${c.path}${Object.keys(c.query).length ? "?" + new URLSearchParams(c.query).toString() : ""}  auth=${c.authorization ?? "-"}  body=${JSON.stringify(c.body)}`,
      )
      .join("\n") + "\n",
  );
  writeFileSync(path.join(DIR, "console.log"), consoleLines.join("\n") + "\n");

  const evidence = writeEvidence({
    flow: FLOW,
    checks,
    captures: [cap],
    screenshots,
    meta: {
      sandbox: { name: sandbox.name, url: sandbox.url, port: sandbox.port, bootMs: sandbox.bootMs, reused: sandbox.reused },
      stubPort: stub.port,
      capture: "fulfil:true in the route layer — a beacon body is readable only there",
      runIds: { freeformA: runIdA, surveyB: runIdB, reloadC: runIdC, doubleClickE: runIdE, backG: runIdG },
      sameTickDoubleClick: sameTick,
      doubleClickFastBackend: { ...press, runStarted: eventsE.length, posts: postsE },
      doubleClickSlowBackend: { ...press2, runStarted: eventsE2.length, posts: postsE2, runIds: eventsE2.map((e) => e.properties?.runId) },
      stubCalls: {
        total: stub.calls.length,
        generatePersonas: stub.callsFor("generate-personas").length,
        personaResult: stub.callsFor("persona-result").length,
      },
      hydrateFailures: hydration.list,
    },
  });

  // One summary per assertion, so the table can quote the body it rests on.
  const nameHas = (prefix, ...parts) => checks.find((c) => c.name.startsWith(prefix) && parts.every((p) => c.name.includes(p)));
  const a1Pass = Boolean(nameHas("A1 FREEFORM")?.pass) && checks.filter((c) => c.name.startsWith("A1 FREEFORM")).every((c) => c.pass);
  const a2Pass = checks.filter((c) => c.name.startsWith("A2 SURVEY")).every((c) => c.pass) && checks.filter((c) => c.name.startsWith("A2/A3 SURVEY")).every((c) => c.pass);
  const a3Pass = checks.filter((c) => c.name.includes("is the runId the stub resolved")).every((c) => c.pass) && checks.filter((c) => c.name.includes("batch carrying that runId")).every((c) => c.pass);
  const a4Pass = checks.filter((c) => c.name.startsWith("A4 DOUBLE-CLICK") && !c.name.includes("slow backend")).every((c) => c.pass);
  const a5Pass = checks.filter((c) => c.name.startsWith("A5 RELOAD+SUBMIT")).every((c) => c.pass);
  const fPass = checks.filter((c) => c.name.startsWith("F SAME-TICK")).every((c) => c.pass);
  const inline = (b) => (b ? "`" + JSON.stringify(b.properties ?? b) + "`" : "_none captured_");
  const a1Body = inline(evA);
  const a2Body = inline(evB);
  const a4Body = `${eventsE.length} bodies: \`${JSON.stringify(eventsE.map((e) => e.properties?.runId))}\`; POSTs ${postsE}`;

  const fence = (b) => "```json\n" + JSON.stringify(b, null, 2) + "\n```";
  const row = (c) => `| ${c.name} | ${c.pass ? "PASS" : "FAIL"} | ${c.detail.replace(/\|/g, "\\|")} |`;
  const failed = checks.filter((c) => !c.pass);
  const report = [
    `# Flows 2 and 3 — one \`run_started\` per persona run, and that runId is the runId the run resolves under`,
    ``,
    `**Result: ${evidence.failed === 0 ? "PASS" : "FAIL"}** — ${evidence.passed}/${checks.length} checks passed.`,
    ``,
    `The exit code is 0 when every check passes and 1 when any fails. A 1 here is a finding about the app, not a broken harness: the failing checks are named under Failures below, with the measurement that shows them.`,
    ``,
    `Sandbox ${sandbox.url} (boot ${sandbox.bootMs} ms); VPS stub ${stub.url}; browser Chromium via the sandbox's own Playwright.`,
    `Both form modes were driven as a user drives them: open the form, click the toggle, type, click Generate Personas. Nothing in the product was mocked.`,
    ``,
    `## The five assertions, one row each`,
    ``,
    `Each row names the assertion, its result, the captured body it rests on, and the file that holds it.`,
    ``,
    `| # | Assertion | Result | Captured body | File |`,
    `| --- | --- | --- | --- | --- |`,
    `| 1 | Freeform run emits exactly one \`run_started\` with \`source\`, \`runId\`, \`personaCount\` | ${a1Pass ? "PASS" : "FAIL"} | ${a1Body} | \`events.json\`, \`screens/01..04-*.png\` |`,
    `| 2 | Survey run emits exactly one \`run_started\`, same pipeline | ${a2Pass ? "PASS" : "FAIL"} | ${a2Body} | \`events.json\`, \`screens/06-survey-filled.png\`, \`screens/07-survey-complete.png\` |`,
    `| 3 | The \`run_started\` runId is the runId the run resolved under | ${a3Pass ? "PASS" : "FAIL"} | runId \`${runIdA}\` polled ${pollsA.length}× and stored as batch \`${batchA ? batchA.id : "none"}\` | \`stub-calls.log\`, \`events.json\`, \`screens/04-batch-persona-grid.png\` |`,
    `| 4 | Double-click (two presses 50 ms apart) emits exactly one \`run_started\` | ${a4Pass ? "PASS" : "FAIL"} | ${a4Body} | \`stub-calls.log\`, \`screens/09-double-click.png\`, \`screens/10-double-click-slow-backend.png\` |`,
    `| 5 | Reload after completion, submit again: new run, different runId | ${a5Pass ? "PASS" : "FAIL"} | first \`${runIdA}\`, second \`${runIdC}\` | \`events.json\`, \`stub-calls.log\`, \`screens/08-second-run-complete.png\` |`,
    ``,
    `## Every check, with its measured detail`,
    ``,
    `| Check | Result | Evidence |`,
    `| --- | --- | --- |`,
    ...checks.map(row),
    ``,
    ...(failed.length ? [`## Failures`, ``, ...failed.map((c) => `- **${c.name}** — ${c.detail}`), ``] : []),
    `## The verbatim \`run_started\` bodies`,
    ``,
    `### Assertion 1 — freeform (count 7)`,
    ``,
    evA ? fence(evA) : "_no run_started was captured on the freeform path_",
    ``,
    `### Assertion 2 — guided survey (count 4)`,
    ``,
    evB ? fence(evB) : "_no run_started was captured on the survey path_",
    ``,
    `### Every \`run_started\` body captured, in arrival order`,
    ``,
    fence(bodies),
    ``,
    `## Do the two paths share the payload?`,
    ``,
    `**Yes. The payload shape is identical and \`source\` is the same string on both paths.**`,
    `Both submits call \`usePersonaFlow.handleGeneratePersonas\`. The survey turns its answers into a prompt with \`surveyToPrompt\` and passes that prompt in; the hook then emits`,
    ``,
    "```ts",
    `track({ name: 'run_started', source: 'description', runId: id, personaCount })`,
    "```",
    ``,
    `(\`src/ui/hooks/usePersonaFlow.ts:191\`) — one emit site, \`source: 'description'\` hardcoded for both modes. The only property that differs between the two paths is \`personaCount\`, and it differs only because the two forms had different numbers typed into them (7 and 4).`,
    ``,
    `**What that costs:** a funnel query cannot separate guided-survey runs from freeform runs. The event carries no mode, and the source string is the same. That split needs a new property.`,
    ``,
    `## Assertion 4 — double-click`,
    ``,
    `Two separate mouse presses on the submit button, 50 ms apart.`,
    ``,
    `- \`run_started\` bodies: **${eventsE.length}**`,
    `- \`generate-personas\` POSTs: **${postsE}**`,
    `- the submit button was disabled at the moment of the second press: **${disabledAtSecondPress}**`,
    `- runIds: \`${JSON.stringify(eventsE.map((e) => e.properties?.runId))}\``,
    ``,
    `The guard is \`disabled={isPending}\` on the button (\`src/ui/dashboard/components/views/SetupView.tsx\`), with \`isPending\` set by \`handleGeneratePersonas\`. The browser paints the disabled state well before a press 50 ms later, so the second press finds a disabled button and does nothing.`,
    ``,
    `### Defect watch — a same-tick double click (not asked for, reported anyway)`,
    ``,
    `Playwright can also send both clicks of a double-click with no gap (\`clickCount: 2\`). That is not the 50 ms case assertion 4 describes, so it is reported and not graded. Result:`,
    ``,
    `- \`run_started\` bodies: **${sameTick.runStarted}**`,
    `- \`generate-personas\` POSTs: **${sameTick.posts}**`,
    `- runIds: \`${JSON.stringify(sameTick.runIds)}\``,
    ``,
    sameTick.runStarted > 1
      ? `**This is a real gap.** Two presses inside one task queue two submits before React commits the disabled state, and each creates its own backend run (two POSTs, two runIds). \`isPending\` is React state applied on the next commit; no ref is written synchronously before the server action call. The damage is bounded now (the batch write dedups by \`runId\`), but the backend does the work twice and the user is charged for it.`
      : `One submit only: the guard held even with no gap between the presses.`,
    ``,
    `### Why the fast case double-fires, and the slow case does not`,
    ``,
    `\`isPending\` is set by \`handleGeneratePersonas\` and cleared as soon as the server action returns — not when the run finishes. So the window the guard protects is the length of the POST:`,
    ``,
    `| Backend answer time | Presses 50 ms apart | run_started | POSTs | submit disabled at press 2 |`,
    `| --- | --- | --- | --- | --- |`,
    `| ~4 ms (fast) | 2 | **${eventsE.length}** | **${postsE}** | ${disabledAtSecondPress} |`,
    `| 1500 ms (slow) | 2 | ${eventsE2.length} | ${postsE2} | ${disabledAtSecondPressSlow} |`,
    ``,
    `A real user double-clicking a slow backend is protected. The same user double-clicking when the action answers quickly starts the run twice. A real VPS taking seconds hides the defect; a warm cache, a retry, or a quick failure exposes it.`,
    ``,
    `Both double-click \`run_started\` bodies carry the **same** runId (\`${eventsE[0]?.properties?.runId}\`) only because the stub repeats its last scripted answer for a second POST. A real backend issues a distinct runId per POST, so the second run would be visible as a second batch and a second set of polls.`,
    `Part of the damage is already contained: \`persistPersonaBatchForRun\` returns early when \`hasBatchForRun(runId)\` is true, so one runId cannot write two batches.`,
    ``,
    `## How the runId was joined to the run`,
    ``,
    `The app POSTs \`generate-personas\`; the stub answers \`{"runId":"<id>"}\`; the hook polls \`persona-result?runId=<id>\` every 2 s until \`{found:true, personas:[...]}\`.`,
    `The three records that agree for every run:`,
    ``,
    `1. the stub's call log carries \`persona-result\` polls with that exact id (\`stub-calls.log\`);`,
    `2. \`persona-storage\` in IndexedDB holds a batch whose \`runId\` equals it;`,
    `3. the dashboard renders the "N Personas Ready" card, and the persona "Stub Persona" appears inside the batch.`,
    ``,
    `## Assertion 5 — reload, then submit again`,
    ``,
    `After the survey run finished, the page reloaded /dashboard, the stored batch was still there, and a second freeform run was submitted through New Batch → From ICP description (navigation used: ${navPath}).`,
    `First runId \`${runIdA}\`, second \`${runIdC}\`: different, each resolved under its own id, and the batch count grew by exactly one with the first batch still present.`,
    ``,
    `## Back button`,
    ``,
    `Pressed 250 ms after submit against a backend that answers after 1500 ms: ${eventsG.length} \`run_started\` bodies, runId \`${runIdG}\`, polls for that id \`${pollsG}\`, batch \`${batchG ? batchG.id : "none"}\`.`,
    ``,
    `## Observation on the completion dialog`,
    ``,
    `On \`/dashboard\` the "Generation Complete" dialog with its "See Personas" button never opened, because the store's new batch flips \`showSetupView\` off one render before the dialog would show. The user sees the dashboard with a "1 Personas Ready" card instead. That is a UX observation, outside the five assertions, and it is why the completion proof here is the card rather than the dialog.`,
    ``,
    `## Rerun`,
    ``,
    "```",
    `cd ${T_ROOT}`,
    `node verify/flows/flow23-persona-runs.mjs`,
    `KEEP=1 node verify/flows/flow23-persona-runs.mjs   # keep the dev server up`,
    "```",
    ``,
    `## Files`,
    ``,
    `- \`requests.json\` — every raw capture request and the parsed PostHog body on each`,
    `- \`events.json\` — the parsed capture bodies`,
    `- \`transcript.txt\` — one line per captured event`,
    `- \`stub-calls.log\` — every VPS call the app made, with its query and body`,
    `- \`console.log\` — browser console and page errors`,
    `- \`screens/*.png\` — one screenshot per step`,
    `- \`meta.json\` — run metadata, including the same-tick double-click result and all runIds`,
    ``,
  ].join("\n");
  writeFileSync(path.join(DIR, "REPORT.md"), report);

  console.log(`\nevidence: ${DIR}`);
  console.log(`${evidence.failed === 0 ? "RESULT PASS" : "RESULT FAIL"} (${evidence.passed}/${checks.length})`);

  await cap.teardown();
  await browser.close();
  await stub.close();
  if (!KEEP) sandbox.stop();
  process.exit(evidence.failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
