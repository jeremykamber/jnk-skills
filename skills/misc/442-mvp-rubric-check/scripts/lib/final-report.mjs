// Merges the automated rubric result with the agent's click-through test run
// into one grading sheet. All scoring lives here so the agent supplies facts only.
import { otherAccessibilityLines } from './report.mjs';

const GREEN = 32;
const RED = 31;
const YELLOW = 33;
const GREY = 90;
const CYAN = 36;

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));

const WIDTH = 78;
const line = (ch = '─') => c(GREY, ch.repeat(WIDTH));

function wrap(text, width = WIDTH - 4) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    let cur = '';
    for (const word of raw.split(/\s+/)) {
      if (!cur) cur = word;
      else if ((cur + ' ' + word).length <= width) cur += ' ' + word;
      else {
        out.push(cur);
        cur = word;
      }
    }
    out.push(cur);
  }
  return out;
}

const num = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * Score the testing-protocol section (3 points) from the facts the agent recorded.
 * protocol = { source, found, features: [...], expected: [...], workarounds: [...] }
 * Each sub-item is graded on coverage, not on prose quality.
 */
export function scoreProtocol(protocol = {}) {
  const features = protocol.features || [];
  const expected = protocol.expected || [];
  const knownBugs = protocol.knownBugs || [];
  const points = [];
  let awarded = 0;

  const coverage = features.length === 0 ? 'none' : expected.length >= features.length ? 'all' : expected.length > 0 ? 'some' : 'none';

  if (protocol.found && features.length >= 3) {
    awarded += 1;
    points.push({ ok: true, text: `Protocol document found${protocol.source ? ` (${protocol.source})` : ''}, and it lists ${features.length} key features` });
  } else {
    points.push({
      ok: false,
      text: protocol.found
        ? `A protocol exists but lists only ${features.length} key feature(s). Name each feature and the steps to test it.`
        : 'No testing-protocol document was found in the repo or the submitted files.',
    });
  }

  if (coverage === 'all') {
    awarded += 1;
    points.push({ ok: true, text: `An expected result is stated for all ${features.length} features` });
  } else {
    points.push({
      ok: false,
      text: coverage === 'some'
        ? `An expected result is stated for ${expected.length} of ${features.length} features. Add the missing ones.`
        : 'No expected results are stated. Each test needs "what you should see".',
    });
  }

  const workaroundsFor = knownBugs.filter((b) => b.workaround && String(b.workaround).trim().length > 3).length;
  if (knownBugs.length === 0 && protocol.statesNoKnownBugs) {
    awarded += 1;
    points.push({ ok: true, text: 'The protocol states that there are no known bugs' });
  } else if (knownBugs.length > 0 && workaroundsFor === knownBugs.length) {
    awarded += 1;
    points.push({ ok: true, text: `${knownBugs.length} known bug(s), each with a workaround` });
  } else if (knownBugs.length > 0) {
    points.push({ ok: false, text: `${knownBugs.length - workaroundsFor} of ${knownBugs.length} known bug(s) have no workaround` });
  } else {
    points.push({ ok: false, text: 'No known-bug section was found. State "no known bugs", or list each bug with a workaround.' });
  }

  return { id: 'protocol', rubric: 'Repo includes a testing protocol: how to test each key feature, the expected result, and workarounds for known bugs', max: 3, awarded, points };
}

