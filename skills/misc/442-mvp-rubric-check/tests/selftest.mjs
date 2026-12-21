// Self test: proves the checker can detect both a well-built page and a broken one.
// Runs the fixtures locally, then optionally one or more live URLs.
//
//   node tests/selftest.mjs                 # fixtures only
//   node tests/selftest.mjs https://site   # fixtures plus a live site, printed not asserted
import { startFixtureServer } from './serve.mjs';
import { collect } from '../scripts/lib/collect.mjs';
import { score } from '../scripts/lib/score.mjs';
import { renderTerminal } from '../scripts/lib/report.mjs';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const GREY = '\x1b[90m';
const RESET = '\x1b[0m';

const failures = [];
let checked = 0;

function expect(result, id, predicate, label) {
  const item = result.items.find((i) => i.id === id);
  checked++;
  const got = item ? item.awarded : 'missing item';
  const ok = item ? predicate(item) : false;
  if (!ok) failures.push(`${label}: ${id} = ${got}/${item?.max ?? '?'} — ${item?.why ?? 'item missing'}`);
  const mark = ok ? `${GREEN}ok${RESET}` : `${RED}FAIL${RESET}`;
  const detail = item ? `${item.awarded}/${item.max}` : 'missing';
  console.log(`  ${mark}  ${label.padEnd(6)} ${id.padEnd(16)} ${detail.padEnd(8)} ${GREY}${(item?.why || '').slice(0, 70)}${RESET}`);
}

async function grade(url) {
  const signals = await collect(url, { maxPages: 4, axe: true });
  return score(signals);
}

const server = await startFixtureServer();
console.log(`\n${GREY}fixtures served at ${server.url}${RESET}`);

try {
  // ---------- good fixture ----------
  console.log('\nwell-built page (expect full marks except the local-address item)');
  const good = await grade(`${server.url}/good/`);
  expect(good, 'stack', (i) => i.awarded === 1, 'good');
  expect(good, 'title-favicon', (i) => i.awarded === 1, 'good');
  expect(good, 'english', (i) => i.awarded === 1, 'good');
  expect(good, 'multimedia', (i) => i.awarded === 1, 'good');
  expect(good, 'responsive', (i) => i.awarded === 1, 'good');
  expect(good, 'images', (i) => i.awarded >= 0.5, 'good');
  expect(good, 'pointer', (i) => i.awarded === 1, 'good');
  expect(good, 'screen-reader', (i) => i.awarded >= 1.5, 'good');
  expect(good, 'storage', (i) => i.awarded === 0.5, 'good');
  expect(good, 'login', (i) => i.awarded === 0.5, 'good');
  expect(good, 'i18n', (i) => i.awarded === 0.5, 'good');

  // ---------- responsive image fixture ----------
  console.log('\nresponsive images (expect a smaller file on a phone)');
  const respSignals = await collect(`${server.url}/good/responsive.html`, { maxPages: 1, axe: true });
  const resp = score(respSignals);
  expect(resp, 'images', (i) => i.awarded === 1, 'resp');
  checked++;
  const shrunk = (respSignals.imageResponsive || []).some((r) => r.wideBytes > 0 && r.narrowBytes > 0 && r.narrowBytes < r.wideBytes * 0.9);
  if (shrunk) {
    console.log(`  ${GREEN}ok${RESET}    shrink          phone loaded a smaller file`);
  } else {
    failures.push('resp: the phone did not load a smaller file: ' + JSON.stringify(respSignals.imageResponsive));
    console.log(`  ${RED}FAIL${RESET}  shrink          phone loaded the same file`);
  }

  // ---------- bad fixture ----------
  console.log('\nbroken page (expect near zero)');
  const bad = await grade(`${server.url}/bad/`);
  expect(bad, 'title-favicon', (i) => i.awarded <= 0.25, 'bad');
  expect(bad, 'english', (i) => i.awarded <= 0.5, 'bad');
  expect(bad, 'multimedia', (i) => i.awarded === 0, 'bad');
  expect(bad, 'responsive', (i) => i.awarded <= 0.5, 'bad');
  expect(bad, 'images', (i) => i.awarded === 0, 'bad');
  expect(bad, 'pointer', (i) => i.awarded < 1, 'bad');
  expect(bad, 'screen-reader', (i) => i.awarded <= 1, 'bad');
  expect(bad, 'storage', (i) => i.awarded <= 0.25, 'bad');
  expect(bad, 'login', (i) => i.awarded === 0, 'bad');
  expect(bad, 'i18n', (i) => i.awarded === 0, 'bad');
  // A broken page must score clearly lower than a good one.
  checked++;
  if (!(bad.awarded < good.awarded - 4)) {
    failures.push(`separation: bad ${bad.awarded} vs good ${good.awarded} — the two scores are too close`);
    console.log(`  ${RED}FAIL${RESET}  separation      bad ${bad.awarded} vs good ${good.awarded}`);
  } else {
    console.log(`  ${GREEN}ok${RESET}    separation      bad ${bad.awarded} vs good ${good.awarded}`);
  }

  // ---------- live URLs (printed, not asserted) ----------
  for (const url of process.argv.slice(2)) {
    console.log(`\n${YELLOW}live: ${url}${RESET}`);
    try {
      const r = await grade(url);
      console.log(renderTerminal(r, { verbose: false }));
    } catch (err) {
      failures.push(`live ${url}: ${err.message}`);
      console.log(`  ${RED}FAIL${RESET} ${err.message}`);
    }
  }
} finally {
  await server.close();
}

console.log('');
if (failures.length) {
  console.log(`${RED}${failures.length} of ${checked} expectations failed${RESET}`);
  for (const f of failures) console.log(`  · ${f}`);
  process.exit(1);
}
console.log(`${GREEN}all ${checked} expectations passed${RESET}\n`);
