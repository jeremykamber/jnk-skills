// A small Chrome DevTools Protocol client. No dependencies: Node's built-in WebSocket.
// One browser websocket, one flat session per tab.
import { launchChrome } from './chrome.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One websocket serves the browser and every page session. Each Cdp instance owns
// a session id (or none for the browser) and only resolves messages addressed to it.
const REGISTRY = new WeakMap();

function dispatch(ws, msg) {
  const instances = REGISTRY.get(ws);
  if (!instances) return;
  for (const inst of instances) {
    const target = msg.sessionId || undefined;
    if (target !== inst.id) continue;
    if (msg.id && inst.pending.has(msg.id)) {
      const { resolve, reject } = inst.pending.get(msg.id);
      inst.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message + ' (' + msg.error.code + ')'));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of inst.listeners) fn(msg.method, msg.params, msg.sessionId);
    }
  }
}

export class Cdp {
  constructor(ws, id) {
    this.ws = ws;
    this.id = id; // session id, or undefined for the browser-level session
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Set();
    if (!REGISTRY.has(ws)) REGISTRY.set(ws, new Set());
    REGISTRY.get(ws).add(this);
  }

  detach() {
    const set = REGISTRY.get(this.ws);
    if (set) set.delete(this);
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('devtools websocket failed')), {
        once: true,
      });
    });
    const cdp = new Cdp(ws, undefined);
    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      dispatch(ws, msg);
    });
    ws.addEventListener('close', () => {
      for (const inst of REGISTRY.get(ws) || []) {
        for (const { reject } of inst.pending.values()) reject(new Error('page closed'));
        inst.pending.clear();
      }
    });
    return cdp;
  }

  send(method, params = {}) {
    const id = ++this.seq;
    const payload = { id, method, params };
    if (this.id) payload.sessionId = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }
      }, 30000).unref?.();
    });
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Create a page in its own session. */
  async newPage() {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, sessionId, targetId);
    await page.init();
    return page;
  }

  async close() {
    this.detach();
  }
}

export class Page {
  constructor(browserCdp, sessionId, targetId) {
    this.browser = browserCdp;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.cdp = new Cdp(browserCdp.ws, sessionId);
    this.consoleErrors = [];
    this.pageErrors = [];
    this.failedRequests = [];
    this.navigations = 0;
    this.lastUrl = 'about:blank';
  }

  async init() {
    const s = this.cdp;
    await s.send('Page.enable');
    await s.send('Runtime.enable');
    await s.send('Network.enable');
    await s.send('Log.enable');
    s.on((method, params, session) => {
      if (session && session !== this.sessionId) return;
      if (method === 'Runtime.exceptionThrown') {
        const d = params.exceptionDetails;
        this.pageErrors.push(d.exception?.description || d.text || 'unknown error');
      } else if (method === 'Log.entryAdded') {
        const e = params.entry;
        if (e.level === 'error') this.consoleErrors.push(e.text);
      } else if (method === 'Network.loadingFailed') {
        if (!params.canceled) {
          this.failedRequests.push({ url: params.requestId, error: params.errorText });
        }
      }
    });
  }

