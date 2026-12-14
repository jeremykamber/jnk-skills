/**
 * Adversarial probe for the submit guard in `usePersonaFlow`.
 *
 * This is not the acceptance script — `flow23-persona-runs.mjs` is. This one
 * hunts the ways the guard could be wrong in the OTHER direction: stuck,
 * released too early, or leaking a second run after a reload.
 *
 *   KYND_APP=verify/app-fixed VERIFY_PORT_OFFSET=600 node verify/flows/guard-probe.mjs
 *
 * Exits 0 only when every probe passes.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture } from "../harness/capture.mjs";
import { stubPersona, personaResult } from "../harness/fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const DIR = path.join(EVIDENCE, "guard-probe");
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail: String(detail ?? "") });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `\n        ${detail}` : ""}`);
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  const stub = await createStub({ port: stubPortForName("persona") });
  const sandbox = await createSandbox({ name: "persona", posthogKey: "phc_test", stub });
  console.log(`sandbox ${sandbox.url} (reused=${sandbox.reused}); stub ${stub.url}`);
  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const cap = attachCapture(page);
  const lines = [];
  page.on("console", (m) => lines.push(`${m.type()}: ${m.text()}`.slice(0, 300)));
  page.on("pageerror", (e) => lines.push(`pageerror: ${e.message}`));

  const NEW = `${sandbox.url}/dashboard/new`;
  const runStarted = () => cap.bodiesFor("run_started");

  /** Open the freeform form, fill it, and wait for the submit to enable. */
  async function openFreeform(text, count = 2) {
    await page.goto(NEW, { waitUntil: "domcontentloaded" });
    const toggle = page.getByRole("button", { name: "use a freeform description instead" });
    const heading = page.getByRole("heading", { name: "Audience Description" });
    for (let i = 0; i < 12; i += 1) {
      if (await heading.isVisible().catch(() => false)) break;
      await toggle.click({ timeout: 3000 }).catch(() => {});
      await sleep(400);
    }
    const prompt = page.locator("textarea").first();
    await prompt.waitFor({ state: "visible", timeout: 20_000 });
    const submit = page.getByRole("button", { name: /^Generate Personas$/ });
    for (let i = 0; i < 8; i += 1) {
      await prompt.fill(text).catch(() => {});
      await page.locator("#persona-count").fill(String(count)).catch(() => {});
      const disabled = await submit.isDisabled().catch(() => true);
      if (!disabled) break;
      await sleep(300);
    }
    return submit;
  }



  // ── 1. An unsettled run holds the guard, however long the action took ──
  // The stub answers `found:false` forever, and the last queue entry repeats, so
  // the run never settles: only a terminal state can free the form.
  stub.setQueue("generate-personas", [{ runId: "pt-probe-long-1" }]);
  stub.setQueue("persona-result", [{ found: false }]);
  stub.setQueue("analyze-progress", [{ found: false }]);
  let before = runStarted().length;
  let postsBefore = stub.callsFor("generate-personas").length;
  let submit = await openFreeform("Probe one: the run outlives the request.");
  await submit.click();
  await sleep(5000); // the action returned after ~30 ms; five seconds later the run is still open
  // While `isPending` the button renders "Generating...", so locate it by role
  // and read its label: the label itself is the visible proof the guard is on.
  const guarded = page.getByRole("button", { name: /Generating|Generate Personas$/ }).first();
  const mid = await guarded.evaluate((b) => ({ disabled: b.disabled, label: b.textContent.trim() }));
  const pollsMid = stub.callsFor("persona-result").filter((c) => c.query?.runId === "pt-probe-long-1").length;
  check("1 an unsettled run keeps the submit disabled long after the action returned", mid.disabled === true, `disabled=${mid.disabled} after 5000 ms; label="${mid.label}"; polls for the run=${pollsMid}`);
  // A real user cannot press a disabled button; this proves the handler refuses too.
  await guarded.click({ force: true }).catch(() => {});
  await sleep(2500);
  const posts1 = stub.callsFor("generate-personas").length - postsBefore;
  const started1 = runStarted().slice(before);
  const pollsAfter = stub.callsFor("persona-result").filter((c) => c.query?.runId === "pt-probe-long-1").length;
  check("1 a forced press during an unsettled run starts no second run", posts1 === 1 && started1.length === 1 && pollsAfter > pollsMid, `POSTs=${posts1}; run_started=${started1.length}; ids=${JSON.stringify(started1.map((e) => e.properties?.runId))}; the one run kept polling (${pollsMid} -> ${pollsAfter})`);
  await page.screenshot({ path: path.join(DIR, "1-long-run.png") }).catch(() => {});

  // ── 2. A terminal state releases the guard, in the same form ──
  // Same page, same mounted hook: the first run is now settled by its result,
  // so the form must free itself and accept a second run.
  stub.setQueue("persona-result", [personaResult({ personas: [stubPersona()] })]);
  const freed = await (async () => {
    for (let i = 0; i < 40; i += 1) {
      await sleep(500);
      const btn = page.getByRole("button", { name: /Generating|Generate Personas$/ }).first();
      const state = await btn.evaluate((b) => ({ disabled: b.disabled, label: b.textContent.trim() })).catch(() => null);
      if (state && !state.disabled && /^Generate Personas$/.test(state.label)) return state;
    }
    return null;
  })();
  check("2 the run's terminal state releases the form in place", Boolean(freed), freed ? `after the result arrived the button reads "${freed.label}" and is enabled` : "the button never returned to an enabled \"Generate Personas\"");
  postsBefore = stub.callsFor("generate-personas").length;
  before = runStarted().length;
  if (freed) {
    await page.getByRole("button", { name: /^Generate Personas$/ }).first().click();
    await sleep(4000);
    const started2 = runStarted().slice(before);
    const posts2 = stub.callsFor("generate-personas").length - postsBefore;
    check("2 a new run is accepted after the previous run settled", started2.length === 1 && posts2 === 1, `run_started=${started2.length}; POSTs=${posts2}; ids=${JSON.stringify(started2.map((e) => e.properties?.runId))}`);
  } else {
    check("2 a new run is accepted after the previous run settled", false, "skipped: the form never freed itself");
  }
  await page.screenshot({ path: path.join(DIR, "2-released.png") }).catch(() => {});

  // ── 3. Reload mid-run: a fresh page must accept a new submit (no stuck guard) ──
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  stub.setQueue("generate-personas", [{ body: { runId: "pt-probe-reload-1" }, delayMs: 1200 }]);
  stub.setQueue("persona-result", [{ found: false }, { found: false }, { found: false }, personaResult({ personas: [stubPersona()] })]);
  submit = await openFreeform("Probe three: reload while the run is in flight.");
  await submit.click();
  await sleep(250);
  await page.reload({ waitUntil: "domcontentloaded" });
  const submitAfterReload = await openFreeform("Probe three: submit again after the reload.");
  check("3 a reload mid-run leaves the form usable (the guard is per page, not persisted)", !(await submitAfterReload.isDisabled()), `disabled=${await submitAfterReload.isDisabled()}`);

  // ── 4. A failed run releases the guard: ERROR is terminal ──
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  stub.setQueue("generate-personas", [{ runId: "pt-probe-error-1" }]);
  stub.setQueue("persona-result", [{ found: true, error: "Generation failed on the backend." }]);
  submit = await openFreeform("Probe four: the backend fails the run.");
  await submit.click();
  const freedAfterError = await (async () => {
    for (let i = 0; i < 30; i += 1) {
      await sleep(500);
      const label = await page.getByRole("button", { name: /^Generate Personas$/ }).count().catch(() => 0);
      if (label > 0 && !(await page.getByRole("button", { name: /^Generate Personas$/ }).first().isDisabled().catch(() => true))) return true;
    }
    return false;
  })();
  const errorShown = await page.getByText(/Generation failed on the backend|timed out|failed/i).count().catch(() => 0);
  const shot = path.join(DIR, "4-error-released.png");
  await page.screenshot({ path: shot }).catch(() => {});
  check("4 a failed run releases the submit guard and shows the error", freedAfterError && errorShown > 0, `submit usable again=${freedAfterError}; error text nodes=${errorShown}; screenshot=${shot}`);

  // ── 5. The survey path gets the same guard: double-click its submit ──
  await page.goto(NEW, { waitUntil: "domcontentloaded" });
  stub.setQueue("generate-personas", [{ runId: "pt-probe-survey-1" }, { runId: "pt-probe-survey-2" }]);
  stub.setQueue("persona-result", [
    { found: false }, { found: false }, { found: false },
    personaResult({ personas: [stubPersona()] }),
  ]);
  await page.getByText("Who are you targeting?").waitFor({ state: "visible", timeout: 40_000 });
  const audience = page.getByPlaceholder("e.g. Small business owners, Frontend engineers, HR managers");
  const picks = ["Save time", "Too much manual work", "Spreadsheet", "Price", "I have talked to a few", "Landing pages"];
  const surveySubmit = page.getByRole("button", { name: /^Generate Personas/ });
  let surveyReady = false;
  for (let round = 0; round < 8 && !surveyReady; round += 1) {
    await audience.fill("HR managers at mid-size firms").catch(() => {});
    await page.locator("#persona-count").fill("2").catch(() => {});
    for (const pick of picks) {
      const b = page.getByRole("button", { name: new RegExp(`^[✓● ]*${pick}$`) }).first();
      for (let i = 0; i < 20; i += 1) {
        await b.click({ timeout: 2000 }).catch(() => {});
        if (/^[✓●]/.test((await b.innerText().catch(() => "")).trim())) break;
        await sleep(200);
      }
    }
    surveyReady = !(await surveySubmit.isDisabled().catch(() => true));
    if (!surveyReady) await sleep(500);
  }
  postsBefore = stub.callsFor("generate-personas").length;
  before = runStarted().length;
  await surveySubmit.click({ clickCount: 2, delay: 50 });
  await sleep(9000);
  const surveyStarted = runStarted().slice(before);
  const surveyPosts = stub.callsFor("generate-personas").length - postsBefore;
  await page.screenshot({ path: path.join(DIR, "5-survey-double-click.png") }).catch(() => {});
  check("5 a survey double-click starts exactly one run", surveyReady && surveyPosts === 1 && surveyStarted.length === 1, `survey ready=${surveyReady}; POSTs=${surveyPosts}; run_started=${surveyStarted.length}; ids=${JSON.stringify(surveyStarted.map((e) => e.properties?.runId))}`);

  await sleep(500);
  await browser.close();
  await stub.close();
  if (!process.env.KEEP) sandbox.stop();
  writeFileSync(path.join(DIR, "console.log"), lines.join("\n"));
  const failed = checks.filter((c) => !c.pass);
  writeFileSync(path.join(DIR, "probe.json"), JSON.stringify({ checks }, null, 2));
  console.log(`\n${failed.length === 0 ? "PROBE PASS" : "PROBE FAIL"} (${checks.length - failed.length}/${checks.length})`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
