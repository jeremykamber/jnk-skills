#!/usr/bin/env node
// 442 MVP rubric check — grades a deployed web app against the CYSE 442 MVP rubric.
//
//   node 442-mvp-check.mjs https://example.com
//   node 442-mvp-check.mjs https://example.com --json report.json --md report.md --shots ./shots
//
// Exit code is 0 unless --fail-under is set and the score is lower.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { collect } from './lib/collect.mjs';
import { score } from './lib/score.mjs';
import { renderTerminal, renderMarkdown, renderJson, renderSummaryLine } from './lib/report.mjs';
import { renderFinal, renderFinalMarkdown } from './lib/final-report.mjs';

const VERSION = '1.0.0';

const HELP = `442 MVP rubric check ${VERSION}

Grades a deployed web app against the CYSE 442 MVP rubric. Opens the URL in headless
Chrome, reads the accessibility tree, runs axe-core, measures layout at four widths,
and prints one score line per rubric item with the evidence behind it.

Usage
  mvp442check <url> [options]

Options
  --manual <path>      Merge a click-through test run (JSON) into one grading sheet
  --json <path>        Write the full result as JSON
  --md <path>          Write a Markdown report
  --shots <dir>        Save screenshots (desktop, tablet, phone, one inner page)
  --pages <n>          How many inner pages to visit (default 5)
  --verbose, -v        Show evidence for passing items too
  --quiet, -q          Print only the score line
  --no-axe             Skip axe-core (faster, leaves item 10 partial)
  --timeout <seconds>  Page load timeout (default 45)
  --baseline <path>    Compare against an earlier --json file
  --fail-under <n>     Exit 1 when the percentage is below n
  --help, -h           This text
  --version            Version number

Examples
  mvp442check https://seeyourstream.onrender.com
  mvp442check https://example.com --json out.json --md out.md -v
  mvp442check https://example.com --manual run.json --md sheet.md
  mvp442check https://example.com --fail-under 80 --quiet
`;

function parseArgs(argv) {
  const args = { url: null, pages: 5, verbose: false, quiet: false, axe: true, timeout: 45, shots: null, json: null, md: null, baseline: null, failUnder: null, manual: null };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--json': args.json = next(); break;
      case '--md': args.md = next(); break;
      case '--shots': args.shots = next(); break;
      case '--pages': args.pages = Number(next()); break;
      case '--baseline': args.baseline = next(); break;
      case '--manual': args.manual = next(); break;
      case '--timeout': args.timeout = Number(next()); break;
      case '--fail-under': args.failUnder = Number(next()); break;
      case '--verbose': case '-v': args.verbose = 'full'; break;
      case '--quiet': case '-q': args.quiet = true; break;
      case '--no-axe': args.axe = false; break;
      case '--help': case '-h': args.help = true; break;
      case '--version': args.version = true; break;
      default:
        if (a.startsWith('-')) throw new Error(`Unknown option ${a}`);
        rest.push(a);
    }
  }
  args.url = rest[0] || null;
  return args;
}

function normalizeUrl(input) {
  let s = String(input).trim();
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https URLs can be checked.');
  if (!u.pathname.endsWith('/') && !u.pathname.includes('.')) u.pathname += '/';
  return u.href;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error('Error: ' + err.message + '\n');
    console.error(HELP);
    process.exit(2);
  }
  if (args.version) {
    console.log(VERSION);
    return;
  }
  if (args.help || !args.url) {
    console.log(HELP);
    process.exit(args.url || args.help ? 0 : 2);
  }

  const url = normalizeUrl(args.url);
  const started = Date.now();
  const progress = args.quiet ? () => {} : (msg) => {
    if (process.stderr.isTTY) process.stderr.write('\r\x1b[2K\x1b[90m  ' + msg + '\x1b[0m');
  };

  let signals;
  try {
    signals = await collect(url, {
      maxPages: args.pages,
      axe: args.axe,
      shots: args.shots,
      timeout: args.timeout * 1000,
      log: progress,
    });
  } catch (err) {
    if (process.stderr.isTTY) process.stderr.write('\r\x1b[2K');
    console.error(`\n  ✗ Could not check ${url}\n    ${err.message}\n`);
    if (/Chrome|Chromium/.test(err.message)) {
      console.error('    Install Chrome, or set CHROME_PATH to the browser binary.\n');
    }
    process.exit(1);
  }
  if (process.stderr.isTTY) process.stderr.write('\r\x1b[2K');

  const result = score(signals);
  result.durationMs = Date.now() - started;
  result.tool = { name: '442-mvp-rubric-check', version: VERSION };

  let baseline = null;
  if (args.baseline) {
    try {
      baseline = JSON.parse(readFileSync(resolve(args.baseline), 'utf8'));
    } catch (err) {
      console.error(`Warning: could not read baseline ${args.baseline}: ${err.message}`);
    }
  }

  let manual = null;
  if (args.manual) {
    try {
      manual = JSON.parse(readFileSync(resolve(args.manual), 'utf8'));
    } catch (err) {
      console.error(`Error: could not read the test run at ${args.manual}: ${err.message}`);
      process.exit(2);
    }
  }

  if (args.quiet) {
    console.log(renderSummaryLine(result));
  } else if (manual) {
    console.log(renderFinal(result, manual));
  } else {
    console.log(renderTerminal(result, { verbose: args.verbose, baseline }));
  }

  if (args.json) {
    const path = resolve(args.json);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, renderJson(result));
    if (!args.quiet) console.log(`  JSON   ${path}`);
  }
  if (args.md) {
    const path = resolve(args.md);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, manual ? renderFinalMarkdown(result, manual) : renderMarkdown(result, { verbose: args.verbose }));
    if (!args.quiet) console.log(`  Report ${path}`);
  }
  if (args.shots && !args.quiet) console.log(`  Shots  ${resolve(args.shots)}`);
  if (args.failUnder !== null && result.percent < args.failUnder) process.exit(1);
}

main().catch((err) => {
  console.error('Unexpected failure: ' + (err.stack || err.message));
  process.exit(1);
});