  async setViewport(width, height, { mobile = false, touch = false } = {}) {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
      screenWidth: width,
      screenHeight: height,
    });
    if (touch) await this.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    else await this.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  }

  /** Navigate and wait until the page looks settled (load + quiet network + stable DOM). */
  async goto(url, { timeout = 45000 } = {}) {
    this.pageErrors.length = 0;
    this.consoleErrors.length = 0;
    this.failedRequests.length = 0;
    this.lastUrl = url;
    let loaded = false;
    const off = this.cdp.on((method, _params, session) => {
      if (method === 'Page.loadEventFired' && (!session || session === this.sessionId)) loaded = true;
    });

    const nav = await this.cdp.send('Page.navigate', { url });
    if (nav.errorText) {
      off();
      throw new Error('Navigation failed: ' + nav.errorText);
    }

    const started = Date.now();
    while (!loaded && Date.now() - started < timeout) await sleep(50);
    off();
    if (!loaded) throw new Error('Page did not finish loading within ' + timeout / 1000 + 's');

    await this.settle();
    return this;
  }

  /** Wait for network quiet and a stable amount of rendered text. */
  async settle({ quietMs = 350, maxMs = 12000 } = {}) {
    const started = Date.now();
    let last = -1;
    let stableFor = 0;
    while (Date.now() - started < maxMs) {
      const info = await this.eval('({ len: document.body ? document.body.innerText.length : 0 })');
      const len = info?.len ?? 0;
      if (len === last && len > 0) stableFor += 150;
      else stableFor = 0;
      last = len;
      if (stableFor >= Math.max(quietMs, 450)) break;
      await sleep(150);
    }
  }

  async eval(expression, { awaitPromise = true } = {}) {
    const res = await this.cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
      replMode: false,
    });
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      const where = String(expression).slice(0, 160).replace(/\s+/g, ' ');
      throw new Error('Page script error: ' + msg + '\n  in: ' + where);
    }
    return res.result?.value;
  }

  async screenshot(path) {
    const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path, Buffer.from(data, 'base64'));
  }

  /** Run axe-core against the current page. Returns { violations, incomplete, passes } counts. */
  async runAxe(axeSource) {
    await this.eval(`${axeSource}\n;typeof axe !== 'undefined' ? 'ok' : 'missing'`);
    const raw = await this.eval(
      `(() => {
        const tagsById = {};
        axe.getRules().forEach(function (r) { tagsById[r.ruleId] = r.tags; });
        return axe.run(document, { resultTypes: ['violations','incomplete'], runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] } }).then(function (r) { return JSON.stringify({
          violations: r.violations.map(function (v) { return { id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, tags: tagsById[v.id] || [], nodes: v.nodes.length, samples: v.nodes.slice(0,4).map(function (n) { return { target: n.target.join(' '), html: (n.html||'').slice(0,160), summary: (n.failureSummary||'').replace(/\\s+/g,' ').slice(0,220) }; }) }; }),
          incomplete: r.incomplete.map(function (v) { return { id: v.id, nodes: v.nodes.length }; })
        }); });
      })()`,
    );
    return JSON.parse(raw);
  }

  /** Move the mouse to an element's centre and report whether its style changed (hover effect). */
  async hoverProbe(selector) {
    const box = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      const cs = getComputedStyle(el);
      window.__442hover = { bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow, transform: cs.transform, opacity: cs.opacity };
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!box) return null;
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await sleep(260);
    const changed = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || !window.__442hover) return null;
      const cs = getComputedStyle(el);
      const now = { bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow, transform: cs.transform, opacity: cs.opacity };
      const before = window.__442hover;
      return Object.keys(now).filter(k => now[k] !== before[k]);
    })()`);
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    return changed;
  }

  /** Tap an element with a real touch event, then report whether the page reacted. */
  async tapProbe(selector) {
    const before = await this.eval(
      `({ url: location.href, text: (document.body && document.body.innerText || '').slice(0, 300) })`,
    );
    const box = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!box) return null;
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x, y: box.y }],
    });
    await sleep(60);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(600);
    // A tap can start a navigation. Never assume the old document is still there.
    await this.settle({ quietMs: 200, maxMs: 4000 }).catch(() => {});
    const after = await this.eval(
      `({ url: location.href, text: (document.body && document.body.innerText || '').slice(0, 300) })`,
    ).catch(() => null);
    if (!after) return { urlChanged: true, docChanged: true };
    return { urlChanged: after.url !== before.url, docChanged: after.text !== before.text };
  }

  async close() {
    try {
      await this.cdp.send('Target.closeTarget', { targetId: this.targetId });
    } catch {}
    this.cdp.detach();
    await this.cdp.close();
  }
}

export async function startBrowser(opts) {
  const chrome = await launchChrome(opts);
  const version = await (await fetch(`http://127.0.0.1:${chrome.port}/json/version`)).json();
  const cdp = await Cdp.connect(version.webSocketDebuggerUrl);
  return {
    chrome,
    cdp,
    browserVersion: version.Browser,
    async newPage() {
      return cdp.newPage();
    },
    async close() {
      await cdp.close().catch(() => {});
      await chrome.close();
    },
  };
}
