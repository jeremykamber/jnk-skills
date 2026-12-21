// Collects raw signals from a URL. No scoring happens here: score.mjs reads this.
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBrowser } from './cdp.mjs';
import { PROBE, ROUTE_CHANGE_PROBE } from './probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const AXE_SOURCE = readFileSync(join(HERE, '../../vendor/axe.min.js'), 'utf8');

const VIEWPORTS = [320, 390, 768, 1440];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

async function safe(label, fn, fallback = null) {
  try {
    return await fn();
  } catch (err) {
    return { __error: `${label}: ${err.message}`, ...(fallback ? {} : {}) };
  }
}

function isInternalLink(href, origin) {
  if (!href) return false;
  if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) return false;
  if (/\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|webm|ico|xml|txt|json)$/i.test(href)) return false;
  let u;
  try {
    u = new URL(href, origin);
  } catch {
    return false;
  }
  return u.origin === origin;
}

const SKIP_PATH = /(logout|log-out|sign-?out|delete|remove|admin|unsubscribe|privacy|terms|cookie)/i;

function pickLinks(probe, origin, limit, extra = []) {
  const seen = new Set();
  const out = [];
  const links = [...(probe.links || []), ...extra].filter((l) => isInternalLink(l.href, origin));
  for (const link of links) {
    let u;
    try {
      u = new URL(link.href, origin);
    } catch {
      continue;
    }
    const path = u.pathname.replace(/\/$/, '') || '/';
    if (seen.has(path)) continue;
    if (SKIP_PATH.test(path)) continue;
    if (/\.(pdf|zip|mp4|mp3)$/i.test(path)) continue;
    seen.add(path);
    out.push({ path, url: u.href, name: link.name });
    if (out.length >= limit) break;
  }
  return out;
}

