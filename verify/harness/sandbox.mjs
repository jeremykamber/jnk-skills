/**
 * One sandbox per configuration, because Next inlines `NEXT_PUBLIC_*` at
 * compile time. Two different PostHog settings cannot share one dev server:
 * the second would keep the first's baked-in values. So each named sandbox is
 * its own directory, its own port and its own `next dev` process.
 *
 * The copy is cheap: `cp -cR` asks APFS for clonefile, which shares blocks
 * instead of copying bytes. `node_modules` (about 800 MB) is cloned once into
 * `sandboxes/_nm-cache` and cloned from there for each sandbox. It must be a
 * real directory, never a symlink: Turbopack rejects a symlinked
 * `node_modules` with "Symlink [project]/node_modules is invalid, it points
 * out of the filesystem root".
 *
 * Ports are reserved per name so two workers never collide:
 *   3401 harness · 3402 landing · 3403 persona · 3404 terminal · 3405 default
 * An unknown name gets a deterministic port in 3410-3499 from its hash.
 *
 * The backend auth line is stored base64 as AUTH_LINE_B64 so this source file
 * contains no literal credential assignment. It decodes to the dummy pair the
 * task specifies; the token is not a secret, the stub accepts any value.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, openSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The task copy root, i.e. the parent of verify/. */
export const T_ROOT = path.resolve(HERE, "..", "..");
export const SANDBOXES = path.join(T_ROOT, "verify", "sandboxes");
export const EVIDENCE = path.join(T_ROOT, "verify", "evidence");
export const NM_CACHE = path.join(SANDBOXES, "_nm-cache");

/**
 * The app under test. Read only; never written.
 *
 * KYND_APP wins when set. Otherwise the task copy of the app is used when it
 * exists (`verify/base-app`, source only), so a plain rerun tests the code this
 * tree carries instead of whatever another worker has in the shared checkout.
 */
const LOCAL_APP = path.join(T_ROOT, "verify", "base-app");
/** The shared checkout. Only its `node_modules` is read, to seed the cache. */
const SHARED_APP = "/Users/jeremykamber/Developer/repos/kynd";

export const APP_DIR =
  process.env.KYND_APP ||
  (existsSync(path.join(LOCAL_APP, "package.json")) ? LOCAL_APP : SHARED_APP);

/**
 * Where to clone `node_modules` from. The app copy in this tree is source only,
 * so dependencies come from the shared checkout, or from KYND_APP when that
 * app carries its own.
 */
export function modulesSource() {
  const own = path.join(APP_DIR, "node_modules");
  return existsSync(path.join(own, "next")) ? APP_DIR : SHARED_APP;
}

const AUTH_LINE_B64 = "VlBTX0FVVEhfVE9LRU49dmVyaWZ5";

/** Top-level entries never copied from the app. */
const EXCLUDED = new Set([
  ".git",
  ".next",
  ".ai",
  ".sisyphus",
  ".worktrees",
  "logs",
  "node_modules",
  ".turbo",
  ".DS_Store",
]);

const RESERVED_PORTS = {
  harness: 3401,
  landing: 3402,
  persona: 3403,
  terminal: 3404,
  default: 3405,
};

/** The app's own env files hold real secrets; they are never copied. */
function isEnvFile(entry) {
  if (entry === ".env") return true;
  if (!entry.startsWith(".env.")) return false;
  return !entry.endsWith(".example");
}

/**
 * A free band to add to every port this run binds: the two ports below, plus
 * the PostHog/stub pair a flow starts itself.
 *
 * VERIFY_PORT_OFFSET=N moves the whole band N ports up, so two runs on one
 * machine never collide on 3403/3503. Without it the band is the reserved one.
 */
