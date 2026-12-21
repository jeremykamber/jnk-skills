/**
 * Is this sandbox worth driving? Checks the things that silently waste a run:
 * the wrong port, an env file that does not match the expected configuration, a
 * server that is up but serving a dead page, and a page with an error dialog.
 *
 * All from the harness itself, so a worker runs one command before a drive:
 *
 *   node verify/harness/doctor.mjs landing
 *
 * or in code:
 *
 *   const report = await doctor({ name: "landing", stub });
 *   if (!report.ok) throw new Error(report.summary());
 *
 * Exit code is 0 only when every check passes.
 */
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";

import { sandboxDir, portForName, stubPortForName, envLinesFor } from "./sandbox.mjs";

/**
 * Check a running sandbox. `stub` is optional; pass it to also confirm the stub
 * port the env points at is the one this process serves.
 */
export async function doctor({ name, posthogKey, funnelEndpoint, stub, url } = {}) {
  const checks = [];
  const dir = sandboxDir(name);
  const port = portForName(name);
  const base = url ?? `http://localhost:${port}`;

  const push = (check, pass, detail) => checks.push({ check, pass: Boolean(pass), detail });

  push(`sandbox directory exists for "${name}"`, existsSync(dir), dir);
  push("reserved port is the one this name owns", base.endsWith(`:${port}`) || base.includes(`:${port}`), `${base} vs reserved ${port}`);

  // The env file must hold exactly what this sandbox was built with. The
  // sandbox records those lines in .sandbox.json, so compare against that and
  // the caller does not have to restate the configuration.
  const envPath = path.join(dir, ".env");
  let envOk = false;
  let envDetail = "no .env";
  if (existsSync(envPath)) {
    const actual = readFileSync(envPath, "utf8").trim().split("\n");
    let expected = null;
    try {
      expected = JSON.parse(readFileSync(path.join(dir, ".sandbox.json"), "utf8")).env ?? null;
    } catch {}
    if (!expected) {
      expected = envLinesFor({ posthogKey, funnelEndpoint, stubPort: stub?.port ?? stubPortForName(name) });
    }
    envOk = JSON.stringify(actual) === JSON.stringify(expected);
    envDetail = envOk ? `${actual.length} lines match the sandbox record` : `want ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`;
  }
  push("the sandbox .env matches the configuration it was built with", envOk, envDetail);

  // A server that answers 200 can still serve a page that never hydrates.
  let status = 0;
  try {
    status = (await fetch(base, { signal: AbortSignal.timeout(5000), redirect: "manual" })).status;
  } catch {}
  push("the app answers HTTP 200 on its own URL", status === 200, `HTTP ${status}`);

  let html = "";
  try {
    html = await (await fetch(base, { signal: AbortSignal.timeout(5000) })).text();
  } catch {}
  push("the served HTML is a real page, not an error shell", html.length > 2000 && !html.includes("__next_error__"), `${html.length} bytes`);

  if (stub) {
    push("the stub this process serves is the port the env points at", readFileSync(envPath, "utf8").includes(`:${stub.port}`), `stub ${stub.port}`);
  }

  const ok = checks.every((c) => c.pass);
  return {
    name,
    url: base,
    ok,
    checks,
    summary() {
      return checks.map((c) => `${c.pass ? "PASS" : "FAIL"}  ${c.check} — ${c.detail}`).join("\n");
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const name = process.argv[2] || "default";
  const report = await doctor({ name });
  console.log(report.summary());
  console.log(report.ok ? `PASS  ${name} is worth driving` : `FAIL  ${name} is not ready`);
  process.exit(report.ok ? 0 : 1);
}