export async function collect(targetUrl, options = {}) {
  const {
    maxPages = 5,
    axe = true,
    shots = null,
    timeout = 45000,
    log = () => {},
  } = options;

  const signals = {
    startedAt: new Date().toISOString(),
    target: targetUrl,
    errors: [],
    pages: [],
    viewports: [],
    routeChange: null,
    hover: [],
    touch: null,
    storage: { local: [], session: [], cookies: 0, afterInteraction: null },
    i18n: null,
    axeEnabled: axe,
  };

  if (shots) mkdirSync(shots, { recursive: true });

  // ---------- 1. raw HTTP: server HTML, headers, redirects ----------
  log('fetching raw HTML');
  let rawHtml = '';
  try {
    const started = Date.now();
    const res = await fetch(targetUrl, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36 mvp442-check/1.0', accept: 'text/html,*/*' },
      signal: AbortSignal.timeout(timeout),
    });
    rawHtml = await res.text();
    signals.raw = {
      status: res.status,
      finalUrl: res.url,
      redirected: res.url.replace(/\/$/, '') !== targetUrl.replace(/\/$/, ''),
      contentType: res.headers.get('content-type') || '',
      contentDisposition: res.headers.get('content-disposition') || '',
      ttfbMs: Date.now() - started,
      bytes: Buffer.byteLength(rawHtml),
      cacheControl: res.headers.get('cache-control') || '',
      server: res.headers.get('server') || '',
    };
  } catch (err) {
    signals.errors.push('fetch failed: ' + err.message);
    signals.raw = { status: 0, error: err.message, finalUrl: targetUrl };
  }

  // Lightweight HTML inspection without running JS.
  signals.rawHtml = {
    hasDoctype: /^\s*<!doctype html/i.test(rawHtml),
    title: (rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || '',
    lang: (rawHtml.match(/<html[^>]*\blang=["']([^"']+)/i) || [])[1] || '',
    viewport: (rawHtml.match(/<meta[^>]+name=["']viewport["'][^>]*content=["']([^"']+)/i) || [])[1] || '',
    scriptTags: (rawHtml.match(/<script\b/gi) || []).length,
    styleLinks: (rawHtml.match(/<link[^>]+rel=["'][^"']*stylesheet/gi) || []).length,
    styleTags: (rawHtml.match(/<style\b/gi) || []).length,
    faviconLinks: [...rawHtml.matchAll(/<link[^>]+rel=["']([^"']*icon[^"']*)["'][^>]*>/gi)].map((m) => ({
      rel: m[1],
      href: (m[0].match(/href=["']([^"']+)["']/i) || [])[1] || '',
    })),
    objectEmbeds: (rawHtml.match(/<(object|embed|applet)\b/gi) || []).length,
    textLength: norm(rawHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).length,
  };

  const origin = new URL(signals.raw?.finalUrl || targetUrl).origin;
  const homeUrl = signals.raw?.finalUrl || targetUrl;

  // ---------- 2. favicons and images from the raw HTML ----------
  const iconCandidates = new Set();
  for (const l of signals.rawHtml.faviconLinks) if (l.href) iconCandidates.add(l.href);
  iconCandidates.add('/favicon.ico');
  signals.icons = [];
  for (const href of [...iconCandidates].slice(0, 5)) {
    const abs = new URL(href, homeUrl).href;
    const info = await safe('icon ' + abs, async () => {
      const res = await fetch(abs, { signal: AbortSignal.timeout(15000) });
      const buf = Buffer.from(await res.arrayBuffer());
      const head = buf.subarray(0, 16).toString('hex');
      let format = 'unknown';
      if (buf.subarray(0, 4).toString('hex') === '89504e47') format = 'png';
      else if (buf.subarray(0, 4).toString('hex') === '00000100') format = 'ico';
      else if (buf.subarray(0, 4).toString('hex') === '00000200') format = 'cur';
      else if (/svg/i.test(res.headers.get('content-type') || '') || buf.toString('utf8', 0, 200).includes('<svg')) format = 'svg';
      else if (buf.subarray(0, 3).toString('hex') === 'ffd8ff') format = 'jpeg';
      return { url: abs, status: res.status, type: res.headers.get('content-type') || '', bytes: buf.length, format, head };
    });
    signals.icons.push(info || { url: abs, status: 0, error: 'fetch failed' });
  }
  signals.favicon = signals.icons.find((i) => i && i.status === 200 && i.format !== 'unknown') || null;

  // ---------- 3. browser ----------
  log('starting browser');
  const browser = await startBrowser();
  signals.browser = browser.browserVersion;
  const page = await browser.newPage();

  const runAxeOn = async (p) => {
    if (!axe) return null;
    return safe('axe', () => p.runAxe(AXE_SOURCE));
  };

  const probePage = async (url, { viewport = [1440, 900], label = '' } = {}) => {
    await page.setViewport(viewport[0], viewport[1]);
    await page.goto(url, { timeout });
    const probe = await page.eval(PROBE);
    const axeResult = await runAxeOn(page);
    return {
      label,
      path: new URL(url).pathname,
      url,
      title: probe.title,
      lang: probe.lang,
      probe,
      axe: axeResult,
      pageErrors: [...page.pageErrors],
      consoleErrors: [...page.consoleErrors],
    };
  };

  try {
    // ---------- 4. home page ----------
    log('home page');
    await page.setViewport(1440, 900);
    await page.goto(homeUrl, { timeout });
    const homeProbe = await page.eval(PROBE);
    const homeAxe = await runAxeOn(page);
    const home = {
      label: 'home',
      path: '/',
      url: homeUrl,
      title: homeProbe.title,
      lang: homeProbe.lang,
      probe: homeProbe,
      axe: homeAxe,
      pageErrors: [...page.pageErrors],
      consoleErrors: [...page.consoleErrors],
    };
    signals.pages.push(home);
    signals.storage = { ...homeProbe.storage, afterInteraction: null };
    if (shots) await page.screenshot(join(shots, 'home-1440.png')).catch(() => {});

    // ---------- 5. mouse hover ----------
    log('hover test');
    const hoverTargets = [
      'main a[href]',
      'nav a[href]',
      'main button',
      'main [class*="card"]',
    ];
    for (const sel of hoverTargets) {
      const changed = await safe('hover ' + sel, () => page.hoverProbe(sel));
      if (changed && Array.isArray(changed)) {
        signals.hover.push({ selector: sel, changedProps: changed });
        if (changed.length) break;
      }
    }

    // ---------- 6. navigation discovery + route change announcement ----------
    // Many single-page apps put every section behind a button or <a href="#">. A link
    // crawler sees one page. Click the navigation instead, and record what each click
    // produces: a new URL, or a new view inside the same URL.
    log('clicking the navigation');
    const navControls = await page.eval(`(() => {
      const nameOf = function (el) {
        return (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ');
      };
      const scope = document.querySelectorAll('nav a, nav button, header a, header button, [role=navigation] a, [role=navigation] button, main a, main button, [role=button], a[href="#"], a[href^="#/"]');
      const seen = {};
      const out = [];
      const skip = /delete|remove|log ?out|sign ?out|reset|clear|purchase|buy|pay|cancel|unsubscribe|collapse|expand|^menu$|close|^search$|filter|sort|theme|dark mode|light mode|^en$|^es$|^fr$|^de$|^zh$|^中文$|^日本語$|toggle|share|copy|print|download|skip|cookie|banner|^more$|^less$|next|previous/i;
      for (let i = 0; i < scope.length && out.length < 10; i++) {
        const el = scope[i];
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        const name = nameOf(el).slice(0, 60);
        if (!name || skip.test(name)) continue;
        // A toggle or a language control changes state, not the view.
        if (el.hasAttribute('aria-pressed') || el.getAttribute('role') === 'switch') continue;
        if (el.getAttribute('aria-expanded') !== null) continue;
        const elLang = (el.getAttribute('lang') || el.getAttribute('hreflang') || '').toLowerCase();
        if (elLang && elLang !== (document.documentElement.lang || '').toLowerCase().slice(0, 2)) continue;
        if (el.closest('[class*=language], [class*=lang-], [id*=language]')) continue;
        const key = name.toLowerCase();
        if (seen[key]) continue;
        seen[key] = true;
        out.push({ name: name, tag: el.tagName.toLowerCase(), href: el.getAttribute('href') || '' });
      }
      return out;
    })()`);
    const seenUrls = new Set([new URL(homeUrl).href.replace(/#.*$/, '')]);
    const discoveredRoutes = [];
    const views = [];
    for (const control of navControls || []) {
      if (views.length >= 5 || discoveredRoutes.length >= 6) break;
      try {
        if ((await page.eval('location.href')).replace(/#.*$/, '') !== homeUrl.replace(/#.*$/, '')) {
          await page.goto(homeUrl, { timeout });
        }
        const present = await page.eval(`(() => {
          const name = ${JSON.stringify(control.name)};
          const els = Array.prototype.slice.call(document.querySelectorAll('a, button, [role=button]'));
          const el = els.find(function (e) {
            const r = e.getBoundingClientRect();
            const visible = r.width > 8 && r.height > 8 && getComputedStyle(e).visibility !== 'hidden';
            return visible && (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ') === name;
          });
          if (!el) return false;
          window.__442mark = 'alive';
          window.__442nav = el;
          return true;
        })()`);
        if (!present) continue;
        const before = await page.eval(ROUTE_CHANGE_PROBE);
        await page.eval(`window.__442nav.click(); 'clicked'`);
        await sleep(900);
        await page.settle({ quietMs: 200, maxMs: 4000 }).catch(() => {});
        const after = await page.eval(ROUTE_CHANGE_PROBE);
        const sameDocument = await page.eval(`window.__442mark === 'alive'`);
        const probe = await page.eval(PROBE);
        const base = after.url.replace(/#.*$/, '');
        const urlChanged = after.url !== before.url;
        const pathChanged = new URL(after.url).pathname !== new URL(homeUrl).pathname;
        const sig = (x) => [x.headings.map((h) => h.text).join('|'), x.textLength, (x.forms || []).length, x.focusables, (x.media?.videos || []).length + (x.media?.iframes || []).length].join('#');
        const viewChanged = sig(probe) !== sig(homeProbe);

        // The first view change is the route-change announcement test.
        if (!signals.routeChange && (urlChanged || viewChanged)) {
          signals.routeChange = {
            sameDocument,
            from: new URL(homeUrl).pathname,
            to: after.url.replace(new URL(after.url).origin, '') || '/',
            linkName: control.name,
            titleBefore: before.title,
            titleAfter: after.title,
            titleChanged: before.title !== after.title,
            focusMoved: after.activeInMain || after.headingFocused,
            focusAfter: `${after.activeTag} "${after.activeName}"`,
            activeIsBody: after.activeIsBody,
            liveBefore: before.liveText,
            liveAfter: after.liveText,
            liveAnnounced: after.liveText !== before.liveText && after.liveText.length > 0,
            urlChanged: urlChanged,
            viewChanged: viewChanged,
          };
        }

        if (sameDocument && pathChanged && !seenUrls.has(base) && base !== new URL(homeUrl).href.replace(/#.*$/, '')) {
          seenUrls.add(base);
          discoveredRoutes.push({ path: new URL(after.url).pathname, url: base, name: control.name });
        } else if (sameDocument && !pathChanged && viewChanged) {
          views.push({ name: control.name, viewName: control.name, path: '#nav:' + control.name.slice(0, 24), url: after.url, title: probe.title, lang: probe.lang, probe, axe: null, hasForm: (probe.forms || []).length > 0, pageErrors: [...page.pageErrors], consoleErrors: [...page.consoleErrors] });
          if (shots) await page.screenshot(join(shots, 'view-' + String(views.length) + '.png')).catch(() => {});
        }
      } catch (err) {
        signals.errors.push(`nav click "${control.name}": ${err.message}`);
      }
    }
    signals.navDiscovery = { controls: (navControls || []).map((c) => c.name), routes: discoveredRoutes.map((r) => r.path), views: views.map((v) => v.name) };
    signals.pages.push(...views);
    if (shots && signals.routeChange) await page.screenshot(join(shots, 'route-change.png')).catch(() => {});

    // ---------- 7. responsive ----------
    log('responsive test');
    await page.goto(homeUrl, { timeout });
    for (const width of VIEWPORTS) {
      const height = width < 500 ? 720 : 900;
      await page.setViewport(width, height);
      await sleep(450);
      const info = await page.eval(`(() => {
        const vw = document.documentElement.clientWidth;
        const navEl = document.querySelector('nav, [role=navigation]');
        const navBox = navEl ? navEl.getBoundingClientRect() : null;
        const navStyle = navEl ? getComputedStyle(navEl) : null;
        return {
          width: window.innerWidth,
          clientWidth: vw,
          scrollWidth: document.documentElement.scrollWidth,
          overflow: document.documentElement.scrollWidth > vw + 1,
          navVisible: navBox ? (navBox.width > 0 && navBox.height > 0 && navStyle.visibility !== 'hidden' && navStyle.display !== 'none') : null,
          navTop: navBox ? Math.round(navBox.top) : null,
          bodyFontSize: getComputedStyle(document.body).fontSize,
          overflowing: (function () {
            const out = [];
            if (document.documentElement.scrollWidth <= vw + 1) return out;
            Array.prototype.slice.call(document.querySelectorAll('body *')).forEach(function (el) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.right > vw + 2 && out.length < 6) out.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 24), right: Math.round(r.right) });
            });
            return out;
          })(),
          hiddenFocusable: (function () {
            // A control that takes focus but sits under other content is invisible to a
            // sighted keyboard user. Center it, then hit-test its middle point.
            const list = [];
            const seen = [];
            const els = Array.prototype.slice.call(document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])'));
            for (let i = 0; i < els.length && list.length < 5 && i < 140; i++) {
              const el = els[i];
              if (!el.getClientRects().length) continue;
              el.scrollIntoView({ block: 'center', inline: 'nearest' });
              const rr = el.getBoundingClientRect();
              if (rr.width < 4 || rr.height < 4) continue;
              if (rr.bottom <= 0 || rr.top >= window.innerHeight || rr.right <= 0 || rr.left >= window.innerWidth) continue;
              const cx = rr.left + rr.width / 2;
              const cy = rr.top + rr.height / 2;
              if (cx < 1 || cy < 1 || cx > window.innerWidth - 1 || cy > window.innerHeight - 1) continue;
              const top = document.elementFromPoint(cx, cy);
              if (!top || top === el || el.contains(top) || top.contains(el)) continue;
              if (top === document.documentElement || top === document.body) continue;
              const label = ((el.innerText || el.getAttribute('aria-label') || '') + '').trim().replace(/\\s+/g, ' ').slice(0, 34);
              if (!label || seen.indexOf(label) >= 0) continue;
              seen.push(label);
              list.push({ tag: el.tagName.toLowerCase(), name: label, coveredBy: top.tagName.toLowerCase() + (top.className && typeof top.className === 'string' ? '.' + String(top.className).split(/\\s+/)[0] : '') });
            }
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            return list;
          })(),
        };
      })()`);
      signals.viewports.push(info);
      if (shots) await page.screenshot(join(shots, `home-${width}.png`)).catch(() => {});
    }

    // ---------- 7b. do images shrink on a phone? ----------
    log('responsive images');
    const IMAGE_SAMPLE = `(() => {
      const perf = {};
      performance.getEntriesByType('resource').forEach(function (e) {
        if (e.initiatorType === 'img' || e.initiatorType === 'css') perf[e.name] = e.encodedBodySize || e.transferSize || 0;
      });
      return Array.prototype.slice.call(document.images).filter(function (img) {
        const r = img.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(img).display !== 'none';
      }).map(function (img) {
        const r = img.getBoundingClientRect();
        return {
          src: img.currentSrc || img.src,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          displayWidth: Math.round(r.width),
          displayHeight: Math.round(r.height),
          bytes: perf[img.currentSrc || img.src] || 0,
          srcset: img.getAttribute('srcset') || '',
          sizes: img.getAttribute('sizes') || '',
        };
      });
    })()`;
    try {
      await page.setViewport(1440, 900);
      await page.goto(homeUrl, { timeout });
      const wideImages = await page.eval(IMAGE_SAMPLE);
      await page.setViewport(390, 780, { mobile: true });
      await page.goto(homeUrl, { timeout });
      const narrowImages = await page.eval(IMAGE_SAMPLE);
      signals.imageResponsive = wideImages.map((w, i) => {
        const n = narrowImages[i];
        if (!n) return { ...w, missing: true };
        return {
          wideSrc: w.src,
          narrowSrc: n.src,
          srcChanged: w.src !== n.src,
          wideBytes: w.bytes,
          narrowBytes: n.bytes,
          wideDisplay: w.displayWidth,
          narrowDisplay: n.displayWidth,
          wideNatural: w.naturalWidth,
          narrowNatural: n.naturalWidth,
          hasSrcset: !!w.srcset || !!n.srcset,
          hasSizes: !!w.sizes || !!n.sizes,
        };
      });
    } catch (err) {
      signals.imageResponsive = [];
      signals.errors.push('responsive image pass: ' + err.message);
    }

    // ---------- 8. touch ----------
    log('touch test');
    await page.setViewport(390, 780, { mobile: true, touch: true });
    await page.goto(homeUrl, { timeout });
    const tapSelector = await page.eval(`(() => {
      const here = location.pathname.replace(/\\/$/, '') || '/';
      const controls = Array.prototype.slice.call(document.querySelectorAll('nav a, nav button, header a, header button, [role=navigation] a, [role=navigation] button, a[href], button, [role=button]'));
      const usable = function (el, index) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 20) return false;
        if (el.closest('[aria-hidden="true"]')) return false;
        if (/logout|sign out|delete|cancel/i.test(el.innerText || '')) return false;
        // Skip the brand link and anything already marked as the current page.
        if (index === 0) return false;
        if (el.getAttribute('aria-current') === 'page') return false;
        try {
          const u = new URL(el.getAttribute('href') || '', location.origin);
          if (u.origin === location.origin && (u.pathname.replace(/\\/$/, '') || '/') === here && !u.hash) return false;
        } catch (e) {}
        return true;
      };
      const scored = controls.map(function (el, i) { return { el: el, i: i }; }).filter(function (x) { return usable(x.el, x.i); });
      const inNav = scored.find(function (x) { return x.el.closest('nav, header, [role=navigation]'); }) || scored[0];
      const el = inNav ? inNav.el : null;
      if (!el) return null;
      el.setAttribute('data-mvp442-tap', '1');
      return '[data-mvp442-tap="1"]';
    })()`);
    if (tapSelector) {
      const tap = await safe('tap', () => page.tapProbe(tapSelector));
      signals.touch = { selector: tapSelector, ...(tap || {}) };
    } else {
      signals.touch = { skipped: true, reason: 'no control large enough to tap was found' };
    }
    await page.setViewport(1440, 900);

    // ---------- 9. interactive pages and storage ----------
    log('secondary pages');
    const candidates = [];
    const seenCandidate = new Set();
    for (const r of discoveredRoutes || []) {
      if (seenCandidate.has(r.path)) continue;
      seenCandidate.add(r.path);
      candidates.push(r);
    }
    for (const link of pickLinks(homeProbe, origin, maxPages + 4)) {
      if (seenCandidate.has(link.path)) continue;
      seenCandidate.add(link.path);
      candidates.push(link);
    }
    const formish = candidates.find((c) => /log|add|new|create|record|enter|track|entry|start|profile|settings|account/i.test(c.path));
    const visited = [];
    for (const link of candidates) {
      if (visited.length >= maxPages) break;
      if (formish && link.path === formish.path) continue;
      visited.push(link);
    }
    for (const link of visited) {
      log('page ' + link.path);
      try {
        const pageData = await probePage(link.url, { label: link.name || link.path });
        pageData.path = link.path;
        pageData.url = link.url;
        signals.pages.push(pageData);
        if (shots && signals.pages.length <= 4) {
          await page.screenshot(join(shots, 'page-' + (link.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root') + '.png')).catch(() => {});
        }
      } catch (err) {
        signals.errors.push(`page ${link.path}: ${err.message}`);
      }
    }

    // ---------- 10. persistence attempt ----------
    log('storage attempt');
    const storageNow = await page.eval(`(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookies: document.cookie ? document.cookie.split(';').length : 0 }))()`);
    const anyStorage =
      storageNow.local.length > 0 || storageNow.session.length > 0 || storageNow.cookies > 0 ||
      signals.pages.some((p) => p.probe && (p.probe.storage.local.length > 0 || p.probe.storage.session.length > 0));
    signals.storage = { ...storageNow, detectedBeforeInteraction: anyStorage, afterInteraction: null };

    if (!anyStorage && formish) {
      const attempt = await safe('storage attempt', async () => {
        await page.goto(formish.url, { timeout });
        const formInfo = await page.eval(`(() => {
          const fields = Array.prototype.slice.call(document.querySelectorAll('input:not([type=hidden]):not([type=password]), textarea, select')).filter(function (el) {
            const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.disabled;
          });
          const submit = Array.prototype.slice.call(document.querySelectorAll('button, input[type=submit], [role=button]')).find(function (b) {
            const t = ((b.innerText || b.value || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
            return /save|submit|log|add|continue|next|see|calculate|update|create|start|confirm/.test(t) && !/delete|remove|cancel|logout|sign out|sign in/.test(t);
          });
          return { fields: fields.length, submit: submit ? (submit.innerText || submit.value || '').trim().slice(0, 30) : null };
        })()`);
        if (!formInfo.submit) return { tried: false, reason: 'no submit control found', page: formish.path };

        await page.eval(`(() => {
          const fields = Array.prototype.slice.call(document.querySelectorAll('input:not([type=hidden]):not([type=password]), textarea, select')).filter(function (el) { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.disabled; });
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          fields.forEach(function (el) {
            if (el.tagName === 'SELECT') { if (el.options.length > 1) { el.selectedIndex = 1; el.dispatchEvent(new Event('change', { bubbles: true })); } return; }
            if (el.value) return;
            const v = el.type === 'number' || el.inputMode === 'numeric' ? '2' : '2';
            if (el.tagName === 'TEXTAREA') { el.value = v; } else { setter.call(el, v); }
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          });
          const submit = Array.prototype.slice.call(document.querySelectorAll('button, input[type=submit], [role=button]')).find(function (b) {
            const t = ((b.innerText || b.value || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
            return /save|submit|log|add|continue|next|see|calculate|update|create|start|confirm/.test(t) && !/delete|remove|cancel|logout|sign out|sign in/.test(t);
          });
          if (submit) submit.click();
          return 'submitted';
        })()`);
        await sleep(1800);
        await page.settle({ quietMs: 250, maxMs: 5000 }).catch(() => {});
        const after = await page.eval(`(() => ({
          local: Object.keys(localStorage),
          session: Object.keys(sessionStorage),
          cookies: document.cookie ? document.cookie.split(';').length : 0,
          url: location.href,
          headings: Array.prototype.slice.call(document.querySelectorAll('h1,h2')).map(function (h) { return (h.innerText || '').trim().slice(0, 50); }).slice(0, 4),
        }))()`);
        return { tried: true, submit: formInfo.submit, fields: formInfo.fields, page: formish.path, ...after };
      });
      signals.storage.afterInteraction = attempt;
      if (attempt?.local?.length || attempt?.session?.length || attempt?.cookies) {
        signals.storage.detectedAfterInteraction = true;
      }
    }

    // ---------- 11. login entry point ----------
    log('login entry point');
    const authLink = homeProbe.authCandidates ? homeProbe.authCandidates.find((a) => a.href && isInternalLink(a.href, origin)) : null;
    signals.auth = { candidates: homeProbe.authCandidates || [], landingPasswordFields: homeProbe.passwordFields, visited: null };
    if (authLink) {
      const authData = await safe('auth page', async () => {
        await page.goto(new URL(authLink.href, origin).href, { timeout });
        return page.eval(`(() => ({
          url: location.href,
          headings: Array.prototype.slice.call(document.querySelectorAll('h1,h2')).map(function (h) { return (h.innerText || '').trim().slice(0, 60); }).slice(0, 4),
          oauth: Array.prototype.slice.call(document.querySelectorAll('a[href],button')).map(function (el) { return (el.getAttribute('href') || '') + ' ' + ((el.innerText || '').trim()); }).filter(function (t) { return /google|apple|github|microsoft|oauth|sign in with|log in with|continue with/i.test(t); }).slice(0, 4),
          emailField: !!document.querySelector('input[type=email],input[name*=email i],input[autocomplete=username]'),
          passwordField: !!document.querySelector('input[type=password]'),
        }))()`);
      });
      signals.auth.visited = authData;
    }

    // ---------- 12. extra language
    log('language switch');
    if (homeProbe.langCandidates && homeProbe.langCandidates.length) {
      await page.goto(homeUrl, { timeout });
      const candidate = homeProbe.langCandidates.find((c) => !/^(en|eng|english)$/i.test(c.name));
      if (candidate) {
        const result = await safe('i18n', async () => {
          const before = await page.eval(`({ lang: document.documentElement.lang, title: document.title, text: document.body.innerText.slice(0, 200) })`);
          let clicked = null;
          if (candidate.tag === 'select') {
            clicked = await page.eval(`(() => {
              const sel = Array.prototype.slice.call(document.querySelectorAll('select')).find(function (s) {
                return ('select:' + (s.getAttribute('aria-label') || s.name || s.id || 'language')) === ${JSON.stringify(candidate.name)};
              });
              if (!sel) return null;
              const next = Array.prototype.slice.call(sel.options).find(function (o, i) { return i > 0 && o.value; });
              if (!next) return null;
              window.__442lang = 'alive';
              sel.value = next.value;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              return next.textContent.trim();
            })()`);
          } else {
            clicked = await page.eval(`(() => {
              const els = Array.prototype.slice.call(document.querySelectorAll('a,button,[role=button],[role=link]'));
              const target = els.find(function (el) {
                const t = ((el.innerText || el.getAttribute('aria-label') || '').trim());
                const lang = el.getAttribute('lang') || el.getAttribute('hreflang') || '';
                return ${JSON.stringify(candidate.name)} === t || (${JSON.stringify(candidate.lang)} && (lang === ${JSON.stringify(candidate.lang)} || el.getAttribute('hreflang') === ${JSON.stringify(candidate.lang)}) && t.length <= 12);
              });
              if (!target) return null;
              window.__442lang = 'alive';
              target.click();
              return (target.innerText || target.getAttribute('aria-label') || '').trim();
            })()`);
          }
          await sleep(1200);
          await page.settle({ quietMs: 250, maxMs: 4000 }).catch(() => {});
          const after = await page.eval(`({ lang: document.documentElement.lang, title: document.title, text: document.body.innerText.slice(0, 200), sameDocument: window.__442lang === 'alive', url: location.href })`);
          return { candidate: candidate.name, clicked, langBefore: before.lang, langAfter: after.lang, titleChanged: before.title !== after.title, textChanged: before.text !== after.text, sameDocument: after.sameDocument, url: after.url };
        });
        signals.i18n = result;
      }
    }
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  // ---------- 13. image weights (from performance entries + direct fetch fallback) ----------
  const seen = new Set();
  signals.imageWeights = [];
  for (const p of signals.pages) {
    if (!p.probe) continue;
    for (const img of p.probe.images) {
      if (!img.src || seen.has(img.src)) continue;
      seen.add(img.src);
      const fromPerf = (p.probe.resources || []).find((r) => r.name === img.src);
      const entry = { url: img.src, displayWidth: img.displayWidth, displayHeight: img.displayHeight, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, alt: img.alt, bytes: fromPerf?.bytes || 0, hasDimensions: !!(img.widthAttr || img.heightAttr) };
      if (!entry.bytes) {
        const got = await safe('img size ' + img.src.slice(-30), async () => {
          const res = await fetch(img.src, { signal: AbortSignal.timeout(12000) });
          const buf = Buffer.from(await res.arrayBuffer());
          return { status: res.status, bytes: buf.length, type: res.headers.get('content-type') || '' };
        });
        if (got) Object.assign(entry, got);
      }
      signals.imageWeights.push(entry);
    }
  }
  signals.imageWeights.sort((a, b) => (b.bytes || 0) - (a.bytes || 0));
  signals.imageWeights = signals.imageWeights.slice(0, 20);

  signals.finishedAt = new Date().toISOString();
  if (signals.raw) {
    signals.raw.totalResourceBytes = signals.pages
      .flatMap((p) => (p.probe?.resources || []).map((r) => r.bytes))
      .reduce((a, b) => a + b, 0);
  }
  return signals;
}