/** Score the bug-free run (2 points). Documented bugs with a workaround do not cost points. */
export function scoreBugFree(manual = {}) {
  const tests = manual.tests || [];
  const knownBugs = manual.protocol?.knownBugs || [];
  const isKnown = (t) => t.knownBug === true || knownBugs.some((b) => b.testId === t.id || (b.title && t.actual && String(t.actual).toLowerCase().includes(String(b.title).toLowerCase().slice(0, 18))));
  const failed = tests.filter((t) => t.status === 'fail');
  const undocumented = failed.filter((t) => !isKnown(t));
  const blocked = tests.filter((t) => t.status === 'blocked');
  const desktop = tests.filter((t) => /desktop/i.test(t.device || ''));
  const mobile = tests.filter((t) => /mobile|phone|ios|android/i.test(t.device || ''));

  let awarded = 2;
  const notes = [];
  if (blocked.length) {
    awarded -= 0.5;
    notes.push(`${blocked.length} test(s) could not run`);
  }
  if (undocumented.length === 1) {
    awarded -= 0.5;
    notes.push('1 undocumented failure');
  } else if (undocumented.length >= 2) {
    awarded = Math.max(0, 2 - 0.5 - 0.25 * undocumented.length - 0.25);
    notes.push(`${undocumented.length} undocumented failures`);
  }
  if (tests.length === 0) {
    awarded = 0;
    notes.push('no tests were recorded');
  }
  // Desktop and mobile both matter for this rubric line.
  if (tests.length && (!desktop.length || !mobile.length)) {
    notes.push(desktop.length ? 'mobile Chrome was not tested' : 'desktop Chrome was not tested');
    awarded = Math.min(awarded, 1);
  }
  awarded = Math.max(0, Math.round(awarded * 2) / 2);

  const documented = failed.filter(isKnown);
  return {
    id: 'bugfree',
    rubric: 'Bug-free in desktop and mobile Google Chrome, using the included protocol (documented bugs with a workaround do not deduct)',
    max: 2,
    awarded,
    counts: { total: tests.length, desktop: desktop.length, mobile: mobile.length, failed: failed.length, undocumented: undocumented.length, documented: documented.length, blocked: blocked.length },
    undocumented,
    documented,
    notes,
  };
}

const MARK = { pass: c(GREEN, '✓'), partial: c(YELLOW, '◐'), fail: c(RED, '✗') };

