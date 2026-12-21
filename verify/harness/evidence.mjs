/**
 * Writes one flow's evidence to `verify/evidence/<flow>/`.
 *
 * A screenshot is not proof: it shows the pixels, not the wire. The proof is
 * the parsed capture body. So each flow writes:
 *
 *   events.json    parsed capture bodies, exactly as the browser sent them
 *   requests.json  every raw request record, including failed parses
 *   transcript.txt one line per event: event, distinct_id, runId, cta,
 *                  timestamp, delivery mechanism
 *   report.md      a PASS/FAIL table with the check, its result and the
 *                  evidence that produced it
 *   *.png          screenshots, when the flow took any
 *   meta.json      sandbox url, ports, boot time, which mechanism saw a beacon
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EVIDENCE } from "./sandbox.mjs";

/** Fields lifted from a PostHog body onto one transcript line. */
function transcriptLine(body, index) {
  const props = body?.properties ?? {};
  const parts = [
    `#${String(index + 1).padStart(2, "0")}`,
    `event=${body?.event ?? "(unparsed)"}`,
    `distinct_id=${body?.distinct_id ?? "-"}`,
    `runId=${props.runId ?? "-"}`,
    `cta=${props.cta ?? "-"}`,
    `source=${props.source ?? "-"}`,
    props.reason ? `reason="${props.reason}"` : null,
    props.personaCount !== undefined ? `personaCount=${props.personaCount}` : null,
    `timestamp=${body?.timestamp ?? "-"}`,
    `delivery=${(body?._sources ?? (body?._source ? [body._source] : [])).join("+") || "-"}`,
  ].filter(Boolean);
  return parts.join("  ");
}

/**
 * `checks` is an array of { name, pass, detail }. `captures` is a capture
 * handle ({ events, requests }) or null. `screenshots` is an array of
 * { name, path } already on disk.
 */
export function writeEvidence({ flow, checks = [], captures = [], screenshots = [], meta = {} }) {
  const dir = path.join(EVIDENCE, flow);
  mkdirSync(dir, { recursive: true });

  const events = captures.flatMap((c) => c.events ?? []);
  const requests = captures.flatMap((c) => c.requests ?? []);

  writeFileSync(path.join(dir, "events.json"), JSON.stringify(events, null, 2) + "\n");
  writeFileSync(path.join(dir, "requests.json"), JSON.stringify(requests, null, 2) + "\n");

  const transcript = [
    `flow: ${flow}`,
    `written: ${new Date().toISOString()}`,
    `captured events: ${events.length}`,
    `raw capture requests: ${requests.length}`,
    `capture mechanisms per request: ${[...new Set(requests.map((r) => (r.sources ?? []).join("+")))].join(", ") || "none"}`,
    "",
    ...events.map(transcriptLine),
    "",
  ].join("\n");
  writeFileSync(path.join(dir, "transcript.txt"), transcript + "\n");

  const passed = checks.filter((c) => c.pass).length;
  const failed = checks.length - passed;
  const table = [
    `# ${flow}`,
    "",
    `Result: **${failed === 0 ? "PASS" : "FAIL"}** (${passed}/${checks.length} checks)`,
    "",
    "| Check | Result | Evidence |",
    "| --- | --- | --- |",
    ...checks.map((c) => `| ${c.name} | ${c.pass ? "PASS" : "FAIL"} | ${String(c.detail ?? "").replace(/\|/g, "\\|")} |`),
    "",
    `Events captured: ${events.length}. Raw capture requests: ${requests.length}.`,
    "",
    `Full bodies: events.json. Raw requests: requests.json. One line per event: transcript.txt.`,
    "",
    "`delivery` names the capture mechanisms that saw the request. Both mechanisms",
    "are recorded on purpose: `request` comes from Playwright's network events and",
    "`route` from the interception layer, and a `navigator.sendBeacon` appears in",
    "both. Route fulfilment answers 200, so a captured request does not reach the",
    "stub server: this file, not the stub's call log, is the record of a funnel event.",
  ].join("\n");
  writeFileSync(path.join(dir, "report.md"), table + "\n");

  writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ flow, writtenAt: new Date().toISOString(), ...meta }, null, 2) + "\n");

  return { dir, passed, failed, events, requests, screenshots };
}

export { EVIDENCE };
