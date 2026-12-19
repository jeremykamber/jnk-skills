/*
 * jnk-whiteboard page engine.
 *
 * Reads the embedded board JSON, renders the interactive canvas, keeps
 * local changes in localStorage and exports a handback file when the
 * human presses Cmd/Ctrl+Enter (or POSTs it when served by board.mjs serve).
 * All pure model work lives in board-core.js (window.BoardCore).
 */
(function () {
  'use strict';

  const C = window.BoardCore;
  const dataEl = document.getElementById('board-data');
  const sourceBoard = C.normalizeBoard(JSON.parse(dataEl.textContent));
  const LIVE = document.documentElement.dataset.live === '1';
  const SOURCE_REV = document.documentElement.dataset.sourceRev || '0';
  const STORE_KEY = `jnk-whiteboard:${sourceBoard.id}:${SOURCE_REV}`;
  const THEME_KEY = 'jnk-whiteboard-theme';
  const PREV_SOURCE_KEY = `jnk-whiteboard:prev-source:${sourceBoard.id}`;
  const LAST_HANDOFF_KEY = `jnk-whiteboard:handoff:${sourceBoard.id}`;

  /* ------------------------------ elements ------------------------------ */

  const $ = id => document.getElementById(id);
  const canvasEl = $('canvas');
  const worldEl = $('world');
  const edgesEl = $('edges');
  const nodesLayer = $('nodes');
  const titleInput = $('board-title');
  const saveStateEl = $('save-state');
  const undoBtn = $('undo-btn');
  const redoBtn = $('redo-btn');
  const groupBtn = $('group-btn');
  const briefBtn = $('brief-btn');
  const suggestBtn = $('suggest-btn');
  const suggestCount = $('suggest-count');
  const handbackBtn = $('handback-btn');
  const themeBtn = $('theme-btn');
  const helpBtn = $('help-btn');
  const historyBtn = $('history-btn');
  const diffBtn = $('diff-btn');
  const walkthroughBtn = $('walkthrough-btn');
  const quickEl = $('composer-quick');
  const stagingZone = $('staging-zone');
  const diffBar = $('diff-bar');
  const diffBarText = $('diff-bar-text');
  const diffBarClose = $('diff-bar-close');
  const diffLayer = $('diff-layer');
  const walkthroughBar = $('walkthrough-bar');
  const walkthroughText = $('walkthrough-text');
  const walkthroughPrev = $('walkthrough-prev');
  const walkthroughNext = $('walkthrough-next');
  const walkthroughClose = $('walkthrough-close');
  const menuBtn = $('menu-btn');
  const menuEl = $('menu');
  const selBar = $('selection-bar');
  const composerEl = document.querySelector('.composer');
  const composerInput = $('composer-input');
  const composerSend = $('composer-send');
  const composerAbout = $('composer-about');
  const agentNote = $('agent-note');
  const agentNoteText = $('agent-note-text');
  const agentNoteOpen = $('agent-note-open');
  const agentNoteClose = $('agent-note-close');
  const zoomPct = $('zoom-pct');
  const drawerEl = $('drawer');
  const drawerTitle = $('drawer-title');
  const drawerBody = $('drawer-body');
  const drawerClose = $('drawer-close');
  const modalEl = $('modal');
  const modalBody = $('modal-body');
  const modalClose = $('modal-close');
  const contextEl = $('context');
  const toastEl = $('toast');

  /* ------------------------------- state ------------------------------- */

  let hadLocalState = false;

  function loadInitial() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.state && parsed.state.id === sourceBoard.id && Array.isArray(parsed.state.nodes)) {
          hadLocalState = true;
          return C.normalizeBoard(parsed.state);
        }
      }
    } catch (error) {
      // A bad stored blob is treated as no stored blob.
    }
    return C.clone(sourceBoard);
  }

  // A new source hash means the agent rebuilt the board. Compare that new
  // source with what the human handed back (or with the last source seen)
  // so the page can open straight into an agent-edit diff overlay.
  function detectAgentEdit() {
    try {
      const prevRaw = localStorage.getItem(PREV_SOURCE_KEY);
      const handoffRaw = localStorage.getItem(LAST_HANDOFF_KEY);
      const prevSource = prevRaw ? JSON.parse(prevRaw) : null;
      const handoff = handoffRaw ? JSON.parse(handoffRaw) : null;
      let baseline = null;
      if (handoff && handoff.sourceRev && handoff.sourceRev !== SOURCE_REV && handoff.state && Array.isArray(handoff.state.nodes)) {
        baseline = C.normalizeBoard(handoff.state);
      } else if (prevSource && Array.isArray(prevSource.nodes)) {
        baseline = C.normalizeBoard(prevSource);
      }
      if (baseline && !C.isEmptyDiff(C.diffState(baseline, sourceBoard))) pendingAgentBaseline = baseline;
      localStorage.setItem(PREV_SOURCE_KEY, JSON.stringify(sourceBoard));
    } catch (error) {
      // Storage unavailable: no agent-edit diff this session.
    }
  }

  let pendingAgentBaseline = null;
  detectAgentEdit();

  let state = loadInitial();
  let history = [C.clone(state)];
  let future = [];
  let view = { x: 0, y: 0, scale: 1 };
  let L = C.layoutBoard(state);
  let selection = new Set();
  let selectedEdge = null;
  let tool = 'select';
  let editing = null;
  let drawerMode = null;
  let drag = null;
  let liveBoxes = null;
  let spaceDown = false;
  let clipboard = null;
  let pendingAbout = [];
  let shapeChoice = '';
  let lastExportHash = null;
  let agentNoteDismissed = null;
  let saveTimer = null;
  let toastTimer = null;
  let inspSnap = null;
  let ctxTarget = null;
  let titleSnap = null;
  let diffOverlay = null;
  let quickActionList = [];
  let walkthroughIndex = -1;
  let walkthroughOrder = [];

  const MIN_W = { note: 140, card: 180, stage: 140, node: 150, text: 120, column: 200, frame: 200 };
  const SNAP = 8;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const snap = v => Math.round(v / SNAP) * SNAP;

  /* ------------------------------ icons/esc ------------------------------ */

  const ICON_PATHS = {
    check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    coin: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7"/><path d="M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
    cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8z"/><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3v2M12 3v2"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-16z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    box: '<path d="M4 7.5L12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5L12 12l8-4.5M12 12v9"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z"/>',
    doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    route: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h6a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.1M4 12h.1M4 18h.1"/>',
    lightbulb: '<path d="M9 18h6M10 21h4"/><path d="M8 14a6 6 0 1 1 8 0c-.8.7-1 1.4-1 2H9c0-.6-.2-1.3-1-2z"/>',
    bug: '<rect x="8" y="8" width="8" height="11" rx="4"/><path d="M9 8a3 3 0 0 1 6 0M4 11h4M16 11h4M4 17h4M16 17h4M12 8v11"/>',
    rocket: '<path d="M12 3c3 2 5 5.5 5 9l-2.5 2.5h-5L7 12c0-3.5 2-7 5-9z"/><circle cx="12" cy="10" r="1.5"/><path d="M9.5 14.5L7 18l3-1M14.5 14.5L17 18l-3-1"/>',
    scale: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.5 6a3 3 0 0 0 5 0zM19 7l-2.5 6a3 3 0 0 0 5 0z"/>',
    dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>'
  };

  const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  function iconSvg(name) {
    const body = ICON_PATHS[name] || ICON_PATHS.dot;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getNode(id) {
    return state.nodes.find(n => n.id === id) || null;
  }

  function getEdge(id) {
    return state.edges.find(e => e.id === id) || null;
  }

  function labelOf(n) {
    return C.nodeLabel(n);
  }

  function rich(text) {
    const safe = esc(text);
    const inline = s => s
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
    return safe.split(/\n{2,}/).map(block => {
      const lines = block.split('\n');
      let out = '';
      let inList = false;
      for (const line of lines) {
        if (/^\s*[-*]\s+/.test(line)) {
          if (!inList) { out += '<ul>'; inList = true; }
          out += `<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`;
        } else {
          if (inList) { out += '</ul>'; inList = false; }
          if (line.trim()) out += `<p>${inline(line)}</p>`;
        }
      }
      if (inList) out += '</ul>';
      return out;
    }).join('');
  }

  /* ------------------------------ view ------------------------------ */

  function clientToWorld(clientX, clientY) {
    return { x: (clientX - view.x) / view.scale, y: (clientY - view.y) / view.scale };
  }

  function worldToScreen(x, y) {
    return { x: x * view.scale + view.x, y: y * view.scale + view.y };
  }

  let renderingCanvas = false;

  function zoomMode() {
    return view.scale < 0.55 ? 'far' : 'near';
  }

  function applyView() {
    worldEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    const step = 24 * view.scale;
    canvasEl.style.backgroundSize = `${step}px ${step}px`;
    canvasEl.style.backgroundPosition = `${view.x}px ${view.y}px`;
    zoomPct.textContent = `${Math.round(view.scale * 100)}%`;
    worldEl.style.setProperty('--inv-scale', String(1 / view.scale));
    // Semantic zoom: below 55% the canvas drops detail text and keeps
    // titles, so a large board still reads as an architecture.
    const far = zoomMode() === 'far';
    const changed = canvasEl.dataset.zoom !== (far ? 'far' : 'near');
    canvasEl.dataset.zoom = far ? 'far' : 'near';
    zoomPct.title = far
      ? 'Outline zoom: card bodies and metadata are folded into titles. Click for 100%.'
      : 'Reset to 100% (0)';
    if (changed && !renderingCanvas && nodesLayer.children.length) {
      // Crossing the outline threshold changes measured card heights, so the
      // edge layer and chip anchors are rebuilt against the visible boxes.
      const boxes = liveBoxes || L.boxes;
      drawEdges(boxes);
      renderChips(boxes);
      if (diffOverlay) applyDiffOverlay();
    }
  }

  function setZoom(next, cx, cy) {
    const scale = clamp(next, 0.15, 3);
    const px = cx === undefined ? innerWidth / 2 : cx;
    const py = cy === undefined ? innerHeight / 2 : cy;
    const wx = (px - view.x) / view.scale;
    const wy = (py - view.y) / view.scale;
    view.scale = scale;
    view.x = px - wx * scale;
    view.y = py - wy * scale;
    applyView();
    updateSelectionBar();
  }

  function fitBounds(bounds, pad) {
    const narrow = innerWidth < 700;
    const barInset = (diffOverlay || walkthroughIndex >= 0) ? 48 : 0;
    const insets = narrow
      ? { top: 128 + barInset, bottom: 172, left: 24, right: 24 }
      : { top: 86 + barInset, bottom: 150, left: 96, right: 96 };
    const bw = Math.max(160, bounds.maxX - bounds.minX);
    const bh = Math.max(120, bounds.maxY - bounds.minY);
    const availW = Math.max(200, innerWidth - insets.left - insets.right);
    const availH = Math.max(160, innerHeight - insets.top - insets.bottom);
    const extra = pad || 0;
    const scale = clamp(Math.min((availW - extra) / bw, (availH - extra) / bh), 0.15, 1.15);
    view.scale = scale;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    view.x = insets.left + availW / 2 - cx * scale;
    view.y = insets.top + availH / 2 - cy * scale;
    applyView();
    updateSelectionBar();
  }

  function fit() {
    fitBounds(L.bounds);
  }

  function selectionBounds() {
    if (!selection.size) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of selection) {
      const b = (liveBoxes || L.boxes)[id];
      if (!b) continue;
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  }

  function zoomToSelection() {
    const b = selectionBounds();
    if (!b) return fit();
    fitBounds({ minX: b.minX - 40, minY: b.minY - 40, maxX: b.maxX + 40, maxY: b.maxY + 40 }, 0);
  }

  /* ------------------------------ render ------------------------------ */

  function tiltOf(n) {
    if (n.kind !== 'note') return 0;
    return C.tilt(n.id);
  }

  function zIndexFor(n) {
    if (n.kind === 'frame') return 1;
    if (n.kind === 'column') return 2;
    return 3;
  }

  function stickerHTML(icon, color, extraClass) {
    const cls = `sticker${extraClass ? ' ' + extraClass : ''}`;
    return `<span class="${cls}" style="--sticker-bg: var(--note-${esc(color || 'butter')})">${iconSvg(icon || 'dot')}</span>`;
  }

  function noteHTML(n, selected) {
    const check = n.check !== undefined
      ? `<button type="button" class="check" data-check aria-label="${n.check ? 'Mark as not done' : 'Mark as done'}" aria-pressed="${n.check ? 'true' : 'false'}">${iconSvg('check')}</button>`
      : '';
    const title = n.title ? `<div class="note-title" data-edit="title">${esc(n.title)}</div>` : '';
    const meta = (n.owner || n.meta)
      ? `<div class="note-meta" data-open-inspector title="Double-click to edit">${n.owner ? `<span>${esc(n.owner)}</span>` : ''}${n.meta ? `<span>${esc(n.meta)}</span>` : ''}</div>`
      : '';
    return `<div class="box" style="--note-bg: var(--note-${esc(n.color || 'butter')})" data-box>
      ${n.check !== undefined ? `<div class="note-row">${check}<div class="note-text" data-edit="text">${esc(n.text || '')}</div></div>` : `<div class="note-text" data-edit="text">${esc(n.text || '')}</div>`}
      ${title}${meta}
    </div>`;
  }

  function cardHTML(n) {
    const stamp = n.stamp ? `<span class="stamp stamp-${esc(n.stamp.toLowerCase())}">${esc(n.stamp)}</span>` : '';
    const head = `<div class="card-head">${n.icon ? stickerHTML(n.icon, n.color, 'small') : ''}<div class="card-title" data-edit="title">${esc(n.title || '')}</div>${stamp}</div>`;
    const body = n.body ? `<div class="card-body" data-card-body>${rich(n.body)}</div>` : '';
    const sources = n.sources && n.sources.length
      ? `<div class="card-sources">${n.sources.map(s => {
        const label = s.label || s.url || 'source';
        const link = s.url
          ? `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${iconSvg('link')}<span>${esc(label)}</span></a>`
          : `<span class="src">${iconSvg('doc')}<span>${esc(label)}</span></span>`;
        return link;
      }).join('')}</div>`
      : '';
    const owner = n.owner ? `<span class="owner">${esc(n.owner)}</span>` : '';
    const meta = n.meta ? `<span class="meta-tag">${esc(n.meta)}</span>` : '';
    const foot = owner || meta ? `<div class="card-foot" data-open-inspector title="Double-click to edit">${owner}${meta}</div>` : '';
    return `<div class="box" style="--note-bg: var(--note-${esc(n.color || 'paper')})" data-box>${head}${body}${sources}${foot}</div>`;
  }

  function stageHTML(n) {
    const num = L.stageNumbers[n.id] || 1;
    const eyebrow = `STAGE ${String(num).padStart(2, '0')}`;
    return `<div class="stage-card" data-box>
      ${stickerHTML(n.icon, n.color)}
      <div class="stage-eyebrow">${esc(eyebrow)}</div>
      <div class="stage-title" data-edit="title">${esc(n.title || '')}</div>
      ${n.owner ? `<div class="stage-owner" data-open-inspector title="Double-click to edit">${esc(n.owner)}</div>` : ''}
    </div>`;
  }

  function diagramHTML(n) {
    return `<div class="dg-box" style="--note-bg: var(--note-${esc(n.color || 'sky')})" data-box>
      ${stickerHTML(n.icon, n.color, 'small')}
      <div>
        <div class="dg-title" data-edit="title">${esc(n.title || '')}</div>
        ${n.subtitle ? `<div class="dg-sub" data-edit="subtitle">${esc(n.subtitle)}</div>` : ''}
      </div>
    </div>`;
  }

  function textHTML(n) {
    return `<div class="text-body size-${esc(n.size || 'md')}" data-edit="text">${esc(n.text || n.title || '')}</div>`;
  }

  function columnHTML(n) {
    return `<div class="col-box tone-${esc(n.tone || 'neutral')}"><div class="col-head" data-box><div class="col-title" data-edit="title">${esc(n.title || '')}</div>${n.subtitle ? `<div class="col-sub" data-edit="subtitle">${esc(n.subtitle)}</div>` : ''}</div></div>`;
  }

  function frameHTML(n) {
    return `<div class="frame-box"><div class="frame-tab" data-edit="title">${esc(n.title || 'Frame')}</div></div>`;
  }

  function nodeInner(n) {
    switch (n.kind) {
      case 'note': return noteHTML(n);
      case 'card': return cardHTML(n);
      case 'stage': return stageHTML(n);
      case 'node': return diagramHTML(n);
      case 'text': return textHTML(n);
      case 'column': return columnHTML(n);
      case 'frame': return frameHTML(n);
      default: return noteHTML(n);
    }
  }

  function nodeHTML(n, boxes, openTargets) {
    const b = boxes[n.id];
    if (!b) return '';
    const selected = selection.has(n.id);
    const classes = ['node', `kind-${n.kind}`, selected ? 'selected' : ''];
    if (n.kind === 'stage') classes.push(`status-${n.status || 'todo'}`);
    if (n.kind === 'note' && n.check === true) classes.push('is-done');
    if (n.locked) classes.push('locked');
    if (openTargets && openTargets.has(n.id)) classes.push('has-suggestion');
    const isContainer = n.kind === 'frame' || n.kind === 'column';
    const sizeStyle = isContainer
      ? `height:${b.h}px`
      : `min-height:${b.h}px`;
    const resize = selected && selection.size === 1 && !isContainer && !n.locked
      ? '<button type="button" class="resize-handle" data-resize aria-label="Resize width" title="Drag to resize width"></button>'
      : '';
    const lock = n.locked
      ? `<span class="lock-badge" title="Locked in place: unlock with L">${LOCK_SVG}</span>`
      : '';
    return `<div class="${classes.filter(Boolean).join(' ')}" data-id="${esc(n.id)}" data-kind="${n.kind}" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;${sizeStyle};--tilt:${tiltOf(n)}deg;z-index:${zIndexFor(n)}">${nodeInner(n)}${lock}${resize}</div>`;
  }

  function kindLabel(p) {
    return p.kind === 'add' ? '+ new' : p.kind;
  }

  function isProposalLocked(p) {
    return (p.targets || []).some(id => {
      const n = getNode(id);
      return n && n.locked;
    });
  }

  function openProposalEdgeIds() {
    const set = new Set();
    for (const p of state.proposals) if (p.status === 'open' && p.edge) set.add(p.edge);
    return set;
  }

  function suggestionChipsHTML(boxes) {
    const open = state.proposals.filter(p => p.status === 'open' && ((p.targets || []).length || p.edge));
    if (!open.length) return '';
    const inv = 1 / view.scale;
    const gap = 6 * inv;
    const step = 34 * inv;
    const CHIP_H = 30;
    const stack = {};
    const out = [];
    for (const p of open) {
      const targetId = (p.targets || [])[0];
      const b = targetId ? boxes[targetId] : null;
      if (b) {
        const n = stack[targetId] || 0;
        stack[targetId] = n + 1;
        let y = b.y - gap - n * step - CHIP_H;
        const below = y < 8;
        if (below) y = b.y + b.h + gap + n * step;
        out.push(suggestionChipHTML(p, b.x, y, below, false));
        continue;
      }
      if (p.edge) {
        const e = state.edges.find(x => x.id === p.edge);
        const fb = e && boxes[e.from], tb = e && boxes[e.to];
        if (!fb || !tb) continue;
        const mid = C.curveBetween(fb, tb, { curve: e.curve }).mid;
        const key = 'e:' + p.edge;
        const n = stack[key] || 0;
        stack[key] = n + 1;
        out.push(suggestionChipHTML(p, mid.x, mid.y - 12 * inv - n * step - CHIP_H, false, false));
      }
    }
    return out.join('');
  }

  function suggestionChipHTML(p, x, y, below, inZone) {
    const title = `${p.title}${p.detail ? `: ${p.detail}` : ''}`;
    const locked = isProposalLocked(p);
    const cls = `suggestion-chip${below ? ' below' : ''}${inZone ? ' in-zone' : ''}${locked ? ' is-locked' : ''}`;
    const style = inZone ? '' : ` style="left:${x}px;top:${y}px"`;
    const accept = locked
      ? `<button type="button" class="sc-accept sc-lock" disabled aria-label="Locked — unlock to apply" title="Locked — unlock to apply">${LOCK_SVG}</button>`
      : `<button type="button" class="sc-accept" data-act="accept-proposal" data-id="${esc(p.id)}" aria-label="Accept suggestion: ${esc(p.title)}" title="Accept: ${esc(p.title)}">✓</button>`;
    return `<div class="${cls}" data-proposal-chip="${esc(p.id)}"${style} title="${esc(title)}">
      <button type="button" class="sc-main" data-act="open-proposal" data-id="${esc(p.id)}" title="Open this suggestion in the panel. ${esc(title)}">
        <span class="sc-kind">${esc(kindLabel(p))}</span><span class="sc-title">${esc(p.title)}</span>
      </button>
      ${accept}
      <button type="button" class="sc-dismiss" data-act="dismiss-proposal" data-id="${esc(p.id)}" aria-label="Dismiss suggestion: ${esc(p.title)}" title="Dismiss: ${esc(p.title)}">×</button>
    </div>`;
  }

  function renderStaging() {
    const loose = state.proposals.filter(p => p.status === 'open' && !(p.targets || []).length && !p.edge);
    if (!loose.length) {
      stagingZone.hidden = true;
      stagingZone.innerHTML = '';
      return;
    }
    stagingZone.hidden = false;
    stagingZone.innerHTML = `<div class="staging-label">Staging · new from the agent</div>${loose.map(p => suggestionChipHTML(p, 0, 0, false, true)).join('')}`;
  }

  function renderNodes(boxes) {
    const heading = `<h1 class="board-heading" data-heading style="left:${L.title.x}px;top:${L.title.y}px;width:${Math.max(420, L.title.w)}px">${esc(state.title)}</h1>`;
    const order = { frame: 0, column: 1 };
    const list = state.nodes.slice().sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2));
    const openTargets = new Set();
    for (const p of state.proposals) {
      if (p.status !== 'open') continue;
      for (const t of p.targets || []) openTargets.add(t);
    }
    nodesLayer.innerHTML = heading + list.map(n => nodeHTML(n, boxes, openTargets)).join('');
  }

  function displayBoxes(boxes) {
    if (canvasEl.dataset.zoom !== 'far') return boxes;
    const out = {};
    for (const id in boxes) out[id] = Object.assign({}, boxes[id]);
    for (const el of nodesLayer.querySelectorAll('.node')) {
      const kind = el.dataset.kind;
      if (kind !== 'card' && kind !== 'note') continue;
      const b = out[el.dataset.id];
      if (!b) continue;
      const h = el.offsetHeight;
      if (h > 0) b.h = h;
    }
    return out;
  }

  function renderChips(boxes) {
    for (const el of nodesLayer.querySelectorAll('.suggestion-chip')) el.remove();
    const html = suggestionChipsHTML(displayBoxes(boxes));
    if (html) nodesLayer.insertAdjacentHTML('beforeend', html);
  }

  function handleSuggestionChip(act, id) {
    if (act === 'open-proposal') {
      openDrawer('suggestions');
      return;
    }
    const p = state.proposals.find(x => x.id === id);
    if (!p) return;
    const before = C.clone(state);
    if (act === 'accept-proposal') {
      if (isProposalLocked(p)) {
        toast('Locked — unlock the target (L) to apply this suggestion.');
        return;
      }
      if (!C.acceptProposal(state, id)) {
        toast('Could not apply this suggestion to its target.');
        return;
      }
      commit(before);
      toast(`Accepted: ${p.title}`);
    } else if (act === 'dismiss-proposal') {
      if (!C.dismissProposal(state, id)) return;
      commit(before);
      toast(`Dismissed: ${p.title}`);
    }
  }

  function drawEdges(boxes) {
    boxes = displayBoxes(boxes);
    const shape = state.shape;
    const openEdges = openProposalEdgeIds();
    let out = `<defs>
      <marker id="arrow" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.6L9 5L1 8.4z" fill="var(--ink-soft)"/></marker>
      <marker id="arrow-sel" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.6L9 5L1 8.4z" fill="var(--select)"/></marker>
    </defs>`;

    if (shape === 'route' && L.route.length) {
      const points = L.route.map(p => {
        const sb = boxes[p.id];
        if (sb) return { x: sb.x + sb.w / 2, y: sb.y + sb.h + C.SPACE.routeDrop };
        return p;
      });
      const d = C.routePath(points);
      out += `<path class="route-ribbon-under" d="${d}"/><path class="route-ribbon" d="${d}"/>`;
      for (const p of L.route) {
        const sb = boxes[p.id];
        if (!sb) continue;
        const x = sb.x + sb.w / 2;
        const y = sb.y + sb.h + C.SPACE.routeDrop;
        out += `<path class="attach-path" d="M ${x} ${sb.y + sb.h} L ${x} ${y - 13}"/>`;
      }
    }

    const byId = {};
    for (const n of state.nodes) byId[n.id] = n;

    // Dotted parent lines for route stages (and stray column children).
    for (const n of state.nodes) {
      if (!n.parent) continue;
      const parent = byId[n.parent];
      if (!parent) continue;
      if (!(parent.kind === 'stage' || (parent.kind === 'column' && shape !== 'columns'))) continue;
      const pb = boxes[parent.id], cb = boxes[n.id];
      if (!pb || !cb) continue;
      const geo = C.curveBetween(pb, cb, { curve: 0.3 });
      out += `<path class="attach-path" d="${geo.d}"/>`;
    }

    for (const e of state.edges) {
      const fb = boxes[e.from], tb = boxes[e.to];
      if (!fb || !tb) continue;
      const geo = C.curveBetween(fb, tb, { curve: e.curve });
      const selected = selectedEdge === e.id;
      const kindCls = e.kind === 'line' ? '' : e.kind === 'dotted' ? ' kind-dotted' : '';
      const marker = e.kind === 'line' ? '' : ` marker-end="url(#${selected ? 'arrow-sel' : 'arrow'})"`;
      const label = e.label
        ? `<text class="edge-label" x="${geo.mid.x}" y="${geo.mid.y - 6}">${esc(e.label)}</text>`
        : '';
      out += `<g class="edge-group${selected ? ' selected' : ''}${openEdges.has(e.id) ? ' has-suggestion' : ''}" data-edge="${esc(e.id)}">
        <path class="edge-hit" d="${geo.d}"/>
        <path class="edge-path${kindCls}" d="${geo.d}"${marker}/>
        ${label}
      </g>`;
    }

    if (shape === 'route') {
      for (const p of L.route) {
        const sb = boxes[p.id];
        if (!sb) continue;
        const x = sb.x + sb.w / 2;
        const y = sb.y + sb.h + C.SPACE.routeDrop;
        const done = p.status === 'done';
        const active = p.status === 'active';
        const inner = done
          ? '<path d="M-4.6 0.4l3 3 6.2-6.4" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
          : `<text y="0.5">${L.stageNumbers[p.id] || p.index + 1}</text>`;
        out += `<g class="route-marker${done ? ' done' : ''}${active ? ' active' : ''}" data-stage="${esc(p.id)}" transform="translate(${x} ${y})"><circle r="11.5"/>${inner}</g>`;
      }
    }
    edgesEl.innerHTML = out;
  }

  function renderCanvasOnly() {
    renderingCanvas = true;
    const boxes = liveBoxes || L.boxes;
    canvasEl.dataset.zoom = zoomMode();
    renderNodes(boxes);
    drawEdges(boxes);
    renderChips(boxes);
    applyView();
    applyDiffOverlay();
    updateSelectionBar();
    renderingCanvas = false;
  }

  function renderAll() {
    L = C.layoutBoard(state);
    liveBoxes = null;
    document.body.dataset.shape = state.shape;
    renderCanvasOnly();
    renderChrome();
  }

  function updateSelectionBar() {
    if (editing || drag || modalOpen()) {
      selBar.hidden = true;
      return;
    }
    let bounds = null;
    if (selection.size) bounds = selectionBounds();
    if (!bounds && selectedEdge) {
      const e = getEdge(selectedEdge);
      const boxes = liveBoxes || L.boxes;
      const fb = e && boxes[e.from], tb = e && boxes[e.to];
      if (fb && tb) {
        const geo = C.curveBetween(fb, tb, { curve: e.curve });
        bounds = { minX: geo.mid.x, minY: geo.mid.y, maxX: geo.mid.x, maxY: geo.mid.y };
      }
    }
    if (!bounds) { selBar.hidden = true; return; }
    const a = worldToScreen(bounds.minX, bounds.minY);
    const b = worldToScreen(bounds.maxX, bounds.maxY);
    const cx = clamp((a.x + b.x) / 2, 130, innerWidth - 130);
    let top = a.y - 14;
    let below = false;
    if (top < 74) { top = b.y + 16; below = true; }
    selBar.hidden = false;
    selBar.classList.toggle('below', below);
    selBar.style.left = `${cx}px`;
    selBar.style.top = `${top}px`;
    const single = selection.size === 1;
    const anyNode = selection.size > 0;
    const targets = selectedNodes();
    const toggleable = targets.some(n => !n.locked && ((n.kind === 'note' && n.check !== undefined) || n.kind === 'stage'));
    const allLocked = targets.length > 0 && targets.every(n => n.locked);
    const btn = name => selBar.querySelector(`[data-sel="${name}"]`);
    btn('ask').hidden = !anyNode;
    btn('edit').hidden = !single;
    btn('group').hidden = selection.size < 2;
    btn('lock').hidden = !anyNode;
    btn('lock').textContent = allLocked ? 'Unlock' : 'Lock';
    btn('done').hidden = !toggleable;
    btn('duplicate').hidden = !anyNode;
  }

  function suggestionOpenCount() {
    return state.proposals.filter(p => p.status === 'open').length;
  }

  function currentDiff() {
    return C.diffState(sourceBoard, state);
  }

  function isDirty() {
    const diff = currentDiff();
    if (C.isEmptyDiff(diff)) return false;
    return JSON.stringify(diff) !== lastExportHash;
  }

  function setSaveState() {
    const dirty = isDirty();
    const handed = lastExportHash !== null && !dirty;
    if (LIVE) {
      saveStateEl.textContent = handed ? 'handed back' : 'linked';
      saveStateEl.className = `save-state ${handed ? 'ok' : 'live'}`;
      saveStateEl.title = handed
        ? 'Handback sent to the agent. Edit again to send a new one.'
        : `Live link: Hand back writes docs/boards/${state.id}.handback.json next to the board JSON; the agent applies it.`;
      return;
    }
    saveStateEl.textContent = dirty ? 'unsent' : handed ? 'handed back' : 'saved';
    saveStateEl.className = `save-state${dirty ? ' dirty' : handed ? ' ok' : ''}`;
    saveStateEl.title = dirty
      ? 'Local edits are not handed back yet. Press ⌘↵ and review what will be sent.'
      : handed
        ? 'Handback file downloaded and copied to the clipboard; the agent can apply it.'
        : 'Local edits stay in this browser. Press ⌘↵ to hand them back.';
  }

  function renderChrome(keepDrawer) {
    if (document.activeElement !== titleInput) {
      titleInput.value = state.title;
      titleInput.style.width = `${clamp(state.title.length * 8 + 30, 90, 400)}px`;
    }
    document.title = `${state.title} · whiteboard`;
    undoBtn.disabled = history.length <= 1;
    redoBtn.disabled = future.length === 0;
    const open = suggestionOpenCount();
    suggestCount.textContent = String(open);
    suggestBtn.classList.toggle('has-open', open > 0);
    // Hand back earns the loud button only when there are unsent changes and
    // no unreviewed suggestions asking for a call first.
    const dirty = isDirty();
    const changes = dirty ? C.summarizeDiff(currentDiff()).length : 0;
    handbackBtn.textContent = dirty ? `Hand back (${changes})…` : 'Hand back…';
    handbackBtn.className = `pill ${dirty ? (open === 0 ? 'pill-primary' : 'pill-attention') : 'pill-quiet'}`;
    handbackBtn.title = dirty
      ? `Hand back ${changes} change${changes === 1 ? '' : 's'} to the agent${open ? ` · ${open} suggestion${open === 1 ? '' : 's'} still open` : ''} (⌘↵)`
      : `Nothing handed back yet. Hand back opens a panel with the destination and changes (⌘↵).${open ? ` ${open} suggestion${open === 1 ? '' : 's'} open.` : ''}`;
    setSaveState();
    canvasEl.dataset.tool = tool;
    for (const b of document.querySelectorAll('.tool')) {
      b.classList.toggle('on', b.dataset.tool === tool);
    }
    diffBtn.classList.toggle('on', !!diffOverlay);
    walkthroughBtn.classList.toggle('on', walkthroughIndex >= 0);
    renderQuickActions();
    renderStaging();
    renderComposerAbout();
    updateSelectionBar();
    renderAgentNote();
    applyWalkthrough();
    if (!keepDrawer) renderDrawer();
    const sendEmpty = !composerInput.value.trim();
    composerSend.disabled = sendEmpty;
  }

  function renderComposerAbout() {
    const items = pendingAbout.map(id => getNode(id)).filter(Boolean);
    if (!items.length) {
      composerAbout.hidden = true;
      composerAbout.innerHTML = '';
      return;
    }
    composerAbout.hidden = false;
    composerAbout.innerHTML = `<span>About:</span>${items.slice(0, 4).map(n =>
      `<span class="about-chip">${esc(labelOf(n))}</span>`).join('')}${items.length > 4 ? `<span>+${items.length - 4}</span>` : ''}
      <button type="button" class="about-clear" id="about-clear">clear</button>`;
    const clear = $('about-clear');
    if (clear) clear.addEventListener('click', () => { pendingAbout = []; renderComposerAbout(); composerInput.focus(); });
  }

  function renderAgentNote() {
    const agents = state.messages.filter(m => m.role === 'agent');
    const last = agents[agents.length - 1];
    if (!last || agentNoteDismissed === last.id) {
      agentNote.hidden = true;
      return;
    }
    agentNote.hidden = false;
    agentNoteText.textContent = last.text;
    agentNoteOpen.title = last.text;
  }

  /* ------------------------------ toast ------------------------------ */

  function toast(message, ms) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 3400);
  }

  /* ------------------------------ history/save ------------------------------ */

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 160);
  }

  function saveNow() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ savedAt: Date.now(), state }));
    } catch (error) {
      // Storage full or blocked: local edits still live in memory and export.
    }
    setSaveState();
  }

  function pushHistory(before) {
    if (!before) return;
    if (JSON.stringify(before) === JSON.stringify(state)) return;
    history.push(before);
    if (history.length > 100) history.shift();
    future = [];
  }

  function commit(before) {
    if (!before) return;
    if (JSON.stringify(before) === JSON.stringify(state)) return;
    diffOverlay = null;
    pushHistory(before);
    state.updatedAt = Date.now();
    scheduleSave();
    renderAll();
  }

  function undo() {
    if (editing) return;
    if (history.length <= 1) return;
    future.push(C.clone(state));
    state = history.pop();
    diffOverlay = null;
    pruneSelection();
    scheduleSave();
    renderAll();
  }

  function redo() {
    if (editing) return;
    if (!future.length) return;
    history.push(C.clone(state));
    state = future.pop();
    diffOverlay = null;
    pruneSelection();
    scheduleSave();
    renderAll();
  }

  function pruneSelection() {
    selection = new Set([...selection].filter(id => getNode(id)));
    if (selectedEdge && !getEdge(selectedEdge)) selectedEdge = null;
    pendingAbout = pendingAbout.filter(id => getNode(id));
  }

  /* ------------------------------ selection/tools ------------------------------ */

  function setTool(next) {
    tool = next;
    canvasEl.dataset.tool = next;
    for (const b of document.querySelectorAll('.tool')) {
      b.classList.toggle('on', b.dataset.tool === next);
    }
    updateSelectionBar();
  }

  function selectOnly(id) {
    selection = new Set([id]);
    selectedEdge = null;
    renderAll();
  }

  function clearSelection() {
    if (!selection.size && !selectedEdge) return;
    selection = new Set();
    selectedEdge = null;
    renderAll();
  }

  function selectedNodes() {
    return [...selection].map(getNode).filter(Boolean);
  }

  function toggleLock() {
    const targets = selectedNodes();
    if (!targets.length) return;
    const allLocked = targets.every(n => n.locked);
    const before = C.clone(state);
    const boxes = liveBoxes || L.boxes;
    for (const n of targets) {
      if (allLocked) {
        delete n.locked;
        continue;
      }
      n.locked = true;
      if (n.kind !== 'frame' && n.kind !== 'column') {
        const b = boxes[n.id];
        if (b) { n.x = Math.round(b.x); n.y = Math.round(b.y); }
      }
    }
    commit(before);
    toast(allLocked
      ? 'Unlocked.'
      : 'Locked in place. Editor and agent edits leave it alone; suggestions skip it.');
  }

  function deleteSelection() {
    if (!selection.size && !selectedEdge) return;
    const lockedCount = selectedNodes().filter(n => n.locked).length;
    const remove = new Set(selectedNodes().filter(n => !n.locked).map(n => n.id));
    if (!remove.size && !selectedEdge) {
      if (lockedCount) toast('Locked. Unlock the selection first (L).');
      return;
    }
    const before = C.clone(state);
    if (selectedEdge) {
      state.edges = state.edges.filter(e => e.id !== selectedEdge);
      selectedEdge = null;
    }
    if (remove.size) {
      // Deleting a frame or column keeps its children on the board.
      state.nodes = state.nodes.filter(n => !remove.has(n.id));
      for (const n of state.nodes) {
        if (n.parent && remove.has(n.parent)) delete n.parent;
        if (n.members) n.members = n.members.filter(m => !remove.has(m));
      }
      state.edges = state.edges.filter(e => !remove.has(e.from) && !remove.has(e.to));
      for (const p of state.proposals) {
        if (p.targets) p.targets = p.targets.filter(t => !remove.has(t));
        if (p.payload && remove.has(p.payload.parent)) delete p.payload.parent;
      }
      selection = new Set([...selection].filter(id => !remove.has(id)));
    }
    if (lockedCount) toast(`${lockedCount} locked item${lockedCount === 1 ? '' : 's'} kept.`);
    commit(before);
  }

  function duplicateSelection() {
    if (!selection.size) return;
    const before = C.clone(state);
    const map = {};
    const created = [];
    for (const n of selectedNodes()) {
      const copy = C.clone(n);
      delete copy.locked;
      copy.id = C.uid(state, n.kind === 'column' ? 'column' : n.id);
      map[n.id] = copy.id;
      const b = (liveBoxes || L.boxes)[n.id];
      if (b && n.kind !== 'column') {
        copy.x = snap(b.x + 28);
        copy.y = snap(b.y + 28);
      }
      if (copy.parent && map[copy.parent]) copy.parent = map[copy.parent];
      if (copy.members) copy.members = copy.members.map(m => map[m]).filter(Boolean);
      state.nodes.push(copy);
      created.push(copy.id);
    }
    for (const e of state.edges) {
      if (map[e.from] && map[e.to]) {
        const copy = C.clone(e);
        copy.id = C.uid(state, 'e');
        copy.from = map[e.from];
        copy.to = map[e.to];
        state.edges.push(copy);
      }
    }
    selection = new Set(created);
    selectedEdge = null;
    commit(before);
  }

  function copySelection() {
    if (!selection.size) return;
    const nodes = selectedNodes().map(n => C.clone(n));
    const edges = state.edges.filter(e => selection.has(e.from) && selection.has(e.to)).map(e => C.clone(e));
    clipboard = { nodes, edges };
    toast(`Copied ${nodes.length} item${nodes.length === 1 ? '' : 's'}.`);
  }

  function pasteClipboard(atWorld) {
    if (!clipboard || !clipboard.nodes.length) return;
    const before = C.clone(state);
    const map = {};
    for (const n of clipboard.nodes) {
      const copy = C.clone(n);
      delete copy.locked;
      copy.id = C.uid(state, n.kind === 'column' ? 'column' : n.id);
      map[n.id] = copy.id;
    }
    for (const n of clipboard.nodes) {
      const copy = C.clone(n);
      delete copy.locked;
      copy.id = map[n.id];
      if (copy.parent && map[copy.parent]) copy.parent = map[copy.parent];
      if (copy.members) copy.members = copy.members.map(m => map[m]).filter(Boolean);
      if (atWorld && copy.kind !== 'column' && !isFiniteNum(copy.x)) {
        copy.x = snap(atWorld.x + (copy.x || 0) % 32);
        copy.y = snap(atWorld.y + (copy.y || 0) % 32);
      } else if (isFiniteNum(copy.x)) {
        copy.x = snap(copy.x + 28);
        copy.y = snap(copy.y + 28);
      }
      state.nodes.push(copy);
    }
    for (const e of clipboard.edges) {
      const copy = C.clone(e);
      copy.id = C.uid(state, 'e');
      copy.from = map[e.from];
      copy.to = map[e.to];
      state.edges.push(copy);
    }
    selection = new Set(Object.values(map));
    selectedEdge = null;
    commit(before);
    toast('Pasted.');
  }

  function isFiniteNum(v) { return typeof v === 'number' && Number.isFinite(v); }

  function groupSelection() {
    if (selection.size < 2) return;
    const before = C.clone(state);
    const bounds = selectionBounds();
    const members = selectedNodes().filter(n => n.kind !== 'frame').map(n => n.id);
    if (!members.length) return;
    const frame = {
      id: C.uid(state, 'frame'),
      kind: 'frame',
      title: 'New group',
      members
    };
    if (state.shape === 'route' || state.shape === 'columns') {
      frame.x = snap(bounds.minX - 24);
      frame.y = snap(bounds.minY - 40);
      frame.w = snap(bounds.maxX - bounds.minX + 48);
      frame.h = snap(bounds.maxY - bounds.minY + 64);
    }
    state.nodes.push(frame);
    selection = new Set([frame.id]);
    selectedEdge = null;
    commit(before);
    startInlineEdit(frame.id, 'title');
  }

  function ungroupSelection() {
    const frames = selectedNodes().filter(n => n.kind === 'frame');
    if (!frames.length) return;
    const before = C.clone(state);
    const ids = new Set(frames.map(f => f.id));
    state.nodes = state.nodes.filter(n => !ids.has(n.id));
    selection = new Set();
    commit(before);
  }

  function toggleDone() {
    const all = selectedNodes().filter(n => (n.kind === 'note' && n.check !== undefined) || n.kind === 'stage');
    const targets = all.filter(n => !n.locked);
    if (!targets.length) {
      if (all.length) toast('Locked. Unlock the selection first (L).');
      return;
    }
    const before = C.clone(state);
    for (const n of targets) {
      if (n.kind === 'stage') n.status = n.status === 'done' ? 'todo' : 'done';
      else n.check = !n.check;
    }
    commit(before);
  }

  function nudge(dx, dy) {
    if (!selection.size) return;
    const movable = selectedNodes().filter(n => !n.locked);
    if (!movable.length) return;
    const before = C.clone(state);
    const boxes = L.boxes;
    for (const n of movable) {
      const b = boxes[n.id];
      if (!b) continue;
      n.x = snap(b.x + dx);
      n.y = snap(b.y + dy);
    }
    commit(before);
  }

  function askAbout() {
    if (selection.size) pendingAbout = [...selection];
    renderComposerAbout();
    composerInput.focus();
    composerEl.classList.add('focused');
  }

  /* ------------------------------ promote / quick actions ------------------------------ */

  function promoteSelection() {
    const notes = selectedNodes().filter(n => n.kind === 'note' && !n.locked);
    if (!notes.length) {
      const lockedOnly = selectedNodes().some(n => n.kind === 'note' && n.locked);
      toast(lockedOnly ? 'Locked. Unlock the note (L) before promoting it.' : 'Select a note to promote it to a card.');
      return;
    }
    const before = C.clone(state);
    for (const n of notes) {
      const body = n.text || '';
      delete n.text;
      delete n.check;
      n.kind = 'card';
      n.color = 'paper';
      n.icon = n.icon || 'doc';
      n.stamp = 'DRAFT';
      n.body = body;
      if (!n.title) {
        const words = String(body).trim().split(/\s+/).slice(0, 6).join(' ');
        n.title = words ? words.replace(/[.,;:]$/, '') : 'New card';
      }
      if (!n.sources) n.sources = [];
      if (n.w === 224) n.w = 312;
    }
    commit(before);
    toast(`Promoted ${notes.length} note${notes.length === 1 ? '' : 's'} to card${notes.length === 1 ? '' : 's'}. Add sources and a stamp in the editor (Edit).`);
  }

  function quickActions() {
    const nodes = selectedNodes();
    const notes = nodes.filter(n => n.kind === 'note');
    const allLocked = nodes.length > 0 && nodes.every(n => n.locked);
    const actions = [];
    const prompt = (label, text) => actions.push({ label, kind: 'prompt', prompt: text });
    const local = (label, id) => actions.push({ label, kind: 'local', id });
    if (!nodes.length && !selectedEdge) {
      prompt('Critique this board', 'Critique this board: what is weak, missing or unclear?');
      prompt('Find gaps', 'Find gaps: what is missing from this board?');
      prompt('Add edge cases', 'Add missing edge cases as suggestions on the nodes and edges they affect.');
    } else if (selectedEdge) {
      prompt('Edge cases here?', 'What edge cases, failure modes or missing states does this connection need?');
      prompt('Name this flow', 'What short label names what flows across this connection?');
      prompt('Add a failure branch', 'What failure branch does this connection need?');
    } else {
      if (nodes.length >= 2) local('Group these', 'group');
      if (notes.some(n => !n.locked)) local('Promote to card', 'promote');
      local(allLocked ? 'Unlock' : 'Lock', 'lock');
      if (nodes.length === 1) {
        const n = nodes[0];
        if (n.kind === 'stage' || n.kind === 'card' || n.kind === 'node') {
          prompt('Challenge this', 'Challenge this: what is wrong, risky or missing?');
        }
        prompt('Break into subtasks', 'Break this into subtasks with owners.');
        prompt('Link a file', 'Which files in the repo does this link to? Add them as sources.');
      } else {
        prompt('What is the tension here?', 'What is the tension between these notes?');
        prompt('Find gaps', 'Find gaps in these notes.');
      }
    }
    return actions.slice(0, 4);
  }

  function renderQuickActions() {
    const actions = quickActions();
    quickActionList = actions;
    if (actions.length) {
      quickEl.hidden = false;
      quickEl.innerHTML = actions.map((a, i) => `<button type="button" class="quick ${a.kind}" data-quick="${i}" title="${a.kind === 'local' ? 'Acts on the board now' : 'Fills the message box for you to send'}">${esc(a.label)}</button>`).join('');
    } else {
      quickEl.hidden = true;
      quickEl.innerHTML = '';
    }
    const nodes = selectedNodes();
    if (!nodes.length && !selectedEdge) {
      composerInput.placeholder = 'Ask the agent to map something, critique the board, or add ideas';
    } else if (nodes.length === 1) {
      composerInput.placeholder = `Ask about “${labelOf(nodes[0]).slice(0, 32)}”…`;
    } else if (nodes.length > 1) {
      composerInput.placeholder = `Ask about these ${nodes.length} items…`;
    } else {
      composerInput.placeholder = 'Ask about this connection…';
    }
  }

  /* ------------------------------ walkthrough ------------------------------ */

  function walkthroughCandidates() {
    const boxes = L.boxes;
    const eligible = n => n.kind !== 'frame' && n.kind !== 'column' && boxes[n.id];
    const byReading = list => list.slice().sort((a, b) => {
      const ba = boxes[a.id], bb = boxes[b.id];
      const colA = Math.round(ba.x / 40), colB = Math.round(bb.x / 40);
      return colA - colB || ba.y - bb.y;
    }).map(n => n.id);
    const stages = C.ordered(state.nodes.filter(n => n.kind === 'stage' && eligible(n)));
    const columns = C.ordered(state.nodes.filter(n => n.kind === 'column' && eligible(n)));
    if (stages.length) {
      const ids = [];
      const seen = new Set();
      for (const s of stages) {
        if (!seen.has(s.id)) { ids.push(s.id); seen.add(s.id); }
        for (const k of C.ordered(state.nodes.filter(n => n.parent === s.id && eligible(n)))) {
          if (!seen.has(k.id)) { ids.push(k.id); seen.add(k.id); }
        }
      }
      for (const id of byReading(state.nodes.filter(n => eligible(n) && !seen.has(n.id)))) {
        if (!seen.has(id)) { ids.push(id); seen.add(id); }
      }
      return ids;
    }
    if (columns.length) {
      const ids = [];
      const seen = new Set();
      for (const c of columns) {
        for (const k of C.ordered(state.nodes.filter(n => n.parent === c.id && eligible(n)))) {
          if (!seen.has(k.id)) { ids.push(k.id); seen.add(k.id); }
        }
      }
      for (const id of byReading(state.nodes.filter(n => eligible(n) && !seen.has(n.id)))) {
        if (!seen.has(id)) { ids.push(id); seen.add(id); }
      }
      return ids;
    }
    return byReading(state.nodes.filter(eligible));
  }

  function startWalkthrough() {
    diffOverlay = null;
    walkthroughOrder = walkthroughCandidates();
    if (!walkthroughOrder.length) {
      toast('Nothing to walk through yet.');
      return;
    }
    walkthroughIndex = 0;
    selection = new Set();
    selectedEdge = null;
    renderAll();
  }

  function stepWalkthrough(delta) {
    if (walkthroughIndex < 0) return;
    walkthroughOrder = walkthroughOrder.filter(id => getNode(id));
    if (!walkthroughOrder.length) { exitWalkthrough(); return; }
    walkthroughIndex = clamp(walkthroughIndex + delta, 0, walkthroughOrder.length - 1);
    applyWalkthrough();
  }

  function exitWalkthrough() {
    if (walkthroughIndex < 0) return;
    walkthroughIndex = -1;
    document.body.classList.remove('walkthrough');
    walkthroughBar.hidden = true;
    renderAll();
  }

  function toggleWalkthrough() {
    if (walkthroughIndex >= 0) exitWalkthrough();
    else startWalkthrough();
  }

  function applyWalkthrough() {
    const active = walkthroughIndex >= 0 && walkthroughOrder.length > 0;
    document.body.classList.toggle('walkthrough', active);
    if (!active) {
      walkthroughBar.hidden = true;
      for (const el of nodesLayer.querySelectorAll('.walkthrough-current')) el.classList.remove('walkthrough-current');
      for (const g of edgesEl.querySelectorAll('.walkthrough-edge')) g.classList.remove('walkthrough-edge');
      return;
    }
    walkthroughOrder = walkthroughOrder.filter(id => getNode(id));
    if (!walkthroughOrder.length) {
      walkthroughIndex = -1;
      document.body.classList.remove('walkthrough');
      walkthroughBar.hidden = true;
      return;
    }
    walkthroughIndex = clamp(walkthroughIndex, 0, walkthroughOrder.length - 1);
    const currentId = walkthroughOrder[walkthroughIndex];
    for (const el of nodesLayer.querySelectorAll('.node')) {
      el.classList.toggle('walkthrough-current', el.dataset.id === currentId);
    }
    const current = getNode(currentId);
    for (const g of edgesEl.querySelectorAll('.edge-group')) {
      const e = getEdge(g.dataset.edge);
      g.classList.toggle('walkthrough-edge', !!(e && (e.from === currentId || e.to === currentId)));
    }
    walkthroughBar.hidden = false;
    walkthroughText.innerHTML = `<b>${walkthroughIndex + 1} / ${walkthroughOrder.length}</b> ${esc(current ? labelOf(current) : '')}`;
    walkthroughPrev.disabled = walkthroughIndex === 0;
    walkthroughNext.disabled = walkthroughIndex >= walkthroughOrder.length - 1;
  }

  /* ------------------------------ diff overlay ------------------------------ */

  function computeDiffOverlay() {
    if (!diffOverlay) return null;
    const before = C.normalizeBoard(diffOverlay.before);
    const after = state;
    const diff = C.diffState(before, after);
    const beforeLayout = C.layoutBoard(before);
    const added = new Set(diff.added.map(a => a.id));
    const changed = new Set([...diff.edited.map(e => e.id), ...diff.checked.map(c => c.id)]);
    const moved = new Set(diff.moved.map(m => m.id));
    const removedNodes = diff.deleted.map(d => ({
      id: d.id, label: d.label, box: beforeLayout.boxes[d.id]
    })).filter(x => x.box);
    const addedEdges = new Set(diff.edgesAdded.map(e => e.id));
    const removedEdges = new Set(diff.edgesRemoved.map(e => e.id));
    const changedEdges = new Set();
    const bEdges = {};
    for (const e of before.edges) bEdges[e.id] = e;
    for (const e of after.edges) {
      const old = bEdges[e.id];
      if (!old) continue;
      if (old.label !== e.label || old.kind !== e.kind || old.from !== e.from || old.to !== e.to) changedEdges.add(e.id);
    }
    return {
      diff, beforeLayout, beforeEdges: before.edges,
      added, changed, moved, removedNodes, addedEdges, removedEdges, changedEdges,
      lines: C.summarizeDiff(diff)
    };
  }

  function applyDiffOverlay() {
    if (!diffOverlay) {
      diffBar.hidden = true;
      diffLayer.innerHTML = '';
      for (const el of nodesLayer.querySelectorAll('.diff-added, .diff-changed, .diff-moved')) el.classList.remove('diff-added', 'diff-changed', 'diff-moved');
      for (const g of edgesEl.querySelectorAll('.diff-added, .diff-changed')) g.classList.remove('diff-added', 'diff-changed');
      return;
    }
    const r = computeDiffOverlay();
    if (!r) return;
    for (const el of nodesLayer.querySelectorAll('.node')) {
      const id = el.dataset.id;
      el.classList.toggle('diff-added', r.added.has(id));
      el.classList.toggle('diff-changed', r.changed.has(id));
      el.classList.toggle('diff-moved', r.moved.has(id));
    }
    for (const g of edgesEl.querySelectorAll('.edge-group')) {
      const id = g.dataset.edge;
      g.classList.toggle('diff-added', r.addedEdges.has(id));
      g.classList.toggle('diff-changed', r.changedEdges.has(id));
    }
    const ghosts = [];
    for (const rem of r.removedNodes) {
      const b = rem.box;
      ghosts.push(`<div class="diff-ghost diff-removed" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;min-height:${Math.min(Math.max(36, b.h), 110)}px">Removed · ${esc(rem.label)}</div>`);
    }
    let edgeSvg = '';
    const paths = [];
    for (const e of r.beforeEdges) {
      if (!r.removedEdges.has(e.id)) continue;
      const fb = r.beforeLayout.boxes[e.from], tb = r.beforeLayout.boxes[e.to];
      if (!fb || !tb) continue;
      const geo = C.curveBetween(fb, tb, { curve: e.curve });
      paths.push(`<path d="${geo.d}" class="diff-removed-edge"/>`);
      if (e.label) paths.push(`<text class="diff-removed-label" x="${geo.mid.x}" y="${geo.mid.y - 6}">${esc(e.label)}</text>`);
    }
    if (paths.length) edgeSvg = `<svg class="diff-edge-layer" aria-hidden="true">${paths.join('')}</svg>`;
    diffLayer.innerHTML = ghosts.join('') + edgeSvg;
    diffBar.hidden = false;
    const count = r.lines.length;
    diffBarText.textContent = `${diffOverlay.label} · ${count} change${count === 1 ? '' : 's'}`;
  }

  function closeDiffOverlay() {
    if (!diffOverlay) return;
    diffOverlay = null;
    renderAll();
  }

  function showSourceDiff(label) {
    if (walkthroughIndex >= 0) {
      walkthroughIndex = -1;
      document.body.classList.remove('walkthrough');
      walkthroughBar.hidden = true;
    }
    diffOverlay = { before: C.clone(sourceBoard), label: label || "Changes since the agent's version" };
    selection = new Set();
    selectedEdge = null;
    renderAll();
  }

  function toggleSourceDiff() {
    if (diffOverlay) closeDiffOverlay();
    else showSourceDiff();
  }

  function showHistoryDiff(index) {
    const snap = history[index];
    if (!snap) return;
    if (walkthroughIndex >= 0) {
      walkthroughIndex = -1;
      document.body.classList.remove('walkthrough');
      walkthroughBar.hidden = true;
    }
    const steps = history.length - index;
    diffOverlay = { before: C.clone(snap), label: `Compare with undo ${steps} step${steps === 1 ? '' : 's'}` };
    selection = new Set();
    selectedEdge = null;
    closeDrawer();
    renderAll();
  }

  /* ------------------------------ inline editing ------------------------------ */

  function stopEditKeys(el) {
    el.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        el.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelInlineEdit();
      }
    });
  }

  function startInlineEdit(id, field, snapshotOverride, isNew) {
    const n = getNode(id);
    if (!n) return;
    if (n.locked) {
      selection = new Set([id]);
      selectedEdge = null;
      renderAll();
      openDrawer('inspector');
      toast('Locked. Unlock it (L) to edit.');
      return;
    }
    editing = { kind: 'node', id, field, snapshot: snapshotOverride || C.clone(state), isNew: !!isNew };
    selection = new Set([id]);
    selectedEdge = null;
    setTool('select');
    renderAll();
    const host = nodeEl(id);
    if (!host) { editing = null; return; }
    const el = host.querySelector(`[data-edit="${field}"]`);
    if (!el) { editing = null; return; }
    el.setAttribute('contenteditable', 'true');
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.addEventListener('input', () => {
      n[field] = el.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
      scheduleSave();
      drawEdges(liveBoxes || L.boxes);
    });
    el.addEventListener('blur', finishInlineEdit, { once: true });
    stopEditKeys(el);
  }

  function finishInlineEdit() {
    if (!editing || editing.kind !== 'node') return;
    const n = getNode(editing.id);
    const snapShot = editing.snapshot;
    const isNew = editing.isNew;
    editing = null;
    if (n) {
      const empty = (n.text || '').trim() === '' && (n.title || '').trim() === '';
      if (isNew && empty && (n.kind === 'note' || n.kind === 'text')) {
        state = C.clone(snapShot);
        scheduleSave();
        renderAll();
        return;
      }
      if (n.kind === 'text' && (n.text || '').trim() === '') {
        state = C.clone(snapShot);
        scheduleSave();
        renderAll();
        return;
      }
    }
    pushHistory(snapShot);
    state.updatedAt = Date.now();
    scheduleSave();
    renderAll();
  }

  function cancelInlineEdit() {
    if (!editing) return;
    if (editing.kind === 'node') {
      state = C.clone(editing.snapshot);
    } else if (editing.kind === 'heading') {
      state.title = editing.snapshot.title;
    }
    editing = null;
    scheduleSave();
    renderAll();
  }

  function startHeadingEdit(el) {
    if (editing) return;
    editing = { kind: 'heading', snapshot: C.clone(state) };
    el.setAttribute('contenteditable', 'true');
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.addEventListener('input', () => {
      state.title = el.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
      titleInput.value = state.title;
      scheduleSave();
    });
    el.addEventListener('blur', () => {
      if (!editing || editing.kind !== 'heading') return;
      const snapShot = editing.snapshot;
      editing = null;
      if (!state.title.trim()) state.title = 'Untitled board';
      pushHistory(snapShot);
      scheduleSave();
      renderAll();
    }, { once: true });
    stopEditKeys(el);
  }

  function nodeEl(id) {
    for (const el of nodesLayer.querySelectorAll('.node')) {
      if (el.dataset.id === id) return el;
    }
    return null;
  }

  function primaryEditField(n) {
    if (!n) return null;
    if (n.kind === 'text' || n.kind === 'note') return 'text';
    return 'title';
  }

  function editSelected() {
    if (selection.size || selectedEdge) openDrawer('inspector');
  }

  /* ------------------------------ node creation ------------------------------ */

  function containerAt(world) {
    if (state.shape === 'columns') {
      const col = state.nodes.find(n => n.kind === 'column' && L.boxes[n.id] &&
        world.x >= L.boxes[n.id].x && world.x <= L.boxes[n.id].x + L.boxes[n.id].w &&
        world.y >= L.boxes[n.id].y && world.y <= L.boxes[n.id].y + L.boxes[n.id].h);
      return col || null;
    }
    if (state.shape === 'map') {
      const frame = state.nodes.find(n => n.kind === 'frame' && L.boxes[n.id] &&
        world.x >= L.boxes[n.id].x && world.x <= L.boxes[n.id].x + L.boxes[n.id].w &&
        world.y >= L.boxes[n.id].y && world.y <= L.boxes[n.id].y + L.boxes[n.id].h);
      return frame || null;
    }
    return null;
  }

  function createNode(kind, world) {
    const before = C.clone(state);
    const container = containerAt(world);
    const node = { id: C.uid(state, kind === 'column' ? 'column' : kind === 'stage' ? 's' : kind), kind };
    if (kind === 'note') {
      node.color = 'butter';
      node.text = '';
      node.w = 224;
    } else if (kind === 'card') {
      node.color = 'paper';
      node.title = 'New card';
      node.body = '';
      node.w = 312;
    } else if (kind === 'text') {
      node.text = '';
      node.w = 320;
    } else if (kind === 'stage') {
      const stages = state.nodes.filter(n => n.kind === 'stage');
      const maxOrder = stages.reduce((m, s) => Math.max(m, C.isNum(s.order) ? s.order : 0), 0);
      node.title = 'New stage';
      node.icon = 'dot';
      node.color = 'butter';
      node.status = 'todo';
      node.order = maxOrder + 1;
    }
    if (container) {
      node.parent = container.id;
    } else {
      node.x = snap(world.x);
      node.y = snap(world.y);
    }
    state.nodes.push(node);
    selection = new Set([node.id]);
    selectedEdge = null;
    setTool('select');
    scheduleSave();
    renderAll();
    const field = kind === 'note' || kind === 'text' ? 'text' : 'title';
    startInlineEdit(node.id, field, before, true);
  }

  /* ------------------------------ drawer ------------------------------ */

  function openDrawer(mode) {
    drawerMode = mode;
    renderDrawer();
  }

  function closeDrawer() {
    drawerMode = null;
    drawerEl.hidden = true;
    drawerBody.innerHTML = '';
  }

  function renderDrawer() {
    if (!drawerMode) {
      drawerEl.hidden = true;
      return;
    }
    drawerEl.hidden = false;
    if (drawerMode === 'inspector') renderInspector();
    else if (drawerMode === 'suggestions') renderSuggestions();
    else if (drawerMode === 'brief') renderBrief();
    else if (drawerMode === 'handback') renderHandback();
    else if (drawerMode === 'history') renderHistory();
  }

  function colorSwatches(node, field) {
    const current = node[field] || '';
    return `<div class="swatches">${C.COLORS.map(c =>
      `<button type="button" class="swatch${current === c ? ' on' : ''}" data-act="swatch" data-node="${esc(node.id)}" data-field="${field}" data-color="${c}" style="--note-bg: var(--note-${c})" aria-label="${c}" title="${c}"></button>`).join('')}</div>`;
  }

  function ownerMetaHTML(n) {
    if (!['note', 'card', 'stage', 'node'].includes(n.kind)) return '';
    return `<div class="field-2">
      <div class="field"><label>Owner</label><input type="text" data-node="${esc(n.id)}" data-field="owner" value="${esc(n.owner || '')}" placeholder="Name"></div>
      <div class="field"><label>Meta</label><input type="text" data-node="${esc(n.id)}" data-field="meta" value="${esc(n.meta || '')}" placeholder="Week 2"></div>
    </div>`;
  }

  function selectField(label, name, value, options) {
    return `<div class="field"><label>${label}</label><select data-field="${name}">${options.map(o => {
      const val = o.value === undefined ? o.label : o.value;
      return `<option value="${esc(val)}"${String(val) === String(value === undefined ? '' : value) ? ' selected' : ''}>${esc(o.label)}</option>`;
    }).join('')}</select></div>`;
  }

  function iconOptions(value) {
    const list = [{ value: '', label: 'No icon' }].concat(C.ICONS.map(i => ({ value: i, label: i })));
    return selectField('Icon', 'icon', value || '', list);
  }

  function parentOptions(current) {
    const containers = state.nodes.filter(n => {
      if (n.kind === 'stage' || n.kind === 'column' || n.kind === 'frame') return true;
      return false;
    });
    return `<div class="field"><label>Attached to</label><select data-field="parent"><option value="">None (loose)</option>${containers.map(c =>
      `<option value="${esc(c.id)}"${current === c.id ? ' selected' : ''}>${esc(c.kind)} · ${esc(labelOf(c))}</option>`).join('')}</select>
      <span class="field-hint">${state.shape === 'route' ? 'A stage parent stacks the item beside the stage.' : state.shape === 'columns' ? 'A column parent stacks the item inside the column.' : 'A frame parent places the item inside the frame.'}</span></div>`;
  }

  function sourcesEditor(node) {
    const sources = node.sources || [];
    return `<div class="field"><label>Sources</label>
      <div class="sources-editor">
        ${sources.map((s, i) => `<div class="source-row">
          <input type="text" data-node="${esc(node.id)}" data-field="source-label" data-index="${i}" value="${esc(s.label || '')}" placeholder="Label" aria-label="Source label">
          <input type="text" data-node="${esc(node.id)}" data-field="source-url" data-index="${i}" value="${esc(s.url || '')}" placeholder="https://" aria-label="Source URL">
          <button type="button" class="mini-btn" data-act="remove-source" data-node="${esc(node.id)}" data-index="${i}" aria-label="Remove source" title="Remove source">×</button>
        </div>`).join('')}
      </div>
      <div><button type="button" class="mini-btn" data-act="add-source" data-node="${esc(node.id)}" aria-label="Add source" title="Add source">+</button></div>
      <span class="field-hint">Delivered cards should carry at least one source.</span>
    </div>`;
  }

  function renderInspector() {
    if (selectedEdge && !selection.size) {
      const e = getEdge(selectedEdge);
      if (!e) { closeDrawer(); return; }
      const from = getNode(e.from), to = getNode(e.to);
      drawerTitle.textContent = 'Connection';
      drawerBody.innerHTML = `
        <div class="field"><label>Label</label><input type="text" data-edge="${esc(e.id)}" data-field="label" value="${esc(e.label || '')}" placeholder="What flows here?"></div>
        ${selectField('Kind', 'kind', e.kind || 'arrow', [{ value: 'arrow', label: 'Arrow' }, { value: 'line', label: 'Line' }, { value: 'dotted', label: 'Dotted' }]).replace('data-field="kind"', `data-edge="${esc(e.id)}" data-field="kind"`)}
        <div class="field"><span class="field-label">Between</span><span>${esc(from ? labelOf(from) : e.from)} → ${esc(to ? labelOf(to) : e.to)}</span></div>
        <div class="btn-row">
          <button type="button" class="btn" data-act="reverse-edge" data-edge="${esc(e.id)}">Reverse direction</button>
          <button type="button" class="btn danger" data-act="delete">Delete</button>
        </div>`;
      return;
    }
    if (selection.size !== 1) {
      drawerTitle.textContent = 'Edit';
      drawerBody.innerHTML = '<p class="empty">Select one item to edit it. Drag on empty space to pick several.</p>';
      return;
    }
    const n = getNode([...selection][0]);
    if (!n) { closeDrawer(); return; }
    if (n.locked) {
      drawerTitle.textContent = `Locked ${n.kind}`;
      drawerBody.innerHTML = `<p class="empty">This ${esc(n.kind)} is locked in place. Its position and fields stay as they are through layout changes, edits and agent suggestions.</p>
        <div class="btn-row"><button type="button" class="btn primary" data-act="unlock">Unlock</button></div>`;
      return;
    }
    drawerTitle.textContent = `Edit ${n.kind}`;
    const parts = [];

    if (n.kind === 'note') {
      parts.push(`<div class="field"><label>Note</label><textarea data-node="${esc(n.id)}" data-field="text" rows="3" placeholder="Short, concrete note">${esc(n.text || '')}</textarea></div>`);
      parts.push(`<div class="field"><label>Title (optional)</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
      parts.push(ownerMetaHTML(n));
      parts.push(`<div class="field"><label>Colour</label>${colorSwatches(n, 'color')}</div>`);
      parts.push(selectField('Checklist', 'check', n.check === undefined ? 'off' : String(n.check), [
        { value: 'off', label: 'Not a checklist item' },
        { value: 'false', label: 'Action item (open)' },
        { value: 'true', label: 'Action item (done)' }
      ]).replace('data-field="check"', `data-node="${esc(n.id)}" data-field="check"`));
    } else if (n.kind === 'card') {
      parts.push(`<div class="field"><label>Title</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
      parts.push(`<div class="field"><label>Body</label><textarea data-node="${esc(n.id)}" data-field="body" rows="6" placeholder="One idea per paragraph. Use - for bullets and **bold** for emphasis.">${esc(n.body || '')}</textarea><span class="field-hint">Blank line makes a new paragraph. A line starting with "- " becomes a bullet.</span></div>`);
      parts.push(ownerMetaHTML(n));
      parts.push(selectField('Stamp', 'stamp', n.stamp || '', [{ value: '', label: 'No stamp' }].concat(C.STAMPS.map(s => ({ value: s, label: s })))).replace('data-field="stamp"', `data-node="${esc(n.id)}" data-field="stamp"`));
      parts.push(iconOptions(n.icon).replace('data-field="icon"', `data-node="${esc(n.id)}" data-field="icon"`));
      parts.push(sourcesEditor(n));
      parts.push(`<div class="field"><label>Colour</label>${colorSwatches(n, 'color')}</div>`);
    } else if (n.kind === 'stage') {
      parts.push(`<div class="field"><label>Title</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
      parts.push(ownerMetaHTML(n));
      parts.push(selectField('Status', 'status', n.status || 'todo', [
        { value: 'todo', label: 'To do' }, { value: 'active', label: 'Active' }, { value: 'done', label: 'Done' }
      ]).replace('data-field="status"', `data-node="${esc(n.id)}" data-field="status"`));
      parts.push(iconOptions(n.icon).replace('data-field="icon"', `data-node="${esc(n.id)}" data-field="icon"`));
      parts.push(`<div class="field"><label>Badge colour</label>${colorSwatches(n, 'color')}</div>`);
    } else if (n.kind === 'node') {
      parts.push(`<div class="field"><label>Title</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
      parts.push(`<div class="field"><label>Subtitle</label><input type="text" data-node="${esc(n.id)}" data-field="subtitle" value="${esc(n.subtitle || '')}"></div>`);
      parts.push(ownerMetaHTML(n));
      parts.push(iconOptions(n.icon).replace('data-field="icon"', `data-node="${esc(n.id)}" data-field="icon"`));
      parts.push(`<div class="field"><label>Fill</label>${colorSwatches(n, 'color')}</div>`);
    } else if (n.kind === 'text') {
      parts.push(`<div class="field"><label>Text</label><textarea data-node="${esc(n.id)}" data-field="text" rows="3">${esc(n.text || '')}</textarea></div>`);
      parts.push(selectField('Size', 'size', n.size || 'md', [{ value: 'sm', label: 'Small' }, { value: 'md', label: 'Normal' }, { value: 'lg', label: 'Large' }, { value: 'title', label: 'Heading' }]).replace('data-field="size"', `data-node="${esc(n.id)}" data-field="size"`));
    } else if (n.kind === 'column') {
      parts.push(`<div class="field"><label>Title</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
      parts.push(`<div class="field"><label>Subtitle</label><input type="text" data-node="${esc(n.id)}" data-field="subtitle" value="${esc(n.subtitle || '')}"></div>`);
      parts.push(selectField('Tone', 'tone', n.tone || 'neutral', C.TONES.map(t => ({ value: t, label: t }))).replace('data-field="tone"', `data-node="${esc(n.id)}" data-field="tone"`));
    } else if (n.kind === 'frame') {
      parts.push(`<div class="field"><label>Title</label><input type="text" data-node="${esc(n.id)}" data-field="title" value="${esc(n.title || '')}"></div>`);
    }

    if (n.kind !== 'frame') parts.push(parentOptions(n.parent || ''));

    parts.push(`<div class="btn-row">
      ${n.kind === 'note' ? '<button type="button" class="btn" data-act="promote">Promote to card</button>' : ''}
      <button type="button" class="btn" data-act="duplicate">Duplicate</button>
      ${n.kind === 'frame' ? '<button type="button" class="btn" data-act="ungroup">Ungroup</button>' : ''}
      <button type="button" class="btn danger" data-act="delete">Delete</button>
    </div>`);
    drawerBody.innerHTML = parts.join('');
  }

  function renderSuggestions() {
    const proposals = state.proposals;
    const open = proposals.filter(p => p.status === 'open');
    drawerTitle.textContent = `Suggestions (${open.length})`;
    if (!proposals.length) {
      drawerBody.innerHTML = '<p class="empty">No suggestions yet. The agent adds suggestions here when you hand the board back with a question.</p>';
      return;
    }
    const order = [...proposals].sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1));
    drawerBody.innerHTML = order.map(p => {
      const targets = (p.targets || []).map(id => getNode(id)).filter(Boolean);
      const locked = isProposalLocked(p);
      const actions = p.status === 'open'
        ? `${locked
            ? '<button type="button" class="btn" disabled title="Locked — unlock to apply">Locked — unlock to apply</button>'
            : `<button type="button" class="btn primary" data-act="accept" data-id="${esc(p.id)}">Accept</button>`}<button type="button" class="btn" data-act="dismiss" data-id="${esc(p.id)}">Dismiss</button>`
        : `<span class="sug-status ${p.status}">${p.status === 'accepted' ? 'Accepted' : 'Dismissed'}</span><button type="button" class="btn" data-act="reopen" data-id="${esc(p.id)}">${p.status === 'accepted' ? 'Take back' : 'Undo'}</button>`;
      const edge = p.edge ? getEdge(p.edge) : null;
      const edgeChip = edge
        ? `<span class="sug-target sug-edge" title="Anchored to a connection">edge · ${esc(edge.label || `${edge.from} → ${edge.to}`)}</span>`
        : '';
      return `<div class="suggestion ${p.status === 'open' ? 'open' : 'resolved'}" data-proposal="${esc(p.id)}">
        <div class="sug-top"><span class="sug-kind">${esc(kindLabel(p))}</span></div>
        <div class="sug-title">${esc(p.title)}</div>
        ${p.detail ? `<div class="sug-detail">${esc(p.detail)}</div>` : ''}
        ${targets.length || edgeChip ? `<div class="sug-targets">${targets.map(t => `<button type="button" class="sug-target" data-act="select-target" data-id="${esc(t.id)}" title="Select ${esc(labelOf(t))}">${esc(labelOf(t))}</button>`).join('')}${edgeChip}</div>` : ''}
        <div class="sug-actions">${actions}</div>
      </div>`;
    }).join('');
  }

  function renderBrief() {
    const brief = C.buildBrief(state);
    drawerTitle.textContent = 'Brief';
    const stats = [];
    if (brief.stagesTotal) stats.push(`<div class="stat"><b>${brief.stagesDone}/${brief.stagesTotal}</b><span>stages done</span></div>`);
    if (brief.actionsTotal) stats.push(`<div class="stat"><b>${brief.actionsDone}/${brief.actionsTotal}</b><span>actions done</span></div>`);
    stats.push(`<div class="stat"><b>${brief.delivered.length}</b><span>delivered</span></div>`);
    if (brief.openProposals) stats.push(`<div class="stat"><b>${brief.openProposals}</b><span>suggestions open</span></div>`);
    const parts = [];
    parts.push(`<div class="brief-status">${stats.join('')}</div>`);
    if (brief.stagesTotal) {
      const pct = Math.round((brief.stagesDone / brief.stagesTotal) * 100);
      parts.push(`<div class="progress" aria-label="Route progress"><i style="width:${pct}%"></i></div>`);
      parts.push(`<div class="drawer-section"><h3>Route</h3><ul class="brief-list">${brief.stages.map(s =>
        `<li><span class="dot ${s.status}"></span><span>${esc(s.title)}${s.total ? `<small>${s.done} of ${s.total} items done</small>` : ''}</span></li>`).join('')}</ul></div>`);
    }
    if (brief.delivered.length) {
      parts.push(`<div class="drawer-section"><h3>Delivered</h3><ul class="brief-list">${brief.delivered.map(d =>
        `<li><span class="dot done"></span><span>${esc(d.title)}${d.sources.length ? `<small>${d.sources.map(s => esc(s.label || s.url)).join(', ')}</small>` : ''}</span></li>`).join('')}</ul></div>`);
    }
    if (brief.openActions.length) {
      parts.push(`<div class="drawer-section"><h3>Open actions</h3><ul class="brief-list">${brief.openActions.map(a =>
        `<li><span class="dot"></span><span>${esc(a.label)}${a.owner ? `<small>${esc(a.owner)}</small>` : ''}</span></li>`).join('')}</ul></div>`);
    }
    if (brief.accepted.length) {
      parts.push(`<div class="drawer-section"><h3>Accepted decisions</h3><ul class="brief-list">${brief.accepted.map(a =>
        `<li><span class="dot done"></span><span>${esc(a.title)}</span></li>`).join('')}</ul></div>`);
    }
    if (brief.questions.length) {
      parts.push(`<div class="drawer-section"><h3>Questions you asked</h3><ul class="brief-list">${brief.questions.map(q =>
        `<li><span class="dot active"></span><span>${esc(q.text)}</span></li>`).join('')}</ul></div>`);
    }
    if (brief.answers.length) {
      parts.push(`<div class="drawer-section"><h3>From the agent</h3>${brief.answers.map(a => `<p class="brief-note">${esc(a.text)}</p>`).join('')}</div>`);
    }
    if (brief.notes.length) {
      parts.push(`<div class="drawer-section"><h3>Notes</h3>${brief.notes.map(n => `<p class="brief-note">${esc(n)}</p>`).join('')}</div>`);
    }
    if (brief.next) parts.push(`<div class="drawer-section"><h3>Next</h3><p class="brief-note">${esc(brief.next)}</p></div>`);
    parts.push(`<div class="brief-copy"><button type="button" class="btn primary" data-act="copy-brief">Copy brief</button></div>`);
    drawerBody.innerHTML = parts.join('');
  }

  function renderHandback() {
    const { diff, text } = handbackBuild();
    const lines = C.summarizeDiff(diff);
    const cover = composerInput.value.trim();
    const openProps = state.proposals.filter(p => p.status === 'open');
    const mode = LIVE ? 'Live link' : 'File mode';
    const dest = LIVE
      ? `docs/boards/${state.id}.handback.json`
      : `~/Downloads/${state.id}.handback.json`;
    const how = LIVE
      ? 'The local agent server writes the file next to the board JSON. Your agent applies it with <code>board.mjs apply</code>.'
      : 'The page downloads the file and copies the same JSON to your clipboard. Give the file (or paste the JSON) to your agent; it folds it in with <code>board.mjs apply</code>.';
    const suggestions = openProps.length ? `
      <div class="drawer-section handback-warn">
        <h3>Unresolved suggestions · ${openProps.length}</h3>
        <p class="field-hint">Accept or dismiss them here, or leave them open: the agent sees open suggestions as proposals on its next reply.</p>
        <ul class="handback-sug-list">
          ${openProps.map(p => {
            const locked = isProposalLocked(p);
            return `<li>
              <span class="handback-sug-title"><span class="sug-kind">${esc(kindLabel(p))}</span> ${esc(p.title)}</span>
              <span class="handback-sug-actions">
                ${locked
                  ? '<button type="button" class="btn" disabled title="Locked — unlock to apply">Locked — unlock to apply</button>'
                  : `<button type="button" class="btn primary" data-act="accept" data-id="${esc(p.id)}">Accept</button>`}
                <button type="button" class="btn" data-act="dismiss" data-id="${esc(p.id)}">Dismiss</button>
              </span>
            </li>`;
          }).join('')}
        </ul>
      </div>` : '';
    const coverSection = `
      <div class="drawer-section">
        <h3>Cover note</h3>
        ${cover
          ? `<p class="handback-cover">${esc(cover)}</p><p class="field-hint">This text from the message box travels as the handback cover note and clears after sending. <button type="button" class="link-btn" data-act="clear-cover-note">Leave it out</button></p>`
          : '<p class="field-hint">The message box is empty. Type a note there before opening this panel to attach a cover note.</p>'}
      </div>`;
    drawerTitle.textContent = 'Hand back to the agent';
    drawerBody.innerHTML = `
      <div class="handback-dest">
        <span class="field-label">Destination · ${esc(mode)}</span>
        <strong>${esc(dest)}</strong><br>${how}
      </div>
      ${suggestions}
      <div class="drawer-section">
        <h3>Changes since the agent's version</h3>
        ${lines.length
          ? `<ul class="handback-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
          : '<p class="empty">No changes yet. Move or edit something, accept a suggestion, or send a message first.</p>'}
      </div>
      ${coverSection}
      <div class="drawer-section">
        <h3>What is sent</h3>
        <p class="field-hint">The full board state (nodes, positions, edges, suggestions, messages) as JSON, plus the change list above${cover ? ' and the cover note' : ''}. The agent applies it to <code>docs/boards/${esc(state.id)}.board.json</code>.</p>
        <details class="handback-preview"><summary>Preview the change list JSON</summary><pre>${esc(JSON.stringify(diff, null, 2))}</pre></details>
      </div>
      <div class="btn-row">
        <button type="button" class="btn primary" data-act="confirm-handback">${LIVE ? 'Send handback' : 'Save handback file'}</button>
        <button type="button" class="btn" data-act="copy-handback">Copy JSON</button>
        <button type="button" class="btn" data-act="diff-source">Show changes on canvas</button>
      </div>`;
  }

  function renderHistory() {
    const rows = [];
    const currentLines = history.length
      ? C.summarizeDiff(C.diffState(history[history.length - 1], state))
      : C.summarizeDiff(C.diffState(sourceBoard, state));
    rows.push(`<li class="history-row current">
      <div><div class="history-step">Now${pendingSteps() ? ` · ${pendingSteps()}` : ''}</div>
      <div class="history-summary">${currentLines.length ? esc(currentLines.slice(0, 3).join('; ')) : 'No changes since the start'}</div></div>
    </li>`);
    for (let j = history.length - 1; j >= 1; j--) {
      const undoSteps = history.length - j;
      const lines = C.summarizeDiff(C.diffState(history[j], state));
      const diffActive = diffOverlay && JSON.stringify(diffOverlay.before) === JSON.stringify(history[j]);
      rows.push(`<li class="history-row">
        <div><div class="history-step">Undo ${undoSteps} step${undoSteps === 1 ? '' : 's'}</div>
        <div class="history-summary">Restore this and revert: ${esc((lines.slice(0, 3).join('; ') || 'no visible change').slice(0, 200))}${lines.length > 3 ? ` +${lines.length - 3} more` : ''}</div></div>
        <span class="history-actions">
          <button type="button" class="btn${diffActive ? ' on' : ''}" data-act="diff-history" data-index="${j}" title="Show this version against the board as coloured outlines">Diff</button>
          <button type="button" class="btn" data-act="restore-history" data-index="${j}">Restore</button>
        </span>
      </li>`);
    }
    drawerTitle.textContent = 'Version history';
    drawerBody.innerHTML = `
      <p class="history-note">Each step is one board action: a move, an edit, an accepted suggestion, a message or a delete.
      ${future.length ? `${future.length} redo step${future.length === 1 ? '' : 's'} available with Redo (⇧⌘Z).` : 'Restore a version to undo back to it.'}</p>
      <ul class="history-list">${rows.join('')}</ul>`;
  }

  function pendingSteps() {
    if (future.length) return `${future.length} redo available`;
    return '';
  }

  function restoreHistory(index) {
    if (!Number.isInteger(index) || index < 0 || index >= history.length) return;
    let steps = history.length - index;
    while (steps-- > 0 && history.length) {
      future.push(C.clone(state));
      state = history.pop();
    }
    selection = new Set();
    selectedEdge = null;
    pendingAbout = [];
    diffOverlay = null;
    scheduleSave();
    renderAll();
    toast('Restored an earlier version. Redo is available with ⇧⌘Z.');
  }

  /* ------------------------------ drawer events ------------------------------ */

  function applyInspectorField(el) {
    const field = el.dataset.field;
    if (el.dataset.node) {
      const n = getNode(el.dataset.node);
      if (!n) return;
      if (field === 'source-label' || field === 'source-url') {
        const i = Number(el.dataset.index);
        n.sources = n.sources || [];
        if (!n.sources[i]) n.sources[i] = { label: '', url: '' };
        n.sources[i][field === 'source-label' ? 'label' : 'url'] = el.value;
      } else if (field === 'check') {
        if (el.value === 'off') delete n.check;
        else n.check = el.value === 'true';
      } else if (field === 'parent') {
        if (el.value) n.parent = el.value;
        else delete n.parent;
      } else if (field === 'icon' || field === 'stamp' || field === 'subtitle' || field === 'tone' || field === 'size' || field === 'owner' || field === 'meta' || field === 'title' || field === 'text' || field === 'body') {
        if (el.value === '' && ['icon', 'stamp', 'subtitle', 'owner', 'meta'].includes(field)) delete n[field];
        else n[field] = el.value;
      }
    } else if (el.dataset.edge) {
      const e = getEdge(el.dataset.edge);
      if (!e) return;
      if (field === 'label') e.label = el.value;
      else if (field === 'kind') e.kind = el.value;
    }
  }

  drawerBody.addEventListener('focusin', e => {
    if (e.target.matches('[data-field]') && e.target.tagName !== 'SELECT') {
      inspSnap = C.clone(state);
    }
  });

  drawerBody.addEventListener('input', e => {
    const el = e.target;
    if (!el.matches || !el.matches('[data-field]') || el.tagName === 'SELECT') return;
    applyInspectorField(el);
    scheduleSave();
    renderCanvasOnly();
    renderChrome(true);
  });

  drawerBody.addEventListener('focusout', e => {
    if (!e.target.matches || !e.target.matches('[data-field]') || e.target.tagName === 'SELECT') return;
    if (inspSnap) {
      pushHistory(inspSnap);
      inspSnap = null;
      renderChrome();
    }
  });

  drawerBody.addEventListener('change', e => {
    const el = e.target;
    if (!el.matches || el.tagName !== 'SELECT' || !el.dataset.field) return;
    const before = C.clone(state);
    applyInspectorField(el);
    commit(before);
  });

  drawerBody.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const before = C.clone(state);
    if (act === 'confirm-handback') { closeDrawer(); handback(); return; }
    if (act === 'diff-history') { showHistoryDiff(Number(btn.dataset.index)); return; }
    if (act === 'diff-source') {
      closeDrawer();
      showSourceDiff("Changes since the agent's version");
      return;
    }
    if (act === 'clear-cover-note') {
      composerInput.value = '';
      autoGrowComposer();
      renderDrawer();
      renderQuickActions();
      return;
    }
    if (act === 'promote') { promoteSelection(); return; }
    if (act === 'copy-handback') {
      copyText(handbackBuild().text).then(ok => toast(ok ? 'Handback JSON copied.' : 'Clipboard blocked. Use Save handback file instead.'));
      return;
    }
    if (act === 'restore-history') { restoreHistory(Number(btn.dataset.index)); return; }
    if (act === 'unlock') {
      const targets = selectedNodes();
      if (!targets.length) return;
      for (const n of targets) delete n.locked;
      commit(before);
      toast('Unlocked.');
      return;
    }
    if (act === 'delete') { deleteSelection(); return; }
    if (act === 'duplicate') { duplicateSelection(); return; }
    if (act === 'ungroup') { ungroupSelection(); return; }
    if (act === 'swatch') {
      const n = getNode(btn.dataset.node);
      if (!n) return;
      if (btn.dataset.field === 'sticker') n.color = btn.dataset.color;
      else n[btn.dataset.field || 'color'] = btn.dataset.color;
      commit(before);
      return;
    }
    if (act === 'add-source') {
      const n = getNode(btn.dataset.node);
      if (!n) return;
      n.sources = [...(n.sources || []), { label: '', url: '' }];
      commit(before);
      return;
    }
    if (act === 'remove-source') {
      const n = getNode(btn.dataset.node);
      if (!n) return;
      n.sources = (n.sources || []).filter((_, i) => i !== Number(btn.dataset.index));
      commit(before);
      return;
    }
    if (act === 'reverse-edge') {
      const edge = getEdge(btn.dataset.edge);
      if (!edge) return;
      const from = edge.from;
      edge.from = edge.to;
      edge.to = from;
      commit(before);
      return;
    }
    if (act === 'accept') {
      const p = state.proposals.find(x => x.id === btn.dataset.id);
      if (!p) return;
      C.acceptProposal(state, p.id);
      commit(before);
      toast(`Accepted: ${p.title}`);
      return;
    }
    if (act === 'dismiss') {
      const p = state.proposals.find(x => x.id === btn.dataset.id);
      if (!p) return;
      C.dismissProposal(state, p.id);
      commit(before);
      toast(`Dismissed: ${p.title}`);
      return;
    }
    if (act === 'reopen') {
      const p = state.proposals.find(x => x.id === btn.dataset.id);
      if (!p) return;
      C.revertProposal(state, p.id);
      commit(before);
      return;
    }
    if (act === 'select-target') {
      const id = btn.dataset.id;
      if (getNode(id)) {
        selection = new Set([id]);
        selectedEdge = null;
        renderAll();
      }
      return;
    }
    if (act === 'copy-brief') {
      const brief = C.buildBrief(state);
      copyText(brief.text).then(ok => toast(ok ? 'Brief copied.' : 'Could not reach the clipboard; open the brief and copy the text.'));
    }
  });

  drawerClose.addEventListener('click', closeDrawer);

  /* ------------------------------ handback/export ------------------------------ */

  function download(filename, text, type) {
    const blob = new Blob([text], { type: type || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      // fall through to execCommand
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  function handbackBuild() {
    const diff = currentDiff();
    const cover = composerInput.value.trim();
    const payload = {
      board: state.id,
      rev: state.rev || 1,
      exportedAt: new Date().toISOString(),
      state: C.clone(state),
      changes: diff
    };
    if (cover) payload.note = cover;
    return { diff, payload, text: JSON.stringify(payload, null, 2), cover };
  }

  function openHandbackPanel() {
    if (drawerMode === 'handback') closeDrawer();
    else openDrawer('handback');
  }

  function openHistoryPanel() {
    if (drawerMode === 'history') closeDrawer();
    else openDrawer('history');
  }

  function handback() {
    if (editing) finishInlineEdit();
    const { diff, text, cover } = handbackBuild();
    const finish = message => {
      lastExportHash = JSON.stringify(diff);
      try {
        localStorage.setItem(LAST_HANDOFF_KEY, JSON.stringify({ sourceRev: SOURCE_REV, state: C.clone(state) }));
      } catch (error) {
        // Storage unavailable: the next load compares sources instead.
      }
      if (cover) {
        composerInput.value = '';
        autoGrowComposer();
      }
      renderChrome();
      toast(message);
    };
    if (LIVE) {
      fetch('/handback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: text })
        .then(res => {
          if (!res.ok) throw new Error('handback rejected');
          return res.json();
        })
        .then(() => finish('Handed back to the agent.'))
        .catch(() => saveHandbackFile(text, finish));
      return;
    }
    saveHandbackFile(text, finish);
  }

  function saveHandbackFile(text, finish) {
    const filename = `${state.id}.handback.json`;
    download(filename, text);
    copyText(text).then(copied => {
      finish(copied
        ? `${filename} saved to Downloads and copied. Tell the agent to apply it.`
        : `${filename} saved to Downloads. Tell the agent to apply it.`);
    });
  }

  /* ------------------------------ composer ------------------------------ */

  function autoGrowComposer() {
    composerInput.style.height = 'auto';
    composerInput.style.height = `${Math.min(composerInput.scrollHeight, 132)}px`;
    composerSend.disabled = !composerInput.value.trim();
  }

  function sendMessage() {
    const text = composerInput.value.trim();
    if (!text) return;
    const before = C.clone(state);
    const msg = {
      id: C.uid(state, 'm'),
      role: 'human',
      text,
      about: pendingAbout.slice(),
      at: Date.now()
    };
    if (shapeChoice) msg.shape = shapeChoice;
    state.messages.push(msg);
    pendingAbout = [];
    composerInput.value = '';
    autoGrowComposer();
    commit(before);
    agentNoteDismissed = null;
    toast('Message queued. Hand back with ⌘↵ so the agent reads it.');
    composerInput.focus();
  }

  composerInput.addEventListener('input', autoGrowComposer);
  composerInput.addEventListener('focus', () => composerEl.classList.add('focused'));
  composerInput.addEventListener('blur', () => composerEl.classList.remove('focused'));
  composerInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      openHandbackPanel();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
    if (e.key === 'Escape') {
      composerInput.blur();
    }
  });
  composerSend.addEventListener('click', sendMessage);

  for (const chip of document.querySelectorAll('.chip')) {
    chip.addEventListener('click', () => {
      shapeChoice = chip.dataset.shape;
      for (const c of document.querySelectorAll('.chip')) {
        const on = c === chip;
        c.classList.toggle('on', on);
        c.setAttribute('aria-checked', on ? 'true' : 'false');
      }
      composerInput.focus();
    });
  }

  quickEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-quick]');
    if (!btn) return;
    const action = quickActionList[Number(btn.dataset.quick)];
    if (!action) return;
    if (action.kind === 'local') {
      if (action.id === 'group') groupSelection();
      else if (action.id === 'promote') promoteSelection();
      else if (action.id === 'lock') toggleLock();
      return;
    }
    if (selection.size) pendingAbout = [...selection];
    composerInput.value = action.prompt;
    autoGrowComposer();
    renderComposerAbout();
    composerInput.focus();
  });

  stagingZone.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    handleSuggestionChip(btn.dataset.act, btn.dataset.id);
  });

  agentNoteOpen.addEventListener('click', () => openDrawer('brief'));
  agentNoteClose.addEventListener('click', () => {
    const agents = state.messages.filter(m => m.role === 'agent');
    const last = agents[agents.length - 1];
    agentNoteDismissed = last ? last.id : null;
    renderAgentNote();
  });

  /* ------------------------------ pointer interaction ------------------------------ */

  function pointerWorld(e) {
    return clientToWorld(e.clientX, e.clientY);
  }

  function dragTargetIds(primaryId) {
    const n = getNode(primaryId);
    if (!n) return { visual: [primaryId], persist: [primaryId] };
    const members = new Set();
    if (n.kind === 'column') {
      for (const c of state.nodes) if (c.parent === n.id) members.add(c.id);
    }
    if (n.kind === 'frame') {
      for (const c of state.nodes) {
        if (c.parent === n.id || (n.members || []).includes(c.id)) members.add(c.id);
      }
    }
    const visual = [primaryId, ...members];
    // In columns and map shapes, the layout places children relative to a
    // moved container, so only the container needs a pinned coordinate.
    const layoutFollows = (n.kind === 'column' && state.shape === 'columns') || (n.kind === 'frame' && state.shape === 'map');
    const persist = layoutFollows ? [primaryId] : visual;
    return { visual, persist };
  }

  function onPointerDown(e) {
    if (e.button === 2) return;
    hideContextMenu();
    hideMenu();
    const target = e.target;
    hideContextMenu();
    if (target.closest && target.closest('.suggestion-chip')) return;

    if (editing && target.closest && target.closest('[contenteditable="true"]')) return;

    const marker = target.closest && target.closest('.route-marker');
    if (marker && marker.dataset.stage) {
      selectOnly(marker.dataset.stage);
      return;
    }

    const resizeHandle = target.closest && target.closest('[data-resize]');
    if (resizeHandle && selection.size === 1) {
      const id = [...selection][0];
      const node = getNode(id);
      const b = L.boxes[id];
      if (!node || !b) return;
      if (node.locked) { toast('Locked. Unlock it (L) first.'); return; }
      const w = pointerWorld(e);
      drag = { mode: 'resize', id, startW: b.w, startX: w.x, before: C.clone(state), minW: MIN_W[node.kind] || 120 };
      liveBoxes = cloneBoxes(L.boxes);
      canvasEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    if (spaceDown || e.button === 1 || tool === 'hand') {
      drag = { mode: 'pan', startX: e.clientX, startY: e.clientY, viewX: view.x, viewY: view.y };
      canvasEl.classList.add('panning');
      canvasEl.setPointerCapture(e.pointerId);
      updateSelectionBar();
      e.preventDefault();
      return;
    }

    const world = pointerWorld(e);

    if (tool === 'note' || tool === 'card' || tool === 'text' || tool === 'stage') {
      if (tool === 'stage') createNode('stage', world);
      else createNode(tool, world);
      e.preventDefault();
      return;
    }

    if (tool === 'frame') {
      drag = { mode: 'frame', x0: world.x, y0: world.y, x1: world.x, y1: world.y };
      ensureMarquee();
      canvasEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    if (tool === 'connect') {
      const nodeHost = target.closest && target.closest('.node');
      if (!nodeHost || !nodeHost.dataset.id) return;
      const fromId = nodeHost.dataset.id;
      const fromBox = L.boxes[fromId];
      if (!fromBox) return;
      drag = { mode: 'connect', fromId, before: C.clone(state), box: fromBox };
      edgesEl.insertAdjacentHTML('beforeend', '<path class="rubber-line" id="rubber-line"/>');
      canvasEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    // select tool
    const nodeHost = target.closest && target.closest('.node');
    if (nodeHost && nodeHost.dataset.id) {
      if (target.closest('a')) return;
      if (target.closest('[data-check]')) return;
      if (target.closest('[contenteditable="true"]')) return;
      const id = nodeHost.dataset.id;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        if (selection.has(id)) selection.delete(id);
        else selection.add(id);
        selectedEdge = null;
        renderAll();
        if (!selection.has(id)) return;
      } else if (!selection.has(id)) {
        selection = new Set([id]);
        selectedEdge = null;
        renderAll();
      } else if (selectedEdge) {
        selectedEdge = null;
        renderAll();
      }
      const clickedNode = getNode(id);
      if (clickedNode && clickedNode.locked) {
        updateSelectionBar();
        return;
      }
      const ids = [...selection];
      const startBoxes = {};
      for (const sid of ids) {
        const b = L.boxes[sid];
        if (b) startBoxes[sid] = { x: b.x, y: b.y };
      }
      drag = {
        mode: 'drag',
        primary: id,
        startWorld: world,
        startBoxes,
        before: C.clone(state),
        moved: false,
        live: null
      };
      liveBoxes = cloneBoxes(L.boxes);
      canvasEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    const edgeGroup = target.closest && target.closest('.edge-group');
    if (edgeGroup && edgeGroup.dataset.edge) {
      selection = new Set();
      selectedEdge = edgeGroup.dataset.edge;
      renderAll();
      updateSelectionBar();
      return;
    }

    // empty canvas: marquee or clear
    if (!(e.shiftKey || e.metaKey || e.ctrlKey)) {
      if (selection.size || selectedEdge) {
        selection = new Set();
        selectedEdge = null;
        renderAll();
      }
    }
    drag = { mode: 'marquee', x0: world.x, y0: world.y, additive: e.shiftKey || e.metaKey || e.ctrlKey, base: new Set(selection) };
    ensureMarquee();
    canvasEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function cloneBoxes(boxes) {
    const out = {};
    for (const id in boxes) out[id] = Object.assign({}, boxes[id]);
    return out;
  }

  let marqueeEl = null;

  function ensureMarquee() {
    if (!marqueeEl) {
      marqueeEl = document.createElement('div');
      marqueeEl.className = 'marquee';
      document.body.appendChild(marqueeEl);
    }
    marqueeEl.hidden = false;
  }

  function hideMarquee() {
    if (marqueeEl) marqueeEl.hidden = true;
  }

  function positionMarquee(x0, y0, x1, y1) {
    if (!marqueeEl) return;
    const a = worldToScreen(Math.min(x0, x1), Math.min(y0, y1));
    const b = worldToScreen(Math.max(x0, x1), Math.max(y0, y1));
    marqueeEl.style.left = `${a.x}px`;
    marqueeEl.style.top = `${a.y}px`;
    marqueeEl.style.width = `${Math.max(1, b.x - a.x)}px`;
    marqueeEl.style.height = `${Math.max(1, b.y - a.y)}px`;
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (drag.mode === 'pan') {
      view.x = drag.viewX + (e.clientX - drag.startX);
      view.y = drag.viewY + (e.clientY - drag.startY);
      applyView();
      updateSelectionBar();
      return;
    }
    const world = pointerWorld(e);

    if (drag.mode === 'resize') {
      const node = getNode(drag.id);
      const b = liveBoxes[drag.id];
      if (!node || !b) return;
      const dx = world.x - drag.startX;
      const nextW = Math.max(drag.minW, snap(drag.startW + dx));
      node.w = nextW;
      b.w = nextW;
      const el = nodeEl(drag.id);
      if (el) el.style.width = `${nextW}px`;
      renderEdgesIntoLive();
      updateSelectionBar();
      return;
    }

    if (drag.mode === 'marquee') {
      drag.x1 = world.x;
      drag.y1 = world.y;
      positionMarquee(drag.x0, drag.y0, drag.x1, drag.y1);
      return;
    }

    if (drag.mode === 'frame') {
      drag.x1 = world.x;
      drag.y1 = world.y;
      positionMarquee(drag.x0, drag.y0, drag.x1, drag.y1);
      return;
    }

    if (drag.mode === 'connect') {
      const line = document.getElementById('rubber-line');
      if (!line) return;
      const geo = C.curveBetween(drag.box, { x: world.x - 1, y: world.y - 1, w: 2, h: 2 }, { curve: 0.36 });
      line.setAttribute('d', geo.d);
      return;
    }

    if (drag.mode === 'drag') {
      let dx = world.x - drag.startWorld.x;
      let dy = world.y - drag.startWorld.y;
      const primaryStart = drag.startBoxes[drag.primary];
      if (!primaryStart) return;
      if (!e.altKey) {
        dx = snap(primaryStart.x + dx) - primaryStart.x;
        dy = snap(primaryStart.y + dy) - primaryStart.y;
      }
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !drag.moved) {
        // still a click
      } else {
        drag.moved = true;
      }
      const { visual, persist } = dragTargetIds(drag.primary);
      drag.persist = persist;
      drag.live = { dx, dy, visual };
      for (const id of visual) {
        const base = drag.startBoxes[id] || (L.boxes[id] && { x: L.boxes[id].x, y: L.boxes[id].y });
        if (!base) continue;
        const nx = base.x + dx;
        const ny = base.y + dy;
        const box = liveBoxes[id];
        if (box) { box.x = nx; box.y = ny; }
        const el = nodeEl(id);
        if (el) {
          el.style.left = `${nx}px`;
          el.style.top = `${ny}px`;
          el.classList.add('dragging');
        }
      }
      for (const id of persist) {
        const node = getNode(id);
        if (!node) continue;
        const box = liveBoxes[id];
        node.x = box.x;
        node.y = box.y;
      }
      renderEdgesIntoLive();
      updateSelectionBar();
    }
  }

  function renderEdgesIntoLive() {
    drawEdges(liveBoxes || L.boxes);
  }

  function finishInteraction() {
    if (!drag) return;
    const current = drag;
    drag = null;
    if (current.mode === 'pan') {
      canvasEl.classList.remove('panning');
      return;
    }
    if (current.mode === 'marquee') {
      hideMarquee();
      const rect = {
        x: Math.min(current.x0, current.x1),
        y: Math.min(current.y0, current.y1),
        w: Math.abs(current.x1 - current.x0),
        h: Math.abs(current.y1 - current.y0)
      };
      const hits = new Set(current.additive ? current.base : []);
      if (rect.w > 4 || rect.h > 4) {
        for (const n of state.nodes) {
          if (n.kind === 'frame' || n.kind === 'column') continue;
          const b = L.boxes[n.id];
          if (!b) continue;
          const overlap = b.x < rect.x + rect.w && b.x + b.w > rect.x && b.y < rect.y + rect.h && b.y + b.h > rect.y;
          if (overlap) hits.add(n.id);
        }
      }
      selection = hits;
      selectedEdge = null;
      renderAll();
      return;
    }
    if (current.mode === 'frame') {
      hideMarquee();
      const x = snap(Math.min(current.x0, current.x1));
      const y = snap(Math.min(current.y0, current.y1));
      let w = snap(Math.abs(current.x1 - current.x0));
      let h = snap(Math.abs(current.y1 - current.y0));
      if (w < 40 || h < 40) { w = 340; h = 220; }
      const before = C.clone(state);
      const frame = { id: C.uid(state, 'frame'), kind: 'frame', title: 'New frame', x, y, w, h, members: [] };
      for (const n of state.nodes) {
        if (n.kind === 'frame' || n.kind === 'column') continue;
        const b = L.boxes[n.id];
        if (!b) continue;
        if (b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h) frame.members.push(n.id);
      }
      state.nodes.push(frame);
      selection = new Set([frame.id]);
      selectedEdge = null;
      setTool('select');
      commit(before);
      startInlineEdit(frame.id, 'title');
      return;
    }
    if (current.mode === 'connect') {
      const line = document.getElementById('rubber-line');
      if (line) line.remove();
      const dropped = document.elementFromPoint(lastPointer.x, lastPointer.y);
      const host = dropped && dropped.closest && dropped.closest('.node');
      const toId = host && host.dataset.id;
      if (toId && toId !== current.fromId) {
        const edge = {
          id: C.uid(state, 'e'),
          from: current.fromId,
          to: toId,
          kind: 'arrow',
          label: ''
        };
        state.edges.push(edge);
        commit(current.before);
        selectedEdge = edge.id;
        selection = new Set();
        setTool('select');
        renderAll();
      } else {
        setTool('select');
      }
      return;
    }
    if (current.mode === 'resize') {
      commit(current.before);
      return;
    }
    if (current.mode === 'drag') {
      if (current.moved) {
        commit(current.before);
        if (current.primary) {
          // A container's children may have moved with it; keep selection.
        }
      } else {
        liveBoxes = null;
        drag = null;
        renderCanvasOnly();
      }
    }
  }

  let lastPointer = { x: 0, y: 0 };

  function onPointerUp(e) {
    if (!drag) return;
    try { canvasEl.releasePointerCapture(e.pointerId); } catch (error) { /* already released */ }
    finishInteraction();
  }

  canvasEl.addEventListener('pointerdown', onPointerDown);
  canvasEl.addEventListener('pointermove', e => { lastPointer = { x: e.clientX, y: e.clientY }; onPointerMove(e); });
  canvasEl.addEventListener('pointerup', onPointerUp);
  canvasEl.addEventListener('pointercancel', onPointerUp);

  canvasEl.addEventListener('dblclick', e => {
    // Selecting a node re-renders the layer, so the two clicks of a
    // double-click can land on two DOM copies. Resolve the element under
    // the pointer when the event target is the shared layer.
    let target = e.target;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (under && (target === canvasEl || target === worldEl || target === nodesLayer || target === edgesEl)) {
      target = under;
    }
    const heading = target.closest && target.closest('[data-heading]');
    if (heading) { startHeadingEdit(heading); return; }
    const nodeHost = target.closest && target.closest('.node');
    if (nodeHost && nodeHost.dataset.id) {
      const n = getNode(nodeHost.dataset.id);
      const editable = target.closest('[data-edit]');
      if (n && editable && !target.closest('[data-open-inspector]')) {
        startInlineEdit(nodeHost.dataset.id, editable.dataset.edit);
        return;
      }
      if (n) {
        if (target.closest('[data-open-inspector]') || (n.kind === 'card' && target.closest('[data-card-body]'))) {
          selection = new Set([n.id]);
          selectedEdge = null;
          renderAll();
          openDrawer('inspector');
          return;
        }
        startInlineEdit(n.id, primaryEditField(n));
      }
      return;
    }
    const edgeGroup = target.closest && target.closest('.edge-group');
    if (edgeGroup && edgeGroup.dataset.edge) {
      selection = new Set();
      selectedEdge = edgeGroup.dataset.edge;
      renderAll();
      openDrawer('inspector');
      return;
    }
    if (tool === 'select' && (target === canvasEl || target === worldEl || target === nodesLayer || target === edgesEl)) {
      if (editing) return;
      createNode('note', pointerWorld(e));
    }
  });

  canvasEl.addEventListener('click', e => {
    const chipAct = e.target.closest && e.target.closest('.suggestion-chip [data-act]');
    if (chipAct) {
      handleSuggestionChip(chipAct.dataset.act, chipAct.dataset.id);
      return;
    }
    const check = e.target.closest && e.target.closest('[data-check]');
    if (check) {
      const host = check.closest('.node');
      const n = host && getNode(host.dataset.id);
      if (!n) return;
      const before = C.clone(state);
      n.check = !n.check;
      commit(before);
    }
  });

  canvasEl.addEventListener('wheel', e => {
    e.preventDefault();
    if (editing) return;
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.0022);
      setZoom(view.scale * factor, e.clientX, e.clientY);
    } else {
      view.x -= e.deltaX;
      view.y -= e.deltaY;
      applyView();
      updateSelectionBar();
    }
  }, { passive: false });

  /* ------------------------------ context menu ------------------------------ */

  function hideContextMenu() {
    contextEl.hidden = true;
    contextEl.innerHTML = '';
    ctxTarget = null;
  }

  canvasEl.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (editing) return;
    const nodeHost = e.target.closest && e.target.closest('.node');
    const edgeGroup = e.target.closest && e.target.closest('.edge-group');
    const items = [];
    if (nodeHost && nodeHost.dataset.id) {
      const n = getNode(nodeHost.dataset.id);
      if (!n) return;
      if (!selection.has(n.id)) {
        selection = new Set([n.id]);
        selectedEdge = null;
        renderAll();
      }
      ctxTarget = { type: 'node', id: n.id, world: pointerWorld(e) };
      items.push({ label: 'Ask the agent about this', act: 'ask' });
      items.push({ label: 'Open editor', act: 'edit' });
      items.push({ label: 'Edit text in place', act: 'inline' });
      if (n.kind === 'note') items.push({ label: 'Promote to card', act: 'promote' });
      items.push({ label: 'Duplicate', act: 'duplicate' });
      if ((n.kind === 'note' && n.check !== undefined) || n.kind === 'stage') items.push({ label: n.check === true || n.status === 'done' ? 'Mark not done' : 'Mark done', act: 'done' });
      if (n.kind === 'card') items.push({ label: n.stamp === 'DELIVERED' ? 'Remove delivered stamp' : 'Stamp for delivery', act: 'deliver' });
      if (n.kind === 'frame') items.push({ label: 'Ungroup', act: 'ungroup' });
      items.push({ label: n.locked ? 'Unlock' : 'Lock in place', act: 'lock' });
      items.push({ sep: true });
      items.push({ label: 'Delete', act: 'delete', danger: true });
    } else if (edgeGroup && edgeGroup.dataset.edge) {
      const edge = getEdge(edgeGroup.dataset.edge);
      if (!edge) return;
      selection = new Set();
      selectedEdge = edge.id;
      renderAll();
      ctxTarget = { type: 'edge', id: edge.id, world: pointerWorld(e) };
      items.push({ label: 'Edit label', act: 'edit' });
      items.push({ label: 'Reverse direction', act: 'reverse' });
      items.push({ sep: true });
      items.push({ label: 'Delete connection', act: 'delete', danger: true });
    } else {
      const world = pointerWorld(e);
      ctxTarget = { type: 'canvas', world };
      items.push({ label: 'Add sticky note here', act: 'add-note' });
      items.push({ label: 'Add card here', act: 'add-card' });
      items.push({ label: 'Paste here', act: 'paste', disabled: !(clipboard && clipboard.nodes.length) });
      items.push({ sep: true });
      items.push({ label: 'Select all', act: 'select-all' });
      items.push({ label: 'Fit board to screen', act: 'fit' });
    }
    contextEl.innerHTML = items.map(it => it.sep
      ? '<span class="menu-sep"></span>'
      : `<button type="button" role="menuitem" data-ctx="${it.act}" class="${it.danger ? 'danger' : ''}"${it.disabled ? ' disabled' : ''}>${esc(it.label)}</button>`).join('');
    contextEl.hidden = false;
    const rect = contextEl.getBoundingClientRect();
    contextEl.style.left = `${Math.min(e.clientX, innerWidth - rect.width - 10)}px`;
    contextEl.style.top = `${Math.min(e.clientY, innerHeight - rect.height - 10)}px`;
  });

  contextEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-ctx]');
    if (!btn || !ctxTarget) return;
    const act = btn.dataset.ctx;
    const t = ctxTarget;
    hideContextMenu();
    if (t.type === 'node') {
      const n = getNode(t.id);
      if (!n) return;
      if (act === 'ask') { askAbout(); return; }
      if (act === 'edit') { openDrawer('inspector'); return; }
      if (act === 'inline') { startInlineEdit(n.id, primaryEditField(n)); return; }
      if (act === 'promote') { promoteSelection(); return; }
      if (act === 'duplicate') { duplicateSelection(); return; }
      if (act === 'done') {
        const before = C.clone(state);
        if (n.kind === 'stage') n.status = n.status === 'done' ? 'todo' : 'done';
        else n.check = !n.check;
        commit(before);
        return;
      }
      if (act === 'deliver') {
        const before = C.clone(state);
        if (n.stamp === 'DELIVERED') delete n.stamp;
        else n.stamp = 'DELIVERED';
        commit(before);
        return;
      }
      if (act === 'ungroup') { ungroupSelection(); return; }
      if (act === 'lock') { toggleLock(); return; }
      if (act === 'delete') { deleteSelection(); return; }
      return;
    }
    if (t.type === 'edge') {
      const edge = getEdge(t.id);
      if (!edge) return;
      if (act === 'edit') { openDrawer('inspector'); return; }
      if (act === 'reverse') {
        const before = C.clone(state);
        const from = edge.from;
        edge.from = edge.to;
        edge.to = from;
        commit(before);
        return;
      }
      if (act === 'delete') { deleteSelection(); return; }
      return;
    }
    if (t.type === 'canvas') {
      if (act === 'add-note') { createNode('note', t.world); return; }
      if (act === 'add-card') { createNode('card', t.world); return; }
      if (act === 'paste') { pasteClipboard(t.world); return; }
      if (act === 'select-all') { selectAll(); return; }
      if (act === 'fit') { fit(); return; }
    }
  });

  function selectAll() {
    selection = new Set(state.nodes.filter(n => n.kind !== 'frame' && n.kind !== 'column').map(n => n.id));
    selectedEdge = null;
    renderAll();
  }

  /* ------------------------------ tool rail ------------------------------ */

  for (const btn of document.querySelectorAll('.tool')) {
    btn.addEventListener('click', () => {
      setTool(btn.dataset.tool);
      if (btn.dataset.tool !== 'hand') canvasEl.focus({ preventScroll: true });
    });
  }

  /* ------------------------------ selection bar ------------------------------ */

  selBar.addEventListener('click', e => {
    const btn = e.target.closest('[data-sel]');
    if (!btn) return;
    const act = btn.dataset.sel;
    if (act === 'ask') askAbout();
    else if (act === 'edit') editSelected();
    else if (act === 'group') groupSelection();
    else if (act === 'done') toggleDone();
    else if (act === 'lock') toggleLock();
    else if (act === 'duplicate') duplicateSelection();
    else if (act === 'delete') deleteSelection();
  });

  /* ------------------------------ top bar ------------------------------ */

  titleInput.addEventListener('focus', () => { titleSnap = C.clone(state); });
  titleInput.addEventListener('input', () => {
    state.title = titleInput.value;
    titleInput.style.width = `${clamp(state.title.length * 8 + 30, 90, 400)}px`;
    const heading = nodesLayer.querySelector('[data-heading]');
    if (heading && !editing) heading.textContent = state.title;
    scheduleSave();
  });
  titleInput.addEventListener('blur', () => {
    if (!titleSnap) return;
    if (!state.title.trim()) {
      state.title = 'Untitled board';
      titleInput.value = state.title;
    }
    const snapShot = titleSnap;
    titleSnap = null;
    if (JSON.stringify(snapShot) !== JSON.stringify(state)) {
      pushHistory(snapShot);
      scheduleSave();
      renderAll();
    } else {
      const diff = C.diffState(sourceBoard, state);
      if (!diff.title) state.title = sourceBoard.title;
      setSaveState();
    }
  });
  titleInput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
    if (e.key === 'Escape') {
      if (titleSnap) state.title = titleSnap.title;
      titleInput.value = state.title;
      titleInput.blur();
    }
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  groupBtn.addEventListener('click', () => {
    if (selection.size >= 2) groupSelection();
    else {
      const notes = state.nodes.filter(n => n.kind === 'note');
      if (notes.length) {
        toast('Select two or more items first, then Group (⌘G).');
        selection = new Set(notes.slice(0, Math.min(3, notes.length)).map(n => n.id));
        renderAll();
      } else {
        toast('Add a few notes first, then group them.');
      }
    }
  });
  briefBtn.addEventListener('click', () => openDrawer(drawerMode === 'brief' ? null : 'brief'));
  suggestBtn.addEventListener('click', () => openDrawer(drawerMode === 'suggestions' ? null : 'suggestions'));
  handbackBtn.addEventListener('click', openHandbackPanel);
  historyBtn.addEventListener('click', openHistoryPanel);
  diffBtn.addEventListener('click', toggleSourceDiff);
  walkthroughBtn.addEventListener('click', toggleWalkthrough);
  diffBarClose.addEventListener('click', closeDiffOverlay);
  walkthroughPrev.addEventListener('click', () => stepWalkthrough(-1));
  walkthroughNext.addEventListener('click', () => stepWalkthrough(1));
  walkthroughClose.addEventListener('click', exitWalkthrough);
  themeBtn.addEventListener('click', toggleTheme);
  helpBtn.addEventListener('click', () => toggleModal(true));
  drawerBody.classList.add('drawer-body');

  /* ------------------------------ menu/modal/theme ------------------------------ */

  function hideMenu() { menuEl.hidden = true; }
  menuBtn.addEventListener('click', e => {
    e.stopPropagation();
    const willShow = menuEl.hidden;
    menuEl.hidden = !willShow;
    menuBtn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
  });
  menuEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    hideMenu();
    if (act === 'theme') toggleTheme();
    else if (act === 'history') openHistoryPanel();
    else if (act === 'diff') toggleSourceDiff();
    else if (act === 'walkthrough') toggleWalkthrough();
    else if (act === 'shortcuts') toggleModal(true);
    else if (act === 'export') {
      download(`${state.id}.board.json`, JSON.stringify(C.clone(state), null, 2) + '\n');
      toast(`${state.id}.board.json downloaded.`);
    } else if (act === 'reset') {
      if (editing) finishInlineEdit();
      try { localStorage.removeItem(STORE_KEY); } catch (error) { /* ignore */ }
      state = C.clone(sourceBoard);
      history = [C.clone(state)];
      future = [];
      selection = new Set();
      selectedEdge = null;
      pendingAbout = [];
      lastExportHash = null;
      closeDrawer();
      fit();
      renderAll();
      toast('Reset to the agent\'s version.');
    }
  });

  function modalOpen() { return !modalEl.hidden; }

  function shortcutsHTML() {
    const rows = list => list.map(([keys, text]) =>
      `<div class="key-row"><span>${esc(text)}</span><span>${keys.map(k => `<kbd>${esc(k)}</kbd>`).join(' ')}</span></div>`).join('');
    return `
      <section><h3>Canvas</h3><dl>
        ${rows([
          [['Space', 'drag'], 'Pan the board'],
          [['H'], 'Pan tool'],
          [['⌘', 'scroll'], 'Zoom at the pointer'],
          [['+', '−'], 'Zoom in and out'],
          [['0'], 'Zoom to 100%'],
          [['1'], 'Fit the whole board'],
          [['⇧', '2'], 'Zoom to selection'],
          [['W'], 'Walkthrough the board'],
          [['←', '→'], 'Step through the walkthrough']
        ])}
      </dl></section>
      <section><h3>Tools</h3><dl>
        ${rows([
          [['V'], 'Select and move'],
          [['N'], 'Sticky note'],
          [['C'], 'Card'],
          [['T'], 'Text'],
          [['S'], 'Route stage'],
          [['A'], 'Connect two items'],
          [['F'], 'Frame (drag a box)'],
          [['Esc'], 'Back to select']
        ])}
      </dl></section>
      <section><h3>Selection</h3><dl>
        ${rows([
          [['Drag'], 'Move the selection'],
          [['⇧', 'click'], 'Add or remove from selection'],
          [['⇧', 'drag'], 'Marquee select'],
          [['Enter'], 'Open the editor panel'],
          [['Double-click'], 'Edit text in place'],
          [['X'], 'Toggle done'],
          [['L'], 'Lock or unlock the selection'],
          [['⌘', 'D'], 'Duplicate'],
          [['⌘', 'C'], 'Copy'],
          [['⌘', 'V'], 'Paste'],
          [['⌘', 'G'], 'Group into a frame'],
          [['⇧', '⌘', 'G'], 'Ungroup a frame'],
          [['Arrows'], 'Nudge (Shift for 10px)'],
          [['Delete'], 'Delete selection'],
          [['⌘', 'Z'], 'Undo'],
          [['⇧', '⌘', 'Z'], 'Redo']
        ])}
      </dl></section>
      <section><h3>Board and agent</h3><dl>
        ${rows([
          [['⌘', '↵'], 'Open the hand back panel'],
          [['/'], 'Ask the agent about the selection'],
          [['⌘', 'K'], 'Focus the message box'],
          [['P'], 'Open suggestions'],
          [['⇧', 'H'], 'Version history'],
          [['⇧', 'D'], 'Light and dark theme'],
          [['?'], 'This sheet']
        ])}
      </dl></section>`;
  }

  function toggleModal(show) {
    if (show) {
      modalBody.innerHTML = shortcutsHTML();
      modalEl.hidden = false;
    } else {
      modalEl.hidden = true;
    }
  }
  modalClose.addEventListener('click', () => toggleModal(false));
  modalEl.addEventListener('click', e => { if (e.target === modalEl) toggleModal(false); });

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (error) { /* ignore */ }
  }

  /* ------------------------------ keyboard ------------------------------ */

  function isTyping(target) {
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return !!(target.closest && target.closest('[contenteditable="true"]'));
  }

  window.addEventListener('keydown', e => {
    if (isTyping(e.target)) return;
    if (editing) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;

    if (key === 'Escape') {
      if (modalOpen()) { toggleModal(false); e.preventDefault(); return; }
      if (!contextEl.hidden) { hideContextMenu(); e.preventDefault(); return; }
      if (!menuEl.hidden) { hideMenu(); e.preventDefault(); return; }
      if (drag) return;
      if (walkthroughIndex >= 0) { exitWalkthrough(); e.preventDefault(); return; }
      if (tool !== 'select') { setTool('select'); e.preventDefault(); return; }
      if (drawerMode) { closeDrawer(); e.preventDefault(); return; }
      clearSelection();
      return;
    }

    if (key === ' ' && !mod) {
      if (!spaceDown) {
        spaceDown = true;
        canvasEl.classList.add('panning');
      }
      e.preventDefault();
      return;
    }

    if (mod && key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && key === 'Enter') { e.preventDefault(); openHandbackPanel(); return; }
    if (mod && key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); return; }
    if (mod && key.toLowerCase() === 'c') { if (selection.size) { e.preventDefault(); copySelection(); } return; }
    if (mod && key.toLowerCase() === 'v') { if (clipboard) { e.preventDefault(); pasteClipboard(null); } return; }
    if (mod && key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); return; }
    if (mod && key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) ungroupSelection(); else groupSelection(); return; }
    if (mod && key.toLowerCase() === 'k') { e.preventDefault(); composerInput.focus(); return; }
    if (mod && key === '/') { e.preventDefault(); askAbout(); return; }

    if (mod) return;

    if (key === '?') { toggleModal(true); return; }
    if (key === '/') { askAbout(); e.preventDefault(); return; }
    if (key === '=' || key === '+') { setZoom(view.scale * 1.18); return; }
    if (key === '-' || key === '_') { setZoom(view.scale / 1.18); return; }
    if (key === '0') { setZoom(1); return; }
    if (key === '1') { fit(); return; }
    if (key === '2' && e.shiftKey) { zoomToSelection(); return; }
    if (e.shiftKey && key.toLowerCase() === 'd') { toggleTheme(); return; }

    const k = key.toLowerCase();
    if (e.shiftKey && k === 'h') { e.preventDefault(); openHistoryPanel(); return; }
    if (!e.shiftKey && k === 'w') { toggleWalkthrough(); return; }
    if (k === 'v') { setTool('select'); return; }
    if (k === 'h') { setTool('hand'); return; }
    if (k === 'n') { setTool('note'); return; }
    if (k === 'c') { setTool('card'); return; }
    if (k === 't') { setTool('text'); return; }
    if (k === 's') { setTool(state.shape === 'route' ? 'stage' : 'select'); if (state.shape !== 'route') toast('Stages live on route boards. Use F to frame instead.'); return; }
    if (k === 'a') { setTool('connect'); return; }
    if (k === 'f') { setTool('frame'); return; }
    if (k === 'x') { toggleDone(); return; }
    if (k === 'l') { toggleLock(); return; }
    if (k === 'p') { openDrawer(drawerMode === 'suggestions' ? null : 'suggestions'); return; }

    if (key === 'Enter') {
      if (selection.size === 1 || selectedEdge) { e.preventDefault(); editSelected(); }
      return;
    }
    if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (key.startsWith('Arrow')) {
      if (walkthroughIndex >= 0 && (key === 'ArrowRight' || key === 'ArrowLeft')) {
        e.preventDefault();
        stepWalkthrough(key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (!selection.size) return;
      e.preventDefault();
      const step = e.shiftKey ? 8 : 1;
      if (key === 'ArrowLeft') nudge(-step, 0);
      if (key === 'ArrowRight') nudge(step, 0);
      if (key === 'ArrowUp') nudge(0, -step);
      if (key === 'ArrowDown') nudge(0, step);
    }
  });

  window.addEventListener('keyup', e => {
    if (e.key === ' ') {
      spaceDown = false;
      if (!drag || drag.mode !== 'pan') canvasEl.classList.remove('panning');
    }
  });

  window.addEventListener('blur', () => {
    spaceDown = false;
    canvasEl.classList.remove('panning');
  });

  /* ------------------------------ zoom controls ------------------------------ */

  $('zoom-in').addEventListener('click', () => setZoom(view.scale * 1.2));
  $('zoom-out').addEventListener('click', () => setZoom(view.scale / 1.2));
  $('zoom-pct').addEventListener('click', () => setZoom(1));
  $('fit-btn').addEventListener('click', fit);

  /* ------------------------------ global clicks ------------------------------ */

  document.addEventListener('pointerdown', e => {
    if (!menuEl.hidden && !e.target.closest('#menu') && !e.target.closest('#menu-btn')) hideMenu();
    if (!contextEl.hidden && !e.target.closest('#context')) hideContextMenu();
  }, true);

  window.addEventListener('resize', () => {
    applyView();
    updateSelectionBar();
  });

  /* ------------------------------ init ------------------------------ */

  try {
    const storedTheme = localStorage.getItem(THEME_KEY);
    if (storedTheme === 'dark' || storedTheme === 'light') {
      document.documentElement.dataset.theme = storedTheme;
    } else if (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) {
      document.documentElement.dataset.theme = 'dark';
    } else {
      document.documentElement.dataset.theme = 'light';
    }
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }

  if (pendingAgentBaseline && !hadLocalState) {
    diffOverlay = { before: pendingAgentBaseline, label: 'Agent edit since your last handback' };
  }
  pendingAgentBaseline = null;
  autoGrowComposer();
  renderAll();
  fit();
  setTool('select');
})();