export function renderFinal(auto, manual = {}) {
  const protocol = scoreProtocol(manual.protocol || {});
  const bugfree = scoreBugFree(manual);
  const tests = manual.tests || [];
  const out = [];
  const push = (s = '') => out.push(s);

  const autoMax = auto.max;
  const totalMax = autoMax + protocol.max + bugfree.max;
  const total = Math.round((auto.awarded + protocol.awarded + bugfree.awarded) * 100) / 100;

  push('');
  push(c(1, '  442 MVP grading sheet'));
  push(`  ${c(CYAN, auto.finalUrl || auto.url)}`);
  push(c(GREY, `  ${new Date().toLocaleString()} · automated pass + click-through test run`));
  push('');
  const barWidth = 30;
  const filled = Math.round((total / totalMax) * barWidth);
  const barColor = total / totalMax >= 0.9 ? GREEN : total / totalMax >= 0.75 ? YELLOW : RED;
  push(`  TOTAL  ${c(1, `${num(total)} / ${num(totalMax)}`)}   ${c(barColor, '█'.repeat(filled)) + c(GREY, '░'.repeat(barWidth - filled))}  ${c(1, Math.round((total / totalMax) * 100) + '%')}`);
  push(c(GREY, `         automated ${num(auto.awarded)}/${num(autoMax)} · protocol ${num(protocol.awarded)}/${num(protocol.max)} · bug-free ${num(bugfree.awarded)}/${num(bugfree.max)}`));
  push('');
  push(line());

  // ---- automated rubric ----
  push('');
  push(c(1, `  MVP RUBRIC — automated pass   ${num(auto.awarded)}/${num(autoMax)}`));
  for (const item of auto.items) {
    push(`  ${MARK[item.status]} ${num(item.awarded).padStart(4)}/${num(item.max)}  ${item.rubric}${item.manual ? c(YELLOW, '  (verify by hand)') : ''}`);
    if (item.status !== 'pass') {
      for (const l of wrap(item.why, WIDTH - 14)) push(c(GREY, '              ' + l));
    }
  }

  // ---- findings outside the rubric ----
  const other = otherAccessibilityLines(auto.signals);
  if (other.length) {
    push('');
    push(line());
    push('');
    push(c(1, '  ACCESSIBILITY NOTES — not scored by the rubric, your call'));
    for (const g of other) {
      push('');
      push(`  ${c(YELLOW, '⚠')} ${c(1, g.label)} ${c(GREY, `(${g.audience})`)}`);
      for (const l of wrap(`${g.count} finding(s). ${g.detail}.`, WIDTH - 6)) push('     ' + l);
      for (const e of g.examples) for (const l of wrap('· ' + e, WIDTH - 8)) push(c(GREY, '       ' + l));
    }
  }

  // ---- protocol ----
  push('');
  push(line());
  push('');
  push(c(1, `  TESTING PROTOCOL — ${num(protocol.awarded)}/${num(protocol.max)}`));
  for (const p of protocol.points) push(`  ${p.ok ? MARK.pass : MARK.fail} ${p.text}`);

  // ---- bug free ----
  push('');
  push(line());
  push('');
  push(c(1, `  BUG-FREE RUN — ${num(bugfree.awarded)}/${num(bugfree.max)}`));
  const k = bugfree.counts;
  push(c(GREY, `  ${k.total} test(s): ${k.desktop} desktop, ${k.mobile} mobile, ${k.failed} failed (${k.documented} documented, ${k.undocumented} not)`));
  for (const n of bugfree.notes) push(c(YELLOW, `  · ${n}`));

  // ---- test list ----
  if (tests.length) {
    push('');
    push(line());
    push('');
    push(c(1, '  EVERY TEST RUN'));
    const idW = Math.max(3, ...tests.map((t) => String(t.id || '').length));
    const devW = Math.max(6, ...tests.map((t) => String(t.device || '').length));
    for (const t of tests) {
      const mark = t.status === 'pass' ? MARK.pass : t.status === 'blocked' ? c(YELLOW, '⊘') : MARK.fail;
      const known = t.status === 'fail' && bugfree.documented.includes(t) ? c(GREY, ' [known bug]') : '';
      push(`  ${mark} ${String(t.id || '').padEnd(idW)} ${String(t.device || '').padEnd(devW)}  ${t.feature || ''}${known}`);
    }
  }

  // ---- failures in detail ----
  const failures = tests.filter((t) => t.status === 'fail' || t.status === 'blocked');
  if (failures.length) {
    push('');
    push(line());
    push('');
    push(c(1, '  FAILURES IN DETAIL'));
    for (const t of failures) {
      const known = bugfree.documented.includes(t);
      push('');
      push(`  ${c(1, `${t.id || '?'} · ${t.feature || 'test'} · ${t.device || 'desktop'}`)}${known ? c(GREY, '  — documented known bug, no points lost') : ''}`);
      push(c(GREY, `  Steps:      ${t.steps || '(not recorded)'}`));
      push(`  Expected:   ${t.expected || '(not recorded)'}`);
      push(c(RED, `  Actual:     ${t.actual || '(not recorded)'}`));
      if (known) {
        for (const l of wrap(`Workaround: ${t.workaround || 'see the protocol'}`, WIDTH - 14)) push(c(GREY, '  ' + l));
        continue;
      }
      if (t.check) for (const l of wrap(`Check by hand: ${t.check}`, WIDTH - 14)) push(c(YELLOW, '  ' + l));
    }
  }

  // ---- next ----
  const fixes = [];
  for (const item of auto.items) {
    if (item.fix && item.awarded < item.max) fixes.push({ weight: item.max - item.awarded, label: item.rubric, text: item.fix });
  }
  for (const t of bugfree.undocumented) {
    fixes.push({ weight: 0.5, label: `${t.id} · ${t.feature}`, text: `Expected ${t.expected || '?'}, got ${t.actual || '?'}.` });
  }
  fixes.sort((a, b) => b.weight - a.weight);
  if (fixes.length) {
    push('');
    push(line());
    push('');
    push(c(1, '  WHAT TO CHANGE, HIGHEST IMPACT FIRST'));
    fixes.slice(0, 12).forEach((f, i) => {
      push('');
      push(`  ${c(1, `${i + 1}.`)} ${c(YELLOW, `−${num(f.weight)}`)}  ${c(1, f.label || '')}`);
      for (const l of wrap(f.text, WIDTH - 6)) push('     ' + l);
    });
  }

  push('');
  push(line());
  push(c(GREY, '  Automated checks read the accessibility tree, axe-core, HTTP headers and layout at'));
  push(c(GREY, '  four widths. The test run came from the protocol, clicked by hand in Chrome.'));
  push('');
  return out.join('\n');
}

