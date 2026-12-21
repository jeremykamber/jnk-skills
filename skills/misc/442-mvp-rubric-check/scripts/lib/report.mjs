// Renders a grading result. Terminal for the human, Markdown for the record, JSON for machines.
const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  grey: '\x1b[90m',
};

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (name, s) => (useColor ? COLORS[name] + s + COLORS.reset : String(s));

const WIDTH = 78;
const line = (ch = '─') => c('grey', ch.repeat(WIDTH));
const wrap = (text, width = WIDTH - 6) => {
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
};

const MARK = { pass: c('green', '✓'), partial: c('yellow', '◐'), fail: c('red', '✗') };

function verdict(result) {
  const p = result.percent;
  if (p >= 95) return c('green', 'strong');
  if (p >= 85) return c('green', 'good');
  if (p >= 70) return c('yellow', 'passing, with gaps');
  if (p >= 50) return c('yellow', 'partial');
  return c('red', 'not ready');
}

function fmtPoints(n) {
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}

const CATEGORY_LABEL = {
  visual: 'sighted and low-vision users',
  motor: 'touch and motor-impaired users',
  keyboard: 'keyboard users',
};

/** Lines for findings that the rubric does not score. Screen-reader points stay separate. */
export function otherAccessibilityLines(signals) {
  const groups = signals?.otherA11y || [];
  const out = [];
  for (const g of groups) {
    out.push({
      category: g.category,
      audience: CATEGORY_LABEL[g.category] || g.category,
      label: g.label,
      detail: g.detail,
      count: g.count,
      examples: g.examples || [],
    });
  }
  return out;
}

export function renderTerminal(result, { verbose = false, baseline = null } = {}) {
  const out = [];
  const push = (s = '') => out.push(s);

  push('');
  push(c('bold', '  442 MVP rubric check'));
  push(`  ${c('cyan', result.finalUrl || result.url)}`);
  push(
    c(
      'grey',
      `  ${new Date(result.generatedAt).toLocaleString()} · ${result.signals.browser || 'Chrome'} · axe-core 4.10.2 · ${result.signals.pages.length} page(s)`,
    ),
  );
  push('');

  const pctWidth = 28;
  const filled = Math.round((result.awarded / result.max) * pctWidth);
  const bar = c(result.percent >= 85 ? 'green' : result.percent >= 60 ? 'yellow' : 'red', '█'.repeat(filled)) + c('grey', '░'.repeat(pctWidth - filled));
  push(`  SCORE  ${c('bold', `${fmtPoints(result.awarded)} / ${fmtPoints(result.max)}`)}   ${bar}  ${c('bold', result.percent + '%')}  ${verdict(result)}`);
  push(
    c('grey', `         ${result.counts.pass} pass · ${result.counts.partial} partial · ${result.counts.fail} fail`) +
      (baseline ? c('grey', `   (previous run: ${fmtPoints(baseline.awarded)}/${fmtPoints(baseline.max)}${baseline.awarded === result.awarded ? ', no change' : baseline.awarded > result.awarded ? `, ${fmtPoints(baseline.awarded - result.awarded)} worse` : `, ${fmtPoints(result.awarded - baseline.awarded)} better`})`) : ''),
  );
  push('');
  push(line());

  for (const item of result.items) {
    const points = `${fmtPoints(item.awarded)}/${fmtPoints(item.max)}`;
    const tag = item.manual ? c('magenta', ' [verify by hand]') : '';
    push('');
    push(`  ${MARK[item.status]} ${c('bold', points.padEnd(6))} ${c('bold', item.rubric)}${tag}`);
    for (const l of wrap(item.why)) push(c('grey', '         ') + l);
    if (verbose || item.status !== 'pass') {
      if (verbose) {
        for (const e of item.evidence.slice(0, verbose === 'full' ? 40 : 8)) {
          const [first, ...rest] = wrap('· ' + e, WIDTH - 12);
          push(c('grey', '           ' + first));
          for (const r of rest) push(c('grey', '             ' + r));
        }
      }
      if (item.fix) {
        for (const l of wrap('Fix: ' + item.fix, WIDTH - 12)) push(c('yellow', '           ' + l));
      }
    }
  }

  // Findings outside the rubric, so the grader can judge them without them costing points.
  const other = otherAccessibilityLines(result.signals);
  if (other.length) {
    push('');
    push(line());
    push('');
    push(c('bold', '  ACCESSIBILITY NOTES — not scored by the rubric, your call'));
    for (const g of other) {
      push('');
      push(`  ${c('yellow', '⚠')} ${c('bold', g.label)} ${c('grey', `(${g.audience})`)}`);
      for (const l of wrap(`${g.count} finding(s). ${g.detail}.`, WIDTH - 6)) push('     ' + l);
      for (const e of g.examples) for (const l of wrap('· ' + e, WIDTH - 8)) push(c('grey', '       ' + l));
    }
  }

  // What to fix, ranked by points lost.
  const fixes = result.items
    .filter((i) => i.fix && i.awarded < i.max)
    .sort((a, b) => (b.max - b.awarded) - (a.max - a.awarded));
  if (fixes.length) {
    push('');
    push(line());
    push('');
    push(c('bold', '  WHAT TO CHANGE, HIGHEST IMPACT FIRST'));
    fixes.forEach((item, i) => {
      push('');
      push(`  ${c('bold', `${i + 1}.`)} ${c('yellow', `−${fmtPoints(item.max - item.awarded)} point${item.max - item.awarded === 1 ? '' : 's'}`)}  ${item.rubric}`);
      for (const l of wrap(item.fix, WIDTH - 8)) push('     ' + l);
    });
  }

  if (result.signals.errors?.length) {
    push('');
    push(line());
    push('');
    push(c('bold', '  CHECKS THAT DID NOT COMPLETE'));
    for (const e of result.signals.errors) for (const l of wrap('· ' + e, WIDTH - 6)) push(c('grey', '  ' + l));
  }

  push('');
  push(line());
  push(
    c('grey', '  Automated check. It reads the accessibility tree, axe-core results, HTTP headers and') ,
  );
  push(c('grey', '  layout at four widths. Verify anything tagged [verify by hand] in a real browser.'));
  push('');
  return out.join('\n');
}