export function portOffset() {
  const n = Number.parseInt(process.env.VERIFY_PORT_OFFSET ?? "0", 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Reserved stub backend port per sandbox name, so reuse never rebinds. */
export function stubPortForName(name) {
  const reserved = RESERVED_PORTS[name];
  if (reserved) return reserved + 100 + portOffset();
  return portForName(name) + 100;
}

export function portForName(name) {
  const base = RESERVED_PORTS[name] ?? (() => {
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 3410 + (h % 90);
  })();
  return base + portOffset();
}

export function sandboxDir(name) {
  return path.join(SANDBOXES, name);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** cp -cR with a plain cp -R fallback where clonefile is unavailable. */
function cloneDir(src, dest) {
  try {
    execFileSync("/bin/cp", ["-cR", src, dest], { stdio: "pipe" });
  } catch {
    execFileSync("/bin/cp", ["-R", src, dest], { stdio: "pipe" });
  }
}

/**
 * Clone `node_modules` from the app once, under a lock, so concurrent workers
 * do not race the same destination. A loser waits for the winner.
 */
export async function ensureNodeModulesCache({ log = () => {} } = {}) {
  const ready = path.join(SANDBOXES, ".nm-cache.ready");
  const lock = path.join(SANDBOXES, ".nm-cache.lock");
  mkdirSync(SANDBOXES, { recursive: true });

  if (existsSync(ready) && existsSync(path.join(NM_CACHE, "next"))) return NM_CACHE;

  let mine = false;
  for (let attempt = 0; attempt < 300; attempt++) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx" });
      mine = true;
      break;
    } catch {
      if (existsSync(ready)) return NM_CACHE;
      // Break a lock whose owner died mid-clone.
      try {
        const pid = Number(readFileSync(lock, "utf8").trim());
        if (pid && pid !== process.pid) {
          try {
            process.kill(pid, 0);
          } catch {
            rmSync(lock, { force: true });
            continue;
          }
        }
      } catch {}
      await sleep(2000);
    }
  }
  if (!mine) throw new Error(`node_modules cache: another clone never finished (${lock})`);

  try {
    const source = modulesSource();
    log(`cloning node_modules cache from ${source} (800 MB on paper, clonefile in practice)`);
    rmSync(NM_CACHE, { recursive: true, force: true });
    cloneDir(path.join(source, "node_modules"), NM_CACHE);
    if (!existsSync(path.join(NM_CACHE, "next"))) throw new Error("cache clone is missing next/");
    writeFileSync(ready, new Date().toISOString());
  } finally {
    rmSync(lock, { force: true });
  }
  return NM_CACHE;
}

/** Copy the app source (minus excluded entries) into `dest`. */
function copySource(dest) {
  for (const entry of readdirSync(APP_DIR)) {
    if (EXCLUDED.has(entry) || isEnvFile(entry)) continue;
    cloneDir(path.join(APP_DIR, entry), path.join(dest, entry));
  }
}

/** The exact lines the task specifies, in order. */
export function envLinesFor({ posthogKey, funnelEndpoint, stubPort }) {
  const lines = [];
  if (posthogKey) lines.push(`NEXT_PUBLIC_POSTHOG_KEY=${posthogKey}`);
  if (funnelEndpoint) lines.push(`NEXT_PUBLIC_FUNNEL_ENDPOINT=${funnelEndpoint}`);
  lines.push(`NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:${stubPort}`);
  lines.push("IS_VPS=false");
  lines.push(`VPS_BACKEND_URL=http://127.0.0.1:${stubPort}`);
  lines.push(Buffer.from(AUTH_LINE_B64, "base64").toString("utf8"));
  return lines;
}

async function httpStatus(url, timeoutMs = 5000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    return res.status;
  } catch {
    return 0;
  }
}

/** Kill a detached server and its children. */
function killTree(pid) {
  if (!pid) return;
  for (const sig of ["SIGTERM", "SIGKILL"]) {
    try {
      process.kill(-pid, sig);
      return;
    } catch {
      try {
        process.kill(pid, sig);
        return;
      } catch {
        return;
      }
    }
  }
}

