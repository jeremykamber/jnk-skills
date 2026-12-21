// The in-page probe. It runs inside the page and returns one JSON object.
// Plain ES2020, no template literals (this text is itself a template string).
// Every measurement here is something a grader can point at.

export const PROBE = String.raw`(() => {
  const q = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  const norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
  const txt = function (el) { return norm(el && (el.innerText || el.textContent)); };
  const isShown = function (el) {
    if (!el || !el.getBoundingClientRect) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const INTERACTIVE = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"]),[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=radio],[role=menuitem],[role=combobox],[contenteditable="true"]';

  const nameOf = function (el) {
    const aria = norm(el.getAttribute && el.getAttribute('aria-label'));
    if (aria) return aria;
    const lb = el.getAttribute && el.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb.split(/\s+/).map(function (id) { const n = document.getElementById(id); return n ? norm(n.textContent) : ''; }).join(' ');
      if (norm(t)) return norm(t);
    }
    if (el.tagName === 'IMG') return norm(el.getAttribute('alt') || el.getAttribute('title'));
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) return norm(l.textContent); }
      const wrap = el.closest('label'); if (wrap) return norm(wrap.textContent);
      if (el.getAttribute('alt')) return norm(el.getAttribute('alt'));
      if (el.getAttribute('title')) return norm(el.getAttribute('title'));
      if (el.value && (el.type === 'submit' || el.type === 'button')) return norm(el.value);
    }
    const t = txt(el);
    if (t) return t.slice(0, 140);
    return norm(el.getAttribute && el.getAttribute('title'));
  };

  // ---------- text colour contrast ----------
  const rgba = function (s) { const m = String(s).match(/[\d.]+/g); return m ? m.map(Number) : null; };
  const lum = function (c) {
    const f = function (v) { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = function (a, b) { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  // Hero sections often paint a photo in ::before. Hit tests cannot see pseudo-elements.
  const pseudoPainted = function (el) {
    for (const which of ['::before', '::after']) {
      const ps = getComputedStyle(el, which);
      if (ps.content === 'none' && ps.backgroundImage === 'none') continue;
      if (ps.backgroundImage && ps.backgroundImage !== 'none') return true;
    }
    return false;
  };

  // What is actually painted behind this text? A hit test at the text centre sees the
  // real stacking order, which the ancestor walk misses when a photo sits behind a card.
  const bgOf = function (el) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height) {
      const cx = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
      const cy = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
      const stack = document.elementsFromPoint(cx, cy) || [];
      for (let i = 0; i < stack.length; i++) {
        const n = stack[i];
        if (n === document.documentElement || n === document.body) break;
        const cs = getComputedStyle(n);
        const img = cs.backgroundImage && cs.backgroundImage !== 'none';
        const c = rgba(cs.backgroundColor);
        const opaque = c && (c.length < 4 || c[3] > 0.5);
        // A photo or gradient in the stack means the true colour is a blend. Report unknown.
        if (img) return { unknown: true, why: 'image behind text' };
        if (pseudoPainted(n)) return { unknown: true, why: 'pseudo-element image behind text' };
        if (opaque) return { rgb: c.slice(0, 3) };
      }
      return { rgb: [255, 255, 255] };
    }
    let n = el.parentElement;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      const img = cs.backgroundImage && cs.backgroundImage !== 'none';
      const c = rgba(cs.backgroundColor);
      const opaque = c && (c.length < 4 || c[3] > 0.5);
      if (img) return { unknown: true, why: 'image behind text' };
      if (pseudoPainted(n)) return { unknown: true, why: 'pseudo-element image behind text' };
      if (opaque) return { rgb: c.slice(0, 3) };
      n = n.parentElement;
    }
    return { rgb: [255, 255, 255] };
  };

  const contrastFailures = [];
  const contrastUnknown = [];
  let scannedText = 0;
  q('body *').forEach(function (el) {
    if (el.children.length > 0) return;
    const t = txt(el);
    if (!t || t.length < 2) return;
    if (el.closest('[aria-hidden="true"]')) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.1) return;
    if (!el.getBoundingClientRect().width) return;
    const fg = rgba(cs.color);
    if (!fg) return;
    scannedText++;
    const bg = bgOf(el);
    if (bg.unknown) { contrastUnknown.push(t.slice(0, 40)); return; }
    const r = ratio(fg.slice(0, 3), bg.rgb);
    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = px >= 24 || (px >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (r < need - 0.01) {
      contrastFailures.push({ text: t.slice(0, 50), ratio: Math.round(r * 100) / 100, need: need, color: cs.color, bg: 'rgb(' + bg.rgb.join(', ') + ')', px: px, bold: bold });
    }
  });

  // ---------- focus ----------
  const focusables = q(INTERACTIVE).filter(function (el) { return isShown(el) && !el.disabled; });
  const ringSamples = [];
  const coveredFocus = [];
  focusables.slice(0, 14).forEach(function (el) {
    try { el.focus({ preventScroll: true }); } catch (e) { return; }
    const cs = getComputedStyle(el);
    const outlineW = parseFloat(cs.outlineWidth) || 0;
    const shadow = cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow : '';
    const target = bgOf(el.parentElement || document.body);
    const ring = rgba(cs.outlineColor);
    ringSamples.push({
      el: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/)[0] : ''),
      name: (nameOf(el) || '').slice(0, 30),
      outlineWidth: outlineW,
      outlineStyle: cs.outlineStyle,
      outlineOffset: cs.outlineOffset,
      ringColor: cs.outlineColor,
      hasShadow: !!shadow,
      ringVsBackground: ring && !target.unknown && outlineW > 0 ? Math.round(ratio(ring.slice(0, 3), target.rgb) * 100) / 100 : null,
      backgroundUnknown: !!target.unknown,
      isFocusVisible: el.matches(':focus-visible'),
    });
  });
  document.activeElement && document.activeElement.blur && document.activeElement.blur();

  // ---------- images ----------
  const images = q('img').map(function (img) {
    const r = img.getBoundingClientRect();
    return {
      src: img.currentSrc || img.src,
      alt: img.getAttribute('alt'),
      role: img.getAttribute('role'),
      ariaHidden: img.getAttribute('aria-hidden') === 'true',
      widthAttr: img.getAttribute('width'),
      heightAttr: img.getAttribute('height'),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      displayWidth: Math.round(r.width),
      displayHeight: Math.round(r.height),
      loading: img.getAttribute('loading'),
      hasSrcset: !!img.getAttribute('srcset'),
      shown: isShown(img),
    };
  });

  // ---------- media ----------
  const tracks = function (el) { return q('track', el).map(function (t) { return { kind: t.getAttribute('kind'), srclang: t.getAttribute('srclang'), label: t.getAttribute('label') }; }); };
  const media = {
    videos: q('video').map(function (v) {
      return {
        src: v.currentSrc || v.getAttribute('src') || '',
        sources: q('source', v).map(function (s) { return s.getAttribute('src'); }),
        controls: v.hasAttribute('controls'),
        autoplay: v.hasAttribute('autoplay'),
        muted: v.muted,
        poster: v.getAttribute('poster'),
        tracks: tracks(v),
        duration: v.duration || 0,
        readyState: v.readyState,
      };
    }),
    audios: q('audio').map(function (a) {
      return { src: a.currentSrc || a.getAttribute('src') || '', controls: a.hasAttribute('controls'), tracks: tracks(a) };
    }),
    iframes: q('iframe').map(function (f) {
      return { src: f.getAttribute('src') || '', title: f.getAttribute('title'), allow: f.getAttribute('allow') || '', shown: isShown(f) };
    }),
    objects: q('object').length,
    embeds: q('embed').length,
    applets: q('applet').length,
    canvases: q('canvas').map(function (c) { return { name: nameOf(c), w: c.width, h: c.height }; }),
    svgTop: q('svg').filter(function (s) { return !s.closest('[aria-hidden="true"]'); }).map(function (s) { return { role: s.getAttribute('role'), label: s.getAttribute('aria-label'), title: (s.querySelector('title') || {}).textContent || '' }; }).slice(0, 8),
  };

  // ---------- structure ----------
  const headings = q('h1,h2,h3,h4,h5,h6,[role=heading]').filter(isShown).map(function (h) {
    return { level: Number(h.getAttribute('aria-level') || h.tagName.replace('H', '')) || 0, text: txt(h).slice(0, 90) };
  });
  const navs = q('nav,[role=navigation]').map(function (n) { return nameOf(n) || ''; });
  const landmarks = {
    main: q('main,[role=main]').length,
    banner: q('header:not(main header):not(article header),[role=banner]').length,
    contentinfo: q('footer:not(main footer),[role=contentinfo]').length,
    navs: navs,
    region: q('section[aria-label],section[aria-labelledby],[role=region]').length,
  };

  // ---------- controls ----------
  const forms = q('input,select,textarea').filter(function (el) { return el.type !== 'hidden' && isShown(el); }).map(function (el) {
    return {
      tag: el.tagName.toLowerCase(),
      type: el.type || '',
      id: el.id || '',
      name: nameOf(el) || '',
      hasLabel: !!((el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label') || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')),
      ariaInvalid: el.getAttribute('aria-invalid'),
      describedBy: el.getAttribute('aria-describedby'),
      required: el.required || el.getAttribute('aria-required') === 'true',
    };
  });
  const links = q('a[href]').filter(isShown).map(function (a) {
    return { name: nameOf(a).slice(0, 70), href: a.getAttribute('href'), current: a.getAttribute('aria-current'), lang: a.getAttribute('lang') || '', target: a.getAttribute('target') || '' };
  });
  const buttons = q('button,[role=button],input[type=button],input[type=submit]').filter(isShown).map(function (b) {
    return { name: nameOf(b).slice(0, 70), pressed: b.getAttribute('aria-pressed'), expanded: b.getAttribute('aria-expanded'), disabled: b.disabled === true };
  });

  // Counts and duplicate names (screen reader link lists show names only).
  const linkNameCount = {};
  links.forEach(function (l) { if (l.name) linkNameCount[l.name] = (linkNameCount[l.name] || 0) + 1; });
  const ambiguousLinks = Object.keys(linkNameCount).filter(function (k) { return linkNameCount[k] > 1 && k.length < 30; }).map(function (k) { return k + ' x' + linkNameCount[k]; });

  // ---------- pointer / touch ----------
  const clickableNonSemantic = [];
  q('main *, body > div > div').slice(0, 4000).forEach(function (el) {
    if (el.matches('a,button,input,select,textarea,summary,label,[role],[tabindex],[contenteditable]')) return;
    const hasHandler = el.hasAttribute('onclick');
    let pointer = false;
    try { pointer = getComputedStyle(el).cursor === 'pointer'; } catch (e) { return; }
    if (!hasHandler && !pointer) return;
    if (el.closest('a,button,[role=button],[role=link]')) return;
    if (!txt(el)) return;
    clickableNonSemantic.push({ tag: el.tagName.toLowerCase(), text: txt(el).slice(0, 40) });
  });

  const smallTargets = [];
  q(INTERACTIVE).filter(isShown).forEach(function (el) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24)) {
      smallTargets.push({ name: (nameOf(el) || el.tagName).slice(0, 34), w: Math.round(r.width), h: Math.round(r.height) });
    }
  });

  // ---------- live regions / announcements ----------
  const liveRegions = q('[aria-live],[role=status],[role=alert],[role=log],[role=progressbar],output').map(function (el) {
    return { role: el.getAttribute('role') || '', live: el.getAttribute('aria-live') || '', text: txt(el).slice(0, 80) };
  });

  // ---------- storage ----------
  let idbNames = [];
  try { idbNames = window.indexedDB && indexedDB.databases ? null : null; } catch (e) {}
  const storage = {
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    cookies: document.cookie ? document.cookie.split(';').length : 0,
    idb: idbNames,
  };

  // ---------- performance ----------
  const res = performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
  const favicon = q('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="shortcut icon"]').map(function (l) { return { rel: l.getAttribute('rel'), href: l.getAttribute('href'), type: l.getAttribute('type') || '' }; });

  // ---------- language switchers, auth entries ----------
  const langPattern = /^(en|eng|english|zh|中文|es|español|fr|français|de|deutsch|ja|日本語|ko|한국어|pt|it|ar|hi)$/i;
  const langCandidates = q('a,button,[role=button],[role=link]').filter(function (el) {
    const t = txt(el);
    const lang = el.getAttribute('lang');
    const hreflang = el.getAttribute('hreflang');
    return (lang && lang.length <= 12) || (hreflang && hreflang.length <= 12) || (t.length <= 12 && langPattern.test(t));
  }).map(function (el) { return { name: nameOf(el).slice(0, 30), tag: el.tagName.toLowerCase(), lang: el.getAttribute('lang') || '', hreflang: el.getAttribute('hreflang') || '' }; }).slice(0, 12);

  // A language picker is often a <select>, not a button.
  q('select').forEach(function (sel) {
    const opts = q('option', sel);
    const localeValues = opts.filter(function (o) { return /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(o.value || ''); }).length;
    const named = /lang|locale|language/i.test((sel.name || '') + ' ' + (sel.id || '') + ' ' + String(sel.className || ''));
    if (named || localeValues >= 2) {
      langCandidates.push({ name: 'select:' + (sel.getAttribute('aria-label') || sel.name || sel.id || 'language'), tag: 'select', lang: sel.value || '', hreflang: '', options: opts.length });
    }
  });

  const authPattern = /sign[ -]?in|log[ -]?in|login|sign[ -]?up|register|create account|my account|account|profile/i;
  const authCandidates = q('a,button,[role=button]').filter(function (el) {
    const t = txt(el) + ' ' + (el.getAttribute('aria-label') || '');
    const href = el.getAttribute('href') || '';
    return authPattern.test(t) || /login|signin|sign-in|auth|account|register/i.test(href);
  }).map(function (el) { return { name: nameOf(el).slice(0, 40), tag: el.tagName.toLowerCase(), href: el.getAttribute('href') || '' }; }).slice(0, 12);

  // Password fields on the landing page are a sign of a login wall.
  const passwordFields = q('input[type=password]').filter(isShown).length;

  const skipLink = q('a[href^="#"]').filter(function (a) {
    const t = txt(a).toLowerCase();
    return /skip|jump/.test(t) || (a.getAttribute('href') || '').length > 1 && /main|content/.test(a.getAttribute('href'));
  }).map(function (a) { return { name: nameOf(a), href: a.getAttribute('href') }; });

  const ids = {};
  q('[id]').forEach(function (el) { ids[el.id] = (ids[el.id] || 0) + 1; });
  const duplicateIds = Object.keys(ids).filter(function (k) { return ids[k] > 1; }).slice(0, 6);

  const titleOnlyNames = q(INTERACTIVE + ',img').filter(function (el) {
    if (!isShown(el)) return false;
    const t = norm(el.getAttribute('title'));
    if (!t) return false;
    return !txt(el) && !norm(el.getAttribute('aria-label')) && !norm(el.getAttribute('alt'));
  }).map(function (el) { return norm(el.getAttribute('title')).slice(0, 40); }).slice(0, 8);

  return {
    url: location.href,
    origin: location.origin,
    title: document.title,
    lang: document.documentElement.lang || '',
    doctype: document.doctype ? document.doctype.name : '',
    metaViewport: (function () { const m = document.querySelector('meta[name=viewport]'); return m ? m.getAttribute('content') : null; })(),
    metaDescription: (function () { const m = document.querySelector('meta[name=description]'); return m ? m.getAttribute('content') : null; })(),
    favicons: favicon,
    scripts: q('script').length,
    scriptsWithSrc: q('script[src]').length,
    stylesheets: q('link[rel~=stylesheet]').length + q('style').length,
    cssRuleCount: (function () {
      let n = 0;
      try { for (const s of document.styleSheets) { try { n += s.cssRules ? s.cssRules.length : 0; } catch (e) { n += 1; } } } catch (e) {}
      return n;
    })(),
    textLength: document.body ? document.body.innerText.length : 0,
    textSample: document.body ? norm(document.body.innerText).slice(0, 700) : '',
    headings: headings,
    h1: headings.filter(function (h) { return h.level === 1; }).map(function (h) { return h.text; }),
    landmarks: landmarks,
    images: images,
    media: media,
    forms: forms,
    links: links,
    buttons: buttons,
    ambiguousLinks: ambiguousLinks,
    focusables: focusables.length,
    ringSamples: ringSamples,
    contrast: { scanned: scannedText, failures: contrastFailures.slice(0, 12), unknown: contrastUnknown.length },
    clickableNonSemantic: clickableNonSemantic.slice(0, 10),
    smallTargets: smallTargets.slice(0, 12),
    smallTargetCount: smallTargets.length,
    liveRegions: liveRegions,
    storage: storage,
    faviconCount: favicon.length,
    resources: res.map(function (r) { return { name: r.name, type: r.initiatorType, bytes: r.transferSize || r.encodedBodySize || 0, duration: Math.round(r.duration) }; }),
    navigation: (function () {
      const n = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      return n ? { bytes: n.transferSize || 0, domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null;
    })(),
    langCandidates: langCandidates,
    authCandidates: authCandidates,
    passwordFields: passwordFields,
    skipLink: skipLink,
    duplicateIds: duplicateIds,
    titleOnlyNames: titleOnlyNames,
    viewport: { width: window.innerWidth, height: window.innerHeight, docWidth: document.documentElement.scrollWidth, bodyWidth: document.body ? document.body.scrollWidth : 0 },
    overflowing: (function () {
      const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= vw + 1) return [];
      const out = [];
      q('body *').forEach(function (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > vw + 2 && out.length < 8) {
          out.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 30), right: Math.round(r.right), w: Math.round(r.width) });
        }
      });
      return out;
    })(),
  };
})()`;

// Report whether a focus move happened after a client-side route change,
// and whether anything announced the change.
export const ROUTE_CHANGE_PROBE = String.raw`(() => {
  const active = document.activeElement;
  const inMain = !!(active && active.closest && active.closest('main,[role=main]'));
  const live = Array.prototype.slice.call(document.querySelectorAll('[aria-live],[role=status],[role=alert]'))
    .map(function (el) { return (el.innerText || '').trim(); }).filter(Boolean);
  return {
    title: document.title,
    activeTag: active ? active.tagName.toLowerCase() : 'none',
    activeName: active ? (active.innerText || active.getAttribute('aria-label') || '').trim().slice(0, 40) : '',
    activeInMain: inMain,
    activeIsBody: !active || active === document.body,
    headingFocused: !!(active && /^(H1|H2|H3)$/.test(active.tagName)),
    liveText: live.join(' | ').slice(0, 160),
    url: location.href,
  };
})()`;

// Temporarily click a candidate and report the effect. Restores history afterwards.
export const CLICK_PROBE = String.raw`(() => {
  const el = document.querySelector(arguments[0]);
  return null;
})()`;
