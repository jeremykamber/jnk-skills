/**
 * Proves the stub can drive a persona run through real client code: the
 * dashboard form, the server action, `POST /api/vps/generate-personas`, and the
 * polling that follows it. Three terminal shapes are exercised, each scripted
 * on the stub and observed in the real app:
 *
 *   COMPLETED  a persona-result carrying personas[]
 *   ERROR      a persona-result carrying an `error` field
 *   CANCELLED  no result at all; nothing renders and no completion is claimed
 *
 * This is the harness's own proof that the flow workers can produce any
 * terminal state with real client code and no LLM tokens. It does not verify
 * the funnel beyond `run_started`, which the same click emits.
 *
 * Run from the task root:  node verify/flows/stub-contract.mjs
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

import { createStub } from "../harness/stub.mjs";
import { createSandbox, stubPortForName, EVIDENCE } from "../harness/sandbox.mjs";
import { attachCapture } from "../harness/capture.mjs";
import { writeEvidence } from "../harness/evidence.mjs";
import { stubPersona, personaResult } from "../harness/fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T_ROOT = path.resolve(HERE, "..", "..");
const SHOTS = path.join(EVIDENCE, "stub-contract", "screens");
const require = createRequire(path.join(T_ROOT, "verify", "harness", "stub.mjs"));

const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const stub = await createStub({ port: stubPortForName("default") });
  const sandbox = await createSandbox({ name: "default", posthogKey: "phc_test", stub });

  const { chromium } = require(path.join(sandbox.dir, "node_modules", "playwright"));
  const browser = await chromium.launch();
  const captures = [];

  /** Drive one run. `result` is what persona-result answers; null never answers. */
  async function drive({ label, result, expect }) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cap = attachCapture(page);
    captures.push(cap);

    await page.goto(sandbox.url + "/dashboard", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /use a freeform description instead/i }).click();
    const ta = page.locator('textarea[placeholder*="B2B SaaS Founders"]');
    await ta.waitFor({ state: "visible", timeout: 20_000 });
    await ta.fill(`stub run ${label} ${Date.now()}`);

    const runId = `run-${label}-${Date.now()}`;
    stub.setQueue("generate-personas", [{ runId }]);
    stub.setQueue("persona-result", result ? [result] : [{ found: false }]);

    const before = stub.callsFor("generate-personas").length;
    await page.getByRole("button", { name: /^Generate Personas$/ }).click();

    // The server action must reach the stub with a JSON body and a bearer token.
    const postDeadline = Date.now() + 20_000;
    let post = null;
    while (Date.now() < postDeadline && !post) {
      const posts = stub.callsFor("generate-personas");
      if (posts.length > before) post = posts[posts.length - 1];
      else await page.waitForTimeout(200);
    }
    check(`[${label}] the server action POSTed generate-personas to the stub`, Boolean(post), post ? `${post.method} ${post.path}` : "no call");
    check(`[${label}] the POST body carried personaDescription`, Boolean(post?.body?.personaDescription), JSON.stringify(post?.body ?? null).slice(0, 140));
    check(`[${label}] the POST carried the bearer token from .env`, post?.authorization === "Bearer verify", String(post?.authorization));

    // Wait for the poller to call persona-result with that runId.
    const pollDeadline = Date.now() + 25_000;
    let polled = [];
    while (Date.now() < pollDeadline) {
      polled = stub.callsFor("persona-result").filter((c) => c.query.runId === runId);
      if (polled.length > 0) break;
      await page.waitForTimeout(250);
    }
    check(`[${label}] the client polled persona-result with ?runId=`, polled.length > 0, `${polled.length} poll(s) for ${runId}`);
    check(`[${label}] the poll carried the bearer token`, polled[0]?.authorization === "Bearer verify", String(polled[0]?.authorization));

    if (expect === "COMPLETED") {
      // A completed run announces itself with a toast that links to the batch.
      // The dashboard root keeps showing the batch list, so the toast is the
      // first observable proof; opening the batch proves the persona itself.
      const toast = page.getByText(/personas? ready/i).first();
      const sawToast = await toast
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      check(`[${label}] a completion toast appeared`, sawToast, sawToast ? (await toast.innerText()).replace(/\n+/g, " ") : "no toast");

      // "View Batch" only navigates to /dashboard, which is the batch list. The
      // persona is one click deeper: a batch card is a role="button" div that
      // sets the active batch. So open the card, then assert the persona.
      await page.getByRole("button", { name: /view batch/i }).click().catch(() => {});
      await page.waitForTimeout(1500);
      const card = page.getByRole("button", { name: /personas · from /i }).first();
      const cardFound = await card.waitFor({ state: "visible", timeout: 15_000 }).then(() => true).catch(() => false);
      check(`[${label}] the completed batch appears as a card on the dashboard`, cardFound, cardFound ? (await card.innerText()).replace(/\n+/g, " ") : "no batch card");

      if (cardFound) await card.click();
      const rendered = await page
        .getByText("Stub Persona", { exact: false })
        .first()
        .waitFor({ state: "visible", timeout: 20_000 })
        .then(() => true)
        .catch(() => false);
      check(`[${label}] the returned persona rendered after opening the batch`, rendered, rendered ? `url ${page.url()}` : "persona not visible");
      check(`[${label}] the stub persona's own fields rendered (occupation)`, (await page.getByText("Marketing lead", { exact: false }).count()) > 0, "found occupation text");
      await page.screenshot({ path: path.join(SHOTS, `${label}-batch.png`), fullPage: false });
    } else if (expect === "ERROR") {
      const ok = await page
        .getByText(/stub says no/i)
        .first()
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      check(`[${label}] the stub error surfaced in the UI`, ok, "found the error text");
    } else {
      // No answer ever arrives: nothing renders, and the client never claims done.
      await page.waitForTimeout(5000);
      const polls = stub.callsFor("persona-result").filter((c) => c.query.runId === runId).length;
      const rendered = await page.getByText("Stub Persona").count();
      check(`[${label}] nothing rendered when no result arrived`, rendered === 0, `${polls} poll(s), ${rendered} persona card(s)`);
      check(`[${label}] no completion toast was claimed`, (await page.getByText(/personas? ready/i).count()) === 0, "no toast");
      check(`[${label}] the client kept polling instead of inventing a result`, polls > 0, `${polls} poll(s)`);
    }

    const started = cap.bodiesFor("run_started");
    // The batch LABEL is deliberately generic here: `resolveBatchLabel` asks an
    // LLM to name the batch, and that call does not run against the stub, so the
    // app falls back to "Personas from interviews". The label is cosmetic and not
    // asserted. Tell the flow workers with a note if a label ever gates a check.
    check(`[${label}] the click emitted run_started with source=description`, started.some((e) => e.properties?.source === "description"), `${started.length} run_started body(ies)`);

    const shot = path.join(SHOTS, `${label}.png`);
    await page.screenshot({ path: shot, fullPage: false });
    await cap.teardown();
    await page.close().catch(() => {});
    await context.close().catch(() => {});
    return shot;
  }

  const screenshots = [];
  screenshots.push({
    name: "completed",
    path: await drive({ label: "completed", result: personaResult(), expect: "COMPLETED" }),
  });
  screenshots.push({
    name: "error",
    path: await drive({ label: "error", result: { found: true, personas: [], error: "stub says no", completedAt: new Date().toISOString() }, expect: "ERROR" }),
  });
  screenshots.push({ name: "cancelled", path: await drive({ label: "cancelled", result: null, expect: "CANCELLED" }) });

  await browser.close().catch(() => {});

  const result = writeEvidence({
    flow: "stub-contract",
    checks,
    captures,
    screenshots,
    meta: {
      sandbox: { name: sandbox.name, port: sandbox.port, url: sandbox.url, bootMs: sandbox.bootMs, reused: sandbox.reused },
      stub: { port: stub.port, vpsCalls: stub.calls.length },
      note: "Route fulfilment answers the capture endpoint, so funnel events are recorded by the capture handle, not by stub.calls.",
      startedAt: new Date().toISOString(),
    },
  });

  await stub.close();
  const failed = checks.filter((c) => !c.pass);
  console.log("");
  console.log(`evidence: ${path.relative(T_ROOT, result.dir)}/`);
  console.log(failed.length === 0 ? `PASS  stub contract (${checks.length}/${checks.length})` : `FAIL  stub contract (${checks.length - failed.length}/${checks.length})`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`FAIL  stub contract threw: ${err?.stack ?? err}`);
  process.exit(1);
});