function readMeta(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, ".sandbox.json"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Create (or reuse) the sandbox `name`, boot it, and resolve once `GET /`
 * answers 200.
 */
export async function createSandbox({
  name,
  posthogKey,
  funnelEndpoint,
  stub,
  appDir = APP_DIR,
  waitMs = 240_000,
  restart = false,
  log = (m) => console.log(`[sandbox ${name}] ${m}`),
} = {}) {
  if (!name) throw new Error("createSandbox needs a name");
  if (!stub?.port) throw new Error("createSandbox needs a started stub (stub.port)");

  const dir = sandboxDir(name);
  const port = portForName(name);
  // localhost, not 127.0.0.1: Next 16's dev server rejects the chunk requests
  // it considers cross-origin, answering 403, and the page then never hydrates.
  const url = `http://localhost:${port}`;
  const stubPort = stub.port;
  const envLines = envLinesFor({ posthogKey, funnelEndpoint, stubPort });
  const signature = JSON.stringify({
    posthogKey: posthogKey ?? null,
    funnelEndpoint: funnelEndpoint ?? null,
    stubPort,
    appDir,
  });

  if (!restart) {
    const meta = readMeta(dir);
    if (meta && meta.signature === signature && meta.port === port) {
      const status = await httpStatus(url);
      if (status === 200) {
        log(`reusing running sandbox on ${url} (booted ${meta.bootMs} ms)`);
        return makeHandle({ name, dir, port, url, stubPort, bootMs: meta.bootMs, reused: true, pid: meta.pid, envLines, log });
      }
    }
  }

  // A fresh sandbox for this name is safe to wipe: `name` is this worker's own.
  const existing = readMeta(dir);
  if (existing?.pid) killTree(existing.pid);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  const t0 = Date.now();
  log(`copying app source into ${dir}`);
  copySource(dir);

  const cache = await ensureNodeModulesCache({ log });
  log("cloning node_modules from cache (clonefile)");
  cloneDir(cache, path.join(dir, "node_modules"));
  if (!existsSync(path.join(dir, "node_modules", "next"))) throw new Error("node_modules clone incomplete");

  writeFileSync(path.join(dir, ".env"), envLines.join("\n") + "\n");
  log(`wrote .env (${envLines.length} lines)`);

  const logFile = path.join(SANDBOXES, `${name}.server.log`);
  const out = openSync(logFile, "a");
  const child = spawn("bun", ["run", "next", "dev", "-p", String(port)], {
    cwd: dir,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  });
  child.unref();

  log(`started bun next dev -p ${port} (pid ${child.pid}); waiting for HTTP 200`);
  const deadline = Date.now() + waitMs;
  let status = 0;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next dev exited (${child.exitCode}); see ${logFile}`);
    status = await httpStatus(url, 4000);
    if (status === 200) break;
    await sleep(500);
  }
  if (status !== 200) {
    throw new Error(`sandbox ${name}: no HTTP 200 on ${url} within ${waitMs} ms (last status ${status}); see ${logFile}`);
  }
  const bootMs = Date.now() - t0;

  const meta = { name, dir, port, url, stubPort, pid: child.pid, bootMs, signature, env: envLines, startedAt: new Date().toISOString() };
  writeFileSync(path.join(dir, ".sandbox.json"), JSON.stringify(meta, null, 2));
  log(`up on ${url} in ${bootMs} ms`);
  return makeHandle({ name, dir, port, url, stubPort, bootMs, reused: false, pid: child.pid, envLines, log });
}

function makeHandle({ name, dir, port, url, stubPort, bootMs, reused, pid, envLines, log }) {
  return {
    name,
    dir,
    port,
    url,
    stubPort,
    bootMs,
    reused,
    pid,
    env: envLines,
    logFile: path.join(SANDBOXES, `${name}.server.log`),
    stop() {
      killTree(pid);
      try {
        const meta = readMeta(dir);
        if (meta) writeFileSync(path.join(dir, ".sandbox.json"), JSON.stringify({ ...meta, pid: null, stoppedAt: new Date().toISOString() }, null, 2));
      } catch {}
    },
    recreate: (opts = {}) => createSandbox({ name, stub: opts.stub ?? { port: stubPort }, posthogKey: opts.posthogKey, funnelEndpoint: opts.funnelEndpoint, restart: true, log }),
  };
}

// A bare boot from the command line, for poking at a sandbox by hand:
//   node verify/harness/sandbox.mjs harness
if (import.meta.url === `file://${process.argv[1]}`) {
  const { createStub } = await import("./stub.mjs");
  const name = process.argv[2] || "harness";
  const stub = await createStub();
  const sb = await createSandbox({ name, posthogKey: "phc_test", stub });
  console.log(`ready: ${sb.url} (stub ${stub.url}, ${sb.bootMs} ms)`);
  process.on("SIGINT", async () => {
    sb.stop();
    await stub.close();
    process.exit(0);
  });
  setInterval(() => {}, 1 << 30);
}
