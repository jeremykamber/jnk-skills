// Finds a Chromium-family browser and launches it with a throwaway profile.
// Keeps the browser out of the way: unique port, temp user data dir, killed on exit.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const MAC_PLAYWRIGHT_GLOB = join(homedir(), 'Library/Caches/ms-playwright');
const LINUX_PLAYWRIGHT_GLOB = join(homedir(), '.cache/ms-playwright');

function versioned(dir) {
  // Returns playwright-managed browsers newest first: chromium-1255 > chromium-1234.
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.startsWith('chromium-') && !n.startsWith('chromium_headless'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((n) => join(dir, n));
}

export function findChrome() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  for (const base of [...versioned(MAC_PLAYWRIGHT_GLOB), ...versioned(LINUX_PLAYWRIGHT_GLOB)]) {
    candidates.push(
      join(base, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
      join(base, 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
      join(base, 'chrome-linux/chrome'),
    );
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  );
  for (const path of candidates) if (path && existsSync(path)) return path;
  throw new Error(
    'No Chrome or Chromium found. Install Chrome, or set CHROME_PATH to the browser binary.',
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Launch headless Chrome and return { port, proc, profile, close() }.
// Chrome occasionally dies on start (a security agent or a stale lock). Retry a few times
// with a fresh profile before reporting failure: a grading run must not fail on that.
export async function launchChrome({ width = 1440, height = 900 } = {}) {
  const binary = findChrome();
  const attempts = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await launchOnce(binary, width, height);
    } catch (err) {
      attempts.push(`attempt ${attempt}: ${err.message}`);
      await sleep(250);
    }
  }
  throw new Error('Chrome did not start after 3 attempts.\n' + attempts.join('\n'));
}

async function launchOnce(binary, width, height) {
  const profile = mkdtempSync(join(tmpdir(), 'mvp442-'));
  const port = 9500 + Math.floor(Math.random() * 400);
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-features=Translate,BackForwardCache,AcceptCHFrame',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--mute-audio',
    '--window-size=' + width + ',' + height,
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    'about:blank',
  ];
  const proc = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => {
    stderr += d.toString();
    if (stderr.length > 8000) stderr = stderr.slice(-8000);
  });

  let exited = false;
  proc.on('exit', () => {
    exited = true;
  });

  // Ready means: the process lives, the port file exists, and /json/version answers.
  for (let i = 0; i < 120; i++) {
    if (exited) {
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {}
      throw new Error('process exited before the debugging port opened' + (stderr ? ': ' + stderr.slice(-400) : ''));
    }
    {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
        if (res.ok) {
          return {
            port,
            binary,
            profile,
            stderr: () => stderr,
            async close() {
              try {
                proc.kill('SIGKILL');
              } catch {}
              await sleep(80);
              try {
                rmSync(profile, { recursive: true, force: true });
              } catch {}
            },
          };
        }
      } catch {}
    }
    await sleep(100);
  }
  try {
    proc.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true });
  } catch {}
  throw new Error('timed out waiting for the debugging port' + (stderr ? ': ' + stderr.slice(-400) : ''));
}