export function renderMarkdown(result, { verbose = false } = {}) {
  const out = [];
  out.push(`# 442 MVP rubric check — ${result.finalUrl || result.url}`);
  out.push('');
  out.push(`Generated ${new Date(result.generatedAt).toLocaleString()} with ${result.signals.browser || 'Chrome'}.`);
  out.push('');
  out.push(`**Score: ${fmtPoints(result.awarded)} / ${fmtPoints(result.max)} (${result.percent}%)** — ${result.counts.pass} pass, ${result.counts.partial} partial, ${result.counts.fail} fail.`);
  out.push('');
  out.push('| | Points | Rubric line | Why |');
  out.push('| --- | --- | --- | --- |');
  for (const item of result.items) {
    const mark = item.status === 'pass' ? '✅' : item.status === 'partial' ? '🟡' : '🔴';
    const manual = item.manual ? ' _(verify by hand)_' : '';
    out.push(`| ${mark} | ${fmtPoints(item.awarded)}/${fmtPoints(item.max)} | ${item.rubric}${manual} | ${item.why.replace(/\|/g, '\\|')} |`);
  }
  out.push('');
  if (verbose) {
    out.push('## Evidence');
    for (const item of result.items) {
      out.push('');
      out.push(`### ${item.rubric} — ${fmtPoints(item.awarded)}/${fmtPoints(item.max)}`);
      for (const e of item.evidence) out.push(`- ${e}`);
      if (item.fix) out.push(`- **Fix:** ${item.fix}`);
    }
  }
  const other = otherAccessibilityLines(result.signals);
  if (other.length) {
    out.push('');
    out.push('## Accessibility notes (not scored by the rubric)');
    for (const g of other) {
      out.push('');
      out.push(`**${g.label}** — ${g.audience}. ${g.count} finding(s): ${g.detail}.`);
      for (const e of g.examples) out.push(`- ${e}`);
    }
  }
  const fixes = result.items.filter((i) => i.fix && i.awarded < i.max).sort((a, b) => (b.max - a.awarded) - (a.max - a.awarded));
  if (fixes.length) {
    out.push('');
    out.push('## What to change, highest impact first');
    fixes.forEach((item, i) => {
      out.push('');
      out.push(`${i + 1}. **${item.rubric}** (−${fmtPoints(item.max - item.awarded)})`);
      out.push(`   ${item.fix}`);
    });
  }
  out.push('');
  return out.join('\n');
}

export function renderJson(result) {
  return JSON.stringify(result, null, 2);
}

export function renderSummaryLine(result) {
  return `${result.percent}% (${fmtPoints(result.awarded)}/${fmtPoints(result.max)}) ${result.counts.fail ? result.counts.fail + ' fail' : 'no fails'}`;
}