export function renderFinalMarkdown(auto, manual = {}) {
  const protocol = scoreProtocol(manual.protocol || {});
  const bugfree = scoreBugFree(manual);
  const tests = manual.tests || [];
  const totalMax = auto.max + protocol.max + bugfree.max;
  const total = Math.round((auto.awarded + protocol.awarded + bugfree.awarded) * 100) / 100;
  const out = [];
  out.push(`# 442 MVP grading sheet — ${auto.finalUrl || auto.url}`);
  out.push('');
  out.push(`**Total: ${num(total)} / ${num(totalMax)} (${Math.round((total / totalMax) * 100)}%)**`);
  out.push('');
  out.push(`Automated ${num(auto.awarded)}/${num(auto.max)} · protocol ${num(protocol.awarded)}/${num(protocol.max)} · bug-free ${num(bugfree.awarded)}/${num(bugfree.max)}`);
  out.push('');
  out.push('## MVP rubric (automated)');
  out.push('');
  out.push('| | Points | Rubric line | Why |');
  out.push('| --- | --- | --- | --- |');
  for (const item of auto.items) {
    const mark = item.status === 'pass' ? '✅' : item.status === 'partial' ? '🟡' : '🔴';
    out.push(`| ${mark} | ${num(item.awarded)}/${num(item.max)} | ${item.rubric}${item.manual ? ' _(verify)_' : ''} | ${item.why.replace(/\|/g, '\\|')} |`);
  }
  const other = otherAccessibilityLines(auto.signals);
  if (other.length) {
    out.push('');
    out.push('## Accessibility notes (not scored by the rubric)');
    for (const g of other) {
      out.push('');
      out.push(`**${g.label}** — ${g.audience}. ${g.count} finding(s): ${g.detail}.`);
      for (const e of g.examples) out.push(`- ${e}`);
    }
  }
  out.push('');
  out.push('## Testing protocol');
  for (const p of protocol.points) out.push(`- ${p.ok ? '✅' : '🔴'} ${p.text}`);
  out.push('');
  out.push('## Bug-free run');
  out.push('');
  out.push(`${bugfree.awarded}/${bugfree.max} — ${bugfree.counts.total} tests, ${bugfree.counts.failed} failed (${bugfree.counts.documented} documented).`);
  out.push('');
  out.push('| Test | Device | Feature | Result |');
  out.push('| --- | --- | --- | --- |');
  for (const t of tests) {
    const known = t.status === 'fail' && bugfree.documented.includes(t);
    out.push(`| ${t.id || ''} | ${t.device || ''} | ${t.feature || ''} | ${t.status}${known ? ' (known bug)' : ''} |`);
  }
  const failures = tests.filter((t) => t.status === 'fail' || t.status === 'blocked');
  if (failures.length) {
    out.push('');
    out.push('## Failures in detail');
    for (const t of failures) {
      out.push('');
      out.push(`### ${t.id} · ${t.feature} · ${t.device}`);
      out.push(`- Steps: ${t.steps || '(not recorded)'}`);
      out.push(`- Expected: ${t.expected || '(not recorded)'}`);
      out.push(`- Actual: ${t.actual || '(not recorded)'}`);
      if (bugfree.documented.includes(t)) out.push(`- Known bug, workaround: ${t.workaround || 'see the protocol'}`);
      else if (t.check) out.push(`- Check by hand: ${t.check}`);
    }
  }
  out.push('');
  return out.join('\n');
}
