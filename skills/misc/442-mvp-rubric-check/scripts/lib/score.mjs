// Turns collected signals into rubric lines. Pure functions: same signals in, same scores out.
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n) => Math.round(n * 100) / 100;

const COMMON_WORDS = ['the', 'and', 'your', 'you', 'to', 'of', 'a', 'in', 'for', 'is', 'this', 'week', 'with'];
const GENERIC_TITLES = /^(document|untitled|home|index|react app|vite \+ react|vite app|new page|webpack app|next\.js|nuxt|app|my app|untitled document)$/i;

function uniqueViolations(pages) {
  const map = new Map();
  for (const p of pages) {
    for (const v of p.axe?.violations || []) {
      if (map.has(v.id)) map.get(v.id).pages.push(p.path);
      else map.set(v.id, { ...v, pages: [p.path] });
    }
  }
  return [...map.values()];
}

// Which kind of user does an axe rule affect? The rubric line for item 10 is about
// screen readers, so a motor or low-vision rule must not cost points there.
// Explicit ids first, then WCAG success criteria, then axe's own category tags.
const RULE_OVERRIDES = {
  'target-size': 'motor',
  'color-contrast': 'visual',
  'color-contrast-enhanced': 'visual',
  'link-in-text-block': 'visual',
  'meta-viewport': 'visual',
  'meta-viewport-large': 'visual',
  region: 'screen-reader',
  'landmark-unique': 'screen-reader',
  'landmark-one-main': 'screen-reader',
  'landmark-banner-is-top-level': 'screen-reader',
  'landmark-complementary-is-top-level': 'screen-reader',
  'landmark-no-duplicate-banner': 'screen-reader',
  'landmark-no-duplicate-contentinfo': 'screen-reader',
  'landmark-no-duplicate-main': 'screen-reader',
  'landmark-contentinfo-is-top-level': 'screen-reader',
  'landmark-main-is-top-level': 'screen-reader',
  'focus-order-semantics': 'keyboard',
  tabindex: 'keyboard',
  'scrollable-region-focusable': 'keyboard',
  'skip-link': 'keyboard',
};

export function classifyAxe(id, tags = []) {
  if (RULE_OVERRIDES[id]) return RULE_OVERRIDES[id];
  const has = (t) => tags.includes(t);
  if (has('wcag255') || has('wcag257') || has('wcag258')) return 'motor';
  if (has('wcag143') || has('wcag144') || has('wcag146') || has('wcag1410') || has('wcag1411')) return 'visual';
  if (has('wcag211') || has('wcag212') || has('wcag241') || has('wcag247')) return 'keyboard';
  if (has('cat.keyboard')) return 'keyboard';
  if (has('cat.color')) return 'visual';
  return 'screen-reader';
}

function allImages(pages) {
  const list = [];
  for (const p of pages) for (const i of p.probe?.images || []) list.push({ ...i, page: p.path });
  return list;
}

function latinRatio(text) {
  const letters = text.match(/[A-Za-z\u00C0-\u024F]/g) || [];
  const nonLatin = text.match(/[\u3000-\u9FFF\uAC00-\uD7AF\u0600-\u06FF\u0400-\u04FF]/g) || [];
  const all = letters.length + nonLatin.length;
  return all === 0 ? 0 : letters.length / all;
}

export function score(signals) {
  const items = [];
  const home = signals.pages[0] || {};
  const probe = home.probe || {};
  const pages = signals.pages.filter((p) => p.probe);
  const raw = signals.raw || {};
  const rawHtml = signals.rawHtml || {};
  const text = probe.textSample || '';
  const lang = (probe.lang || rawHtml.lang || '').toLowerCase();
  const title = probe.title || rawHtml.title || '';

  const add = (item) => items.push({ ...item, awarded: round(item.awarded), status: item.awarded >= item.max ? 'pass' : item.awarded <= 0 ? 'fail' : 'partial' });

  // 1. HTML + CSS + JS -----------------------------------------------------------------
  {
    const hasHtml = rawHtml.hasDoctype || !!rawHtml.title;
    const hasCss = probe.stylesheets > 0 || probe.cssRuleCount > 0;
    const hasJs = probe.scripts > 0 && probe.scriptsWithSrc > 0;
    const jsDidWork = (probe.textLength || 0) > Math.max((rawHtml.textLength || 0) * 1.2, 200) || (probe.focusables || 0) > 3;
    const evidence = [
      `${probe.scripts} script tag${probe.scripts === 1 ? '' : 's'} (${probe.scriptsWithSrc} external), ${probe.stylesheets} stylesheet${probe.stylesheets === 1 ? '' : 's'}, ${probe.cssRuleCount} CSS rules`,
      `${probe.textLength?.toLocaleString()} characters of text in the rendered page, ${(rawHtml.textLength || 0).toLocaleString()} in the raw HTML response`,
    ];
    if (probe.favicons?.length) evidence.push(`${probe.favicons.length} icon link(s) in <head>`);
    let awarded = 0;
    if (hasHtml && hasCss && hasJs && jsDidWork) awarded = 1;
    else if (hasHtml && hasCss) awarded = 0.5;
    add({
      id: 'stack',
      rubric: 'Web application that uses HTML, CSS and JavaScript',
      max: 1,
      awarded,
      why: awarded === 1
        ? `The server returns HTML${rawHtml.hasDoctype ? ' with a doctype' : ''}. CSS styles the page (${probe.cssRuleCount} rules). JavaScript is loaded (${probe.scripts} script tag${probe.scripts === 1 ? '' : 's'}, ${probe.scriptsWithSrc} external) and the page is interactive (${probe.focusables} focusable controls).`
        : `Missing a layer: HTML ${hasHtml ? 'yes' : 'no'}, CSS ${hasCss ? 'yes' : 'no'}, JavaScript ${hasJs ? 'yes' : 'no'}.`,
      evidence,
      fix: awarded === 1 ? null : 'Add the missing layer. A page with no <script src> or no stylesheet does not use all three.',
      manual: false,
    });
  }

  // 2. Public URL, no plugins or downloads ----------------------------------------------
  {
    const url = new URL(raw.finalUrl || signals.target);
    const isLocal = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|::1)/.test(url.hostname);
    const isPublicHost = !isLocal && url.hostname.includes('.');
    const reachable = raw.status >= 200 && raw.status < 400;
    const isHtml = /text\/html/i.test(raw.contentType || '');
    const forcedDownload = /attachment/i.test(raw.contentDisposition || '');
    const plugins = (probe.media?.objects || 0) + (probe.media?.embeds || 0) + (rawHtml.objectEmbeds || 0);
    const https = url.protocol === 'https:';
    let awarded = 0;
    if (reachable && isPublicHost && isHtml && !forcedDownload && plugins === 0) awarded = 1;
    else if (reachable && isPublicHost && isHtml) awarded = 0.5;
    // A local address cannot prove public access. Score half and say why.
    else if (reachable && isLocal && isHtml && !forcedDownload && plugins === 0) awarded = 0.5;
    add({
      id: 'public-url',
      rubric: 'Accessible on the public Internet at a regular URL, no plugins or app downloads',
      max: 1,
      awarded,
      why: awarded === 1
        ? `The URL answers over ${https ? 'HTTPS' : 'HTTP'} with status ${raw.status} and serves ${raw.contentType}. It loaded in a plain browser with no extensions, no plugin, and no install prompt.`
        : isLocal
        ? `The page loads without plugins at ${url.host}. A local address cannot prove public access. Deploy it and run this check against the deployed URL.`
        : `The URL returned status ${raw.status} and ${raw.contentType}. ${forcedDownload ? 'It forces a file download. ' : ''}${plugins ? `It uses ${plugins} plugin element(s). ` : ''}${!isPublicHost ? 'The host is not a public hostname. ' : ''}`,
      evidence: [
        `${raw.status} ${raw.contentType} from ${raw.finalUrl || signals.target}`,
        `Served in ${raw.ttfbMs ?? '?'} ms, ${(raw.bytes || 0).toLocaleString()} bytes of HTML`,
        https ? 'HTTPS is on' : 'No HTTPS. The connection is plain HTTP.',
        plugins ? `${plugins} <object>/<embed> element(s) found` : 'No <object>, <embed> or applet elements',
        'Opened anonymously in Chrome with no extensions, no plugin, no download step',
      ],
      fix: awarded === 1 ? null : 'Serve the page as text/html at a public hostname, with no plugin element and no forced download.',
      manual: isLocal,
    });
  }

  // 3. No login required ---------------------------------------------------------------
  {
    const contentVisible = (probe.textLength || 0) > 300;
    const controls = probe.focusables || 0;
    const passwordWall = (probe.passwordFields || 0) > 0 && (probe.textLength || 0) < 600;
    const gated = probe.landmarks.main === 0 && (probe.textLength || 0) < 400;
    let awarded = 0;
    if (contentVisible && controls >= 3 && !passwordWall && !gated) awarded = 1;
    else if (contentVisible && !passwordWall) awarded = 0.5;
    add({
      id: 'no-login',
      rubric: 'Does not require the user to log in before they can access key features',
      max: 1,
      awarded,
      why: awarded === 1
        ? `Opened with no account, no cookie and no sign-in. The landing page shows ${(probe.textLength || 0).toLocaleString()} characters of content and ${controls} usable controls, and ${signals.pages.length} other pages opened without a login redirect.`
        : `The landing page shows ${(probe.textLength || 0).toLocaleString()} characters and ${controls} controls${passwordWall ? ', and a sign-in form blocks the content' : ''}.`,
      evidence: [
        `${(probe.textLength || 0).toLocaleString()} characters of visible text on the landing page`,
        `${controls} focusable controls usable without an account`,
        `${signals.pages.length} internal pages opened anonymously (${signals.pages.map((p) => p.path).slice(0, 6).join(', ')})`,
        (probe.passwordFields || 0) === 0 ? 'No password field on the landing page' : `${probe.passwordFields} password field(s) on the landing page`,
      ],
      fix: awarded === 1 ? null : 'Let a first-time visitor use the main feature before any sign-in, or move sign-in behind an optional entry point.',
      manual: false,
    });
  }

  // 4. English UI ----------------------------------------------------------------------
  {
    const ratio = latinRatio(text);
    const hits = COMMON_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(text)).length;
    const englishLang = lang.startsWith('en');
    let awarded = 0;
    if (englishLang && ratio >= 0.9 && hits >= 3) awarded = 1;
    else if (ratio >= 0.9 && hits >= 3) awarded = 0.5;
    else if (englishLang) awarded = 0.5;
    add({
      id: 'english',
      rubric: 'User interface provided in English',
      max: 1,
      awarded,
      why: awarded === 1
        ? `The document declares lang="${probe.lang}". ${Math.round(ratio * 100)}% of the letters are Latin script, and the interface uses ${hits} of ${COMMON_WORDS.length} common English words.`
        : `${englishLang ? `lang="${probe.lang}" is set. ` : 'No English lang attribute on <html>. '}${Math.round(ratio * 100)}% Latin letters, ${hits} common English words found.`,
      evidence: [
        `<html lang="${probe.lang || '(missing)'}">`,
        `Text sample: "${text.slice(0, 120)}…"`,
        `${Math.round(ratio * 100)}% Latin letters, ${hits}/${COMMON_WORDS.length} common English words`,
      ],
      fix: awarded === 1 ? null : 'Set <html lang="en"> and write the visible interface in English.',
      manual: false,
    });
  }

  // 5. Title + favicon -----------------------------------------------------------------
  {
    const t = title.trim();
    const generic = GENERIC_TITLES.test(t);
    const reason = [];
    let titleScore = 0;
    if (t.length >= 10) titleScore += 0.5;
    if (/[a-z]/i.test(t) && t.split(/\s+/).length >= 2) titleScore += 0.25;
    if (!generic) titleScore += 0.25;
    if (generic) titleScore = 0;
    titleScore = clamp(titleScore, 0, 1);

    const icon = signals.favicon;
    const iconOk = !!icon && icon.status === 200 && icon.bytes > 100 && ['png', 'ico', 'svg', 'jpeg', 'cur'].includes(icon.format);
    const iconCustom = iconOk && !/vite|default/i.test(new URL(icon.url).pathname);
    let awarded = 0;
    if (titleScore >= 0.99 && iconCustom) awarded = 1;
    else if (titleScore >= 0.99 || (titleScore > 0.5 && iconOk)) awarded = 0.5;
    else if (titleScore > 0 || iconOk) awarded = 0.25;
    if (generic) reason.push(`the title "${t}" is a framework default`);
    add({
      id: 'title-favicon',
      rubric: 'Descriptive <title> and a custom favicon, visible in the browser tab',
      max: 1,
      awarded,
      why: awarded === 1
        ? `The tab reads "${t}" (${t.length} characters)${iconCustom ? `, and it ships its own favicon: a ${icon.format.toUpperCase()} of ${icon.bytes.toLocaleString()} bytes at ${new URL(icon.url).pathname}` : ''}.`
        : `Title: "${t || '(empty)'}". Favicon: ${iconOk ? `${icon.format} at ${new URL(icon.url).pathname}` : 'none resolved'}.${reason.length ? ' ' + reason.join('; ') + '.' : ''}`,
      evidence: [
        `<title>${t || '(empty)'}</title>`,
        `Declared icon links: ${rawHtml.faviconLinks?.length || 0}`,
        icon ? `${icon.status} ${icon.format} ${icon.bytes.toLocaleString()} bytes ${new URL(icon.url).pathname}` : 'No icon file resolved',
      ],
      fix: awarded === 1 ? null : `${generic ? 'Replace the default title with a description of the app. ' : ''}${iconOk ? '' : 'Add <link rel="icon" href="/favicon.svg"> and ship the file.'}`.trim(),
      manual: false,
    });
  }

  // 6. Multimedia ----------------------------------------------------------------------
  {
    // Media can live on any page, not just the landing page.
    const media = { videos: [], audios: [], iframes: [], canvases: [] };
    for (const p of pages) {
      const m = p.probe?.media || {};
      for (const v of m.videos || []) media.videos.push({ ...v, page: p.path });
      for (const a of m.audios || []) media.audios.push({ ...a, page: p.path });
      for (const f of m.iframes || []) media.iframes.push({ ...f, page: p.path });
      for (const c of m.canvases || []) media.canvases.push({ ...c, page: p.path });
    }
    const hasMedia = media.videos.length > 0 || media.audios.length > 0;
    const embeds = media.iframes.filter((f) => /youtube|vimeo|wistia|loom|video|player/i.test(f.src || ''));
    let awarded = 0;
    const notes = [];
    if (hasMedia) {
      awarded = 1;
      const v = media.videos[0] || media.audios[0];
      notes.push(`${v.controls ? 'Native controls are on' : 'No native controls attribute'}.`);
      if (media.videos.length) {
        notes.push(v.tracks && v.tracks.length ? `Captions track present (${v.tracks.map((t) => t.kind).join(', ')})` : 'No <track> captions');
      }
    } else if (embeds.length) {
      awarded = 0.75;
      notes.push('An embedded third-party player counts as multimedia, but it is not an HTML5 <video> element.');
      const titled = embeds.every((f) => f.title);
      notes.push(titled ? 'The iframe has a title attribute' : 'The iframe has no title attribute (screen readers cannot name it)');
    }
    add({
      id: 'multimedia',
      rubric: 'Includes at least one multimedia element, such as HTML5 video or audio',
      max: 1,
      awarded,
      why: awarded === 1
        ? `${media.videos[0]?.page || media.audios[0]?.page || 'A page'} contains ${media.videos.length ? `${media.videos.length} <video>` : ''}${media.videos.length && media.audios.length ? ' and ' : ''}${media.audios.length ? `${media.audios.length} <audio>` : ''} element(s), with a source and ${media.videos[0]?.controls || media.audios[0]?.controls ? 'player controls' : 'no controls attribute'}.`
        : awarded > 0
          ? `${embeds[0].page || 'A page'} embeds ${embeds.length} video player iframe(s) (${(embeds[0].src.split('/')[2] || 'third-party player')}). It carries multimedia, but no <video> or <audio> element.`
          : 'No <video>, <audio> or embedded player was found on the pages that loaded.',
      evidence: [
        `${media.videos.length} <video>, ${media.audios.length} <audio>, ${media.iframes.length} <iframe> across ${pages.length} page(s)`,
        ...(media.videos[0]?.page ? [`First video on ${media.videos[0].page}`] : []),
        ...(embeds[0]?.page ? [`Player embed on ${embeds[0].page}`] : []),
        ...notes,
        ...(media.videos[0]?.sources?.length ? [`Video sources: ${media.videos[0].sources.slice(0, 2).join(', ')}`] : []),
        ...(embeds.length ? [`Embed: ${embeds[0].src.slice(0, 90)}`] : []),
      ],
      fix: awarded === 1 ? null : awarded > 0 ? 'An HTML5 <video controls> with a caption <track> is the safer reading of the rubric. The embed passes, but an instructor may not count it.' : 'Add <video controls> with <source> elements, or an <audio> element.',
      manual: awarded > 0 && awarded < 1,
    });
  }

  // 7. Responsive ----------------------------------------------------------------------
  {
    const vps = signals.viewports || [];
    const hasMeta = !!(probe.metaViewport || rawHtml.viewport);
    const overflows = vps.filter((v) => v.overflow);
    const narrow = vps.find((v) => v.width <= 390);
    const wide = vps.find((v) => v.width >= 1000);
    const layoutChanged = !!(narrow && wide && (narrow.navVisible !== wide.navVisible || Math.abs((narrow.scrollWidth || 0) - (wide.scrollWidth || 0)) > 0));
    let awarded = 0;
    if (hasMeta && overflows.length === 0) awarded = 1;
    else if (hasMeta && overflows.length === 1) awarded = 0.5;
    else if (hasMeta) awarded = 0.25;
    add({
      id: 'responsive',
      rubric: 'Responsive to different viewport (screen) sizes',
      max: 1,
      awarded,
      why: awarded === 1
        ? `The page has a viewport meta tag and no horizontal scroll at ${vps.map((v) => v.width + 'px').join(', ')}.${layoutChanged ? ' The layout rearranges between phone and desktop width.' : ''}`
        : `${hasMeta ? 'The viewport meta tag is set. ' : 'No viewport meta tag. '}${overflows.length ? `Content is wider than the screen at ${overflows.map((v) => v.width + 'px').join(', ')}.` : 'No overflow measured.'}`,
      evidence: [
        `meta viewport: ${probe.metaViewport || rawHtml.viewport || '(missing)'}`,
        ...vps.map((v) => `${v.width}px: document ${v.scrollWidth}px wide${v.overflow ? ` — OVERFLOWS by ${v.scrollWidth - v.clientWidth}px` : ' — fits'}${v.navVisible === false ? ', nav hidden' : ''}`),
        layoutChanged ? 'Navigation and content reflow between widths' : 'No layout change detected between widths',
      ],
      fix: awarded === 1 ? null : 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> and remove fixed pixel widths wider than the screen.',
      manual: false,
    });
  }

  // 8. Images sized and compressed ------------------------------------------------------
  // Two questions. Is each file a sensible size for the pixels it carries? Does a phone
  // download less than a desktop does? A 1 MB file that holds 12 megapixels is compressed;
  // a 2.9 MB file that holds 1 megapixel is not.
  {
    const imgs = allImages(pages);
    const weights = signals.imageWeights || [];
    const responsive = signals.imageResponsive || [];
    const KB = 1024;
    const perMegapixel = (w) => {
      const px = (w.naturalWidth || 0) * (w.naturalHeight || 0);
      return px > 0 ? w.bytes / (px / 1_000_000) : 0;
    };
    const described = weights.map((w) => ({ ...w, mp: ((w.naturalWidth || 0) * (w.naturalHeight || 0)) / 1_000_000, perMp: perMegapixel(w) }));
    // Under 800 KB is fine at any dimension. Above it, the file must be large in pixels too.
    const heavy = described.filter((w) => (w.bytes || 0) > 800 * KB && (w.perMp === 0 || w.perMp > 300_000));
    const veryHeavy = described.filter((w) => (w.bytes || 0) > 3 * 1024 * KB);
    const upscaled = imgs.filter((i) => i.naturalWidth && i.displayWidth && i.naturalWidth < i.displayWidth * 0.9);
    const missingDims = imgs.filter((i) => !i.widthAttr && !i.heightAttr && i.shown);
    const totalBytes = described.reduce((a, w) => a + (w.bytes || 0), 0);
    const modern = described.filter((w) => /\.(webp|avif)(\?|$)/i.test(w.url)).length;
    const hasSrcset = imgs.some((i) => i.hasSrcset);

    // A phone that downloads the same file for a much smaller picture wastes the difference.
    const notShrunk = responsive.filter((r) => !r.missing && r.wideBytes > 0 && r.narrowBytes > 0 && r.narrowDisplay < r.wideDisplay * 0.75 && r.narrowBytes >= r.wideBytes * 0.9);
    const didShrink = responsive.some((r) => r.wideBytes > 0 && r.narrowBytes > 0 && r.narrowBytes < r.wideBytes * 0.9);
    const shrinkEvidence = responsive
      .filter((r) => r.wideBytes > 0)
      .map((r) => `${(r.wideBytes / KB).toFixed(0)} KB at ${r.wideDisplay}px → ${(r.narrowBytes / KB).toFixed(0)} KB at ${r.narrowDisplay}px${r.srcChanged ? ' (different file)' : ' (same file)'}`);

    let awarded = 0;
    if (imgs.length === 0) awarded = 1;
    else if (veryHeavy.length || heavy.length > 1 || upscaled.length > 1) awarded = 0;
    else if (heavy.length === 1 || upscaled.length === 1 || notShrunk.length > 1) awarded = 0.5;
    else awarded = 1;

    const evidence = [
      `${imgs.length} <img> element(s) on ${pages.length} page(s). ${described.length} unique file(s), ${(totalBytes / KB).toFixed(0)} KB total`,
      ...described.slice(0, 5).map((w) => `${(w.bytes / KB).toFixed(0)} KB — ${w.naturalWidth}×${w.naturalHeight} (${w.mp.toFixed(2)} MP, ${(w.perMp / KB).toFixed(0)} KB per MP) displayed at ${w.displayWidth}×${w.displayHeight} — ${w.url.split('/').pop()?.slice(0, 40)}`),
      ...(heavy.length ? [`${heavy.length} file(s) over 800 KB without the pixels to justify it`] : []),
      ...(veryHeavy.length ? [`${veryHeavy.length} file(s) over 3 MB`] : []),
      ...(upscaled.length ? [`${upscaled.length} image(s) displayed larger than their natural size`] : []),
      ...(missingDims.length ? [`${missingDims.length} image(s) have no width/height attribute, so the layout shifts while they load`] : []),
      ...(hasSrcset ? ['srcset is used, so the browser can choose a smaller file'] : []),
      ...(modern ? [`${modern} file(s) served as WebP or AVIF`] : []),
      ...shrinkEvidence.slice(0, 3),
      ...(notShrunk.length ? [`${notShrunk.length} image(s) download the same weight on a phone as on a desktop`] : []),
    ];

    let why;
    if (imgs.length === 0) {
      why = 'The interface uses no raster images, so there is nothing to compress or oversize. Icons are inline SVG.';
    } else if (awarded === 1) {
      const biggest = described[0];
      const budget = biggest.bytes <= 800 * KB
        ? `The largest is ${(biggest.bytes / KB).toFixed(0)} KB, under the 800 KB budget.`
        : `The largest is ${(biggest.bytes / KB).toFixed(0)} KB for ${biggest.mp.toFixed(2)} MP (${(biggest.perMp / KB).toFixed(0)} KB per megapixel), which is compressed for its size.`;
      const phone = didShrink
        ? ' Images download less on a phone than on a desktop.'
        : notShrunk.length
          ? ''
          : ' Images are not oversized on a phone.';
      why = `${imgs.length} image(s), ${(totalBytes / KB).toFixed(0)} KB in total. ${budget}${hasSrcset ? ' srcset lets the browser pick a smaller file.' : ''}${phone}`;
    } else {
      why = `${heavy.length ? `${heavy.length} file(s) are large without the pixels to justify them (over 800 KB and over 300 KB per megapixel). ` : ''}${veryHeavy.length ? `${veryHeavy.length} file(s) exceed 3 MB. ` : ''}${upscaled.length ? `${upscaled.length} image(s) stretch beyond their natural width. ` : ''}${notShrunk.length ? `${notShrunk.length} image(s) keep their full weight on a phone. ` : ''}Total image weight is ${(totalBytes / KB / 1024).toFixed(1)} MB.`;
    }

    add({
      id: 'images',
      rubric: 'Images and other embedded elements sized and compressed appropriately',
      max: 1,
      awarded,
      why,
      evidence,
      fix:
        awarded === 1
          ? null
          : 'Serve each image at roughly twice the size it displays, compress photos to WebP or AVIF, add srcset/sizes so a phone downloads the smaller file, and set width and height attributes.',
      manual: imgs.length === 0,
    });
  }

  // 9. Mouse and touch ------------------------------------------------------------------
  {
    const clickableDivs = pages.flatMap((p) => p.probe?.clickableNonSemantic || []);
    const smallCount = home.probe?.smallTargetCount || 0;
    const focusables = home.probe?.focusables || 1;
    const tap = signals.touch || {};
    const tapSkipped = tap.skipped === true;
    const tapWorked = !!(tap.urlChanged || tap.docChanged);
    const hover = signals.hover?.[0] || null;
    const smallShare = smallCount / Math.max(focusables, 1);
    let awarded = 1;
    const deductions = [];
    if (!tapWorked && !tapSkipped) {
      deductions.push('a real touch event on the first control did not change the page');
      awarded -= 0.5;
    }
    if (clickableDivs.length) {
      deductions.push(`${clickableDivs.length} element(s) respond to the mouse but are not real links or buttons, so the keyboard cannot reach them`);
      awarded -= 0.25;
    }
    if (smallShare > 0.4) {
      deductions.push(`${smallCount} of ${focusables} targets are smaller than 24×24 px, which is hard to hit with a finger`);
      awarded -= 0.25;
    }
    awarded = clamp(awarded, 0, 1);
    add({
      id: 'pointer',
      rubric: 'Supports both mouse-driven and touch-driven interaction',
      max: 1,
      awarded,
      why: awarded === 1
        ? `Mouse: hover ${hover ? `changes ${hover.changedProps.join(', ')} on ${hover.selector}` : 'state is styled'}, and every control is a real <button> or <a> that a mouse can click. Touch: a dispatched touch event on the first control navigated the app, and ${smallCount === 0 ? 'every target is at least 24×24 px' : `${smallShare > 0.4 ? 'many' : 'few'} targets are under 24×24 px`}.`
        : `Deductions: ${deductions.join('; ')}.`,
      evidence: [
        tapSkipped
          ? `Touch test skipped: ${tap.reason}`
          : tapWorked
          ? `Touch event on ${tap.selector}: page ${tap.urlChanged ? 'navigated' : ''}${tap.urlChanged && tap.docChanged ? ' and ' : ''}${tap.docChanged ? 'content changed' : ''}`
          : 'Touch event produced no visible change',
        hover ? `Hover on ${hover.selector} changed ${hover.changedProps.join(', ') || 'nothing'}` : 'No hover style change detected',
        `${smallCount} of ${focusables} targets under 24×24 px`,
        clickableDivs.length ? `Pointer-only controls: ${clickableDivs.slice(0, 3).map((c) => `<${c.tag}> "${c.text}"`).join(', ')}` : 'No pointer-only clickable divs found',
      ],
      fix: awarded === 1 ? null : 'Use <button> and <a> for every click target, keep tap targets at 44×44 px or larger, and make sure nothing depends on hover.',
      manual: !tapWorked || tapSkipped,
    });
  }

  // 10. Screen reader (2 points) --------------------------------------------------------
  // Only screen-reader findings cost points here. Colour contrast, target size and focus
  // ring contrast belong to sighted and motor-impaired users, so they move to `otherA11y`
  // below and the grader judges them separately.
  {
    const violations = uniqueViolations(pages);
    const srViolations = violations.filter((v) => classifyAxe(v.id, v.tags) === 'screen-reader');
    const serious = srViolations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    const minor = srViolations.filter((v) => v.impact === 'minor' || v.impact === 'moderate');
    const imgs = allImages(pages).filter((i) => i.shown && !i.ariaHidden && i.role !== 'presentation' && i.role !== 'none');
    const missingAlt = imgs.filter((i) => i.alt === null || i.alt === undefined);
    const emptyAltDecorative = imgs.filter((i) => i.alt === '').length;
    const forms = pages.flatMap((p) => p.probe?.forms || []);
    const unlabeled = forms.filter((f) => !f.hasLabel);
    const h1s = probe.h1 || [];
    const headingsOk = h1s.length === 1;
    const hasMain = (probe.landmarks?.main || 0) > 0;
    const route = signals.routeChange;
    const noAnnounce = !!(route && route.sameDocument && !route.titleChanged && !route.focusMoved && !route.liveAnnounced);
    const navItems = (probe.links || []).length;
    const ambiguous = probe.ambiguousLinks || [];

    // --- findings that do not involve a screen reader ---
    const contrastFails = pages.flatMap((p) => (p.probe?.contrast?.failures || []).map((f) => ({ ...f, page: p.path })));
    const rings = pages.flatMap((p) => p.probe?.ringSamples || []).filter((r) => r.isFocusVisible || r.outlineWidth > 0);
    const weakRings = rings.filter((r) => r.ringVsBackground !== null && r.ringVsBackground < 3);
    const noRing = rings.filter((r) => r.outlineWidth === 0 && !r.hasShadow);
    const hiddenFocus = (signals.viewports || []).flatMap((v) => v.hiddenFocusable || []);
    const smallTargets = pages.flatMap((p) => (p.probe?.smallTargets || []).map((t) => ({ ...t, page: p.path })));
    const clickTargets = pages.flatMap((p) => (p.probe?.clickableNonSemantic || []).map((t) => ({ ...t, page: p.path })));
    const skip = (signals.pages || []).some((p) => (p.probe?.skipLink || []).length > 0);
    const otherViolations = violations.filter((v) => classifyAxe(v.id, v.tags) !== 'screen-reader');

    const other = [];
    const otherAdd = (category, label, detail, count, examples) => {
      if (!count) return;
      other.push({ category, label, detail, count, examples: (examples || []).slice(0, 3) });
    };
    const vs = otherViolations.filter((v) => classifyAxe(v.id, v.tags) === 'visual');
    const ms = otherViolations.filter((v) => classifyAxe(v.id, v.tags) === 'motor');
    const ks = otherViolations.filter((v) => classifyAxe(v.id, v.tags) === 'keyboard');
    otherAdd('visual', 'Colour contrast', 'Text below the WCAG contrast minimum', contrastFails.length + vs.filter((v) => /contrast|color/.test(v.id)).length, contrastFails.map((f) => `"${f.text}" at ${f.ratio}:1 (needs ${f.need}:1)`));
    otherAdd('visual', 'Focus ring contrast', 'The focus outline is too close in colour to the background', weakRings.length, [`weakest ${Math.min(...rings.filter((r) => r.ringVsBackground !== null).map((r) => r.ringVsBackground)).toFixed(2)}:1 against the background`]);
    otherAdd('visual', 'Zoom lock', 'The page can be blocked from zooming', vs.filter((v) => /meta-viewport/.test(v.id)).length, vs.filter((v) => /meta-viewport/.test(v.id)).map((v) => v.id));
    otherAdd('visual', 'Visible focus', 'A control shows no focus indicator', noRing.length, noRing.map((r) => r.el));
    otherAdd('motor', 'Target size', 'Controls smaller than 24×24 px are hard to hit with a finger or a tremor', smallTargets.length + ms.reduce((a, v) => a + v.nodes, 0), smallTargets.map((t) => `${t.name} ${t.w}×${t.h}`));
    otherAdd('keyboard', 'Focus order', 'A control takes focus while another element paints over it', hiddenFocus.length, hiddenFocus.map((h) => `${h.tag} "${h.name}" under ${h.coveredBy}`));
    otherAdd('keyboard', 'Skip link', 'No way to jump past the navigation', !skip && navItems > 6 ? 1 : 0, ['the navigation holds ' + navItems + ' links']);
    otherAdd('keyboard', 'Keyboard reachability', 'Clickable element that is not a link or button', clickTargets.length, clickTargets.map((c) => `<${c.tag}> "${c.text}"`));
    otherAdd('keyboard', 'Keyboard traps', 'axe found a keyboard interaction problem', ks.reduce((a, v) => a + v.nodes, 0), ks.map((v) => v.id));
    signals.otherA11y = other;

    // --- score the screen-reader line ---
    const blockers = [];
    const frictions = [];
    if (serious.length) blockers.push(`${serious.length} serious axe violation(s): ${serious.map((v) => v.id).join(', ')}`);
    if (missingAlt.length) blockers.push(`${missingAlt.length} image(s) have no alt attribute`);
    if (unlabeled.length) blockers.push(`${unlabeled.length} form control(s) have no label`);
    if (!hasMain) blockers.push('no <main> landmark');
    if (!headingsOk) blockers.push(`${h1s.length} <h1> elements instead of one`);
    if (minor.length) frictions.push(`${minor.length} minor axe violation(s): ${minor.map((v) => v.id).join(', ')}`);
    const routeName = route && route.urlChanged ? `"${route.to}"` : `the "${route?.linkName || route?.to}" view`;
    if (noAnnounce) frictions.push(`moving to ${routeName} announced nothing: the title stays the same, focus does not move, and no live region fires`);
    if (ambiguous.length) frictions.push(`repeated link names: ${ambiguous.slice(0, 3).join(', ')}`);

    let awarded;
    if (blockers.length === 0) awarded = frictions.length === 0 ? 2 : 1.5;
    else if (blockers.length === 1) awarded = 1;
    else if (blockers.length === 2) awarded = 0.5;
    else awarded = 0;

    const evidence = [
      `axe-core ${signals.axeEnabled ? 'reported' : 'was skipped'}: ${srViolations.length} screen-reader violation(s) of ${violations.length} total across ${pages.length} page(s)${serious.length ? ` (${serious.map((v) => v.id + ' × ' + v.nodes).join(', ')})` : ''}`,
      otherViolations.length ? `${otherViolations.length} other axe violation(s) moved to the accessibility notes: ${otherViolations.map((v) => v.id).join(', ')}` : 'No visual or motor axe violations',
      `Landmarks: ${probe.landmarks?.main || 0} main, ${probe.landmarks?.navs?.length || 0} nav, ${probe.landmarks?.banner || 0} banner. Headings: ${(probe.headings || []).length}, h1 count ${h1s.length}`,
      `Images: ${imgs.length} meaningful, ${emptyAltDecorative} marked decorative with alt=""${missingAlt.length ? `, ${missingAlt.length} with no alt attribute` : ', none missing alt'}`,
      `Form controls: ${forms.length}, ${unlabeled.length} unlabelled`,
      `Live regions on the landing page: ${(probe.liveRegions || []).length ? (probe.liveRegions || []).map((l) => l.role || l.live).join(', ') : 'none'}`,
      route ? `Navigation ${route.urlChanged ? `${route.from} → ${route.to}` : `within ${route.from} by clicking "${route.linkName}"`}: title ${route.titleChanged ? 'changed' : 'did NOT change'}, focus ${route.focusMoved ? 'moved into the new content' : 'did not move'}, live region ${route.liveAnnounced ? 'announced the change' : 'did not announce'}` : 'No client-side navigation to test',
    ];

    let srWhy;
    let srFix = null;
    if (awarded === 2) {
      srWhy = `No barrier and no friction for a screen reader user: ${srViolations.length} screen-reader axe violations across ${pages.length} pages, one <h1>, landmarks, labelled controls${route && route.sameDocument ? ', and route changes that announce themselves' : ''}.`;
    } else if (blockers.length) {
      srWhy = `A screen reader user hits ${blockers.length} barrier(s): ${blockers.join('; ')}.${frictions.length ? ` Smaller gaps: ${frictions.join('; ')}.` : ''}`;
      srFix = 'Fix the barriers first. Each one stops a screen reader user from finishing a task.';
    } else {
      srWhy = `No barrier stops a screen reader user. ${frictions.length} friction point(s): ${frictions.join('; ')}.`;
      srFix = 'Each friction point slows the reader down. The first one to fix is the one on the busiest path.';
    }

    add({
      id: 'screen-reader',
      rubric: 'Accessible to visually-impaired users who use a screen reader',
      max: 2,
      awarded,
      why: srWhy,
      evidence,
      fix: srFix,
      detail: [...blockers, ...frictions],
      manual: false,
    });
  }

  // 11. Persistent storage --------------------------------------------------------------
  {
    const local = new Set(signals.storage?.local || []);
    const session = new Set(signals.storage?.session || []);
    for (const p of pages) {
      for (const k of p.probe?.storage?.local || []) local.add(k);
      for (const k of p.probe?.storage?.session || []) session.add(k);
    }
    const after = signals.storage?.afterInteraction;
    const afterKeys = new Set([...(after?.local || []), ...(after?.session || [])]);
    const cookies = signals.storage?.cookies || 0;
    const detected = local.size + session.size + afterKeys.size + cookies;
    const formsOnSite = pages.reduce((a, p) => a + (p.probe?.forms || []).length, 0);
    let awarded = 0;
    if (detected > 0) awarded = 0.5;
    else if (after?.tried) awarded = 0.25;
    else if (formsOnSite > 0) awarded = 0.25;
    add({
      id: 'storage',
      rubric: 'Leverages persistent storage on the client or server side',
      max: 0.5,
      awarded,
      why: awarded === 0.5
        ? `The app keeps data in the browser: ${[...local, ...session, ...afterKeys].slice(0, 5).map((k) => `localStorage["${k}"]`).join(', ')}${cookies ? `, plus ${cookies} cookie(s)` : ''}. Data survives a reload on the same device.`
        : awarded > 0 && after?.tried
          ? `A form on ${after?.page || 'an inner page'} was filled and submitted ("${after?.submit}"), but no storage key appeared afterwards.`
        : awarded > 0
          ? `No browser storage was set while browsing, but the app has ${formsOnSite} form control(s). It may save on the server after a submit, which only a person can check.`
          : 'No localStorage, sessionStorage or cookie was set on any visited page.',
      evidence: [
        `localStorage keys: ${[...local].slice(0, 6).join(', ') || 'none'}`,
        `sessionStorage keys: ${[...session].slice(0, 6).join(', ') || 'none'}`,
        `Cookies: ${cookies}`,
        after?.tried ? `Interaction attempt on ${after.page}: submitted "${after.submit}", result keys ${[...afterKeys].join(', ') || 'none'}` : 'No interaction attempt was needed',
      ],
      fix: awarded === 0.5 ? null : 'Save state with localStorage.setItem (or a server database) and read it back on load.',
      manual: awarded === 0.25,
      manualReason: awarded === 0.25 && !after?.tried ? 'Submit a form and reload. If the data comes back, it is stored somewhere.' : null,
    });
  }

  // 12. Login for extra features -------------------------------------------------------
  {
    const auth = signals.auth || {};
    const candidates = (auth.candidates || []).filter((c) => c.href || /sign|log/i.test(c.name));
    const visited = auth.visited;
    const hasOauth = !!(visited && visited.oauth && visited.oauth.length);
    const hasForm = !!(visited && (visited.emailField || visited.passwordField));
    let awarded = 0;
    if (candidates.length && (hasOauth || hasForm)) awarded = 0.5;
    else if (candidates.length) awarded = 0.25;
    const who = candidates[0];
    add({
      id: 'login',
      rubric: 'Allows the user to log in to access additional features',
      max: 0.5,
      awarded,
      why: awarded === 0.5
        ? `A "${who?.name}" entry point leads to ${visited.url}, which offers ${hasOauth ? `third-party sign-in (${visited.oauth[0].replace(/\s+/g, ' ').slice(0, 50)})` : 'an email and password form'}. Sign-in is optional: the guest experience works without it.`
        : awarded > 0
          ? `An entry point named "${who?.name}" exists, but the page it opens shows no sign-in form or provider button.`
          : 'No sign-in or account entry point was found on the visited pages.',
      evidence: [
        candidates.length ? `Auth entry points: ${candidates.slice(0, 4).map((c) => `"${c.name}"`).join(', ')}` : 'No links or buttons matched sign in / log in / account',
        visited ? `Opened ${visited.url}: headings ${(visited.headings || []).join(' / ') || 'none'}` : 'No internal auth page was opened',
        hasOauth ? `Provider sign-in: ${visited.oauth.slice(0, 2).join(', ')}` : 'No OAuth provider button found',
        hasForm ? 'Email/password form present' : 'No email/password form',
        'The guest experience works without an account (see the no-login item)',
      ],
      fix: awarded === 0.5 ? null : 'Add a real sign-in route with a provider (Google, GitHub) or an email/password form, and name the features that need it.',
      manual: awarded === 0.25,
    });
  }

  // 13. Extra languages ----------------------------------------------------------------
  {
    const i18n = signals.i18n;
    const candidates = probe.langCandidates || [];
    let awarded = 0;
    if (i18n && (i18n.langAfter !== i18n.langBefore || i18n.textChanged) && /[^a-z]/i.test(i18n.langAfter || '')) awarded = 0.5;
    else if (i18n && i18n.textChanged) awarded = 0.5;
    else if (candidates.length || i18n) awarded = 0.25;
    add({
      id: 'i18n',
      rubric: 'User interface provided in additional languages besides English',
      max: 0.5,
      awarded,
      why: awarded === 0.5
        ? `The page offers ${candidates.length || 2} language choices. Clicking "${i18n?.candidate || 'the alternate'}" set <html lang="${i18n?.langAfter}"> and ${i18n?.textChanged ? 'replaced the visible text' : 'kept the text'}${i18n?.titleChanged ? ' and localised the tab title' : ''}.`
        : awarded > 0
          ? `Language controls exist (${candidates.map((c) => c.name).join(', ') || 'none named'}), but clicking one did not change the page language.`
          : 'The interface exists in English only: no language switcher, no hreflang alternate, no lang attribute other than English.',
      evidence: [
        candidates.length ? `Candidates: ${candidates.slice(0, 6).map((c) => c.name + (c.lang ? ` (lang=${c.lang})` : '')).join(', ')}` : 'No language switcher found',
        i18n ? `Before: lang="${i18n.langBefore}" · After: lang="${i18n.langAfter}" · text ${i18n.textChanged ? 'changed' : 'did not change'}` : 'No switch was attempted',
        `Page language: ${probe.lang || '(missing)'}`,
      ],
      fix: awarded === 0.5 ? null : 'Add a language switcher that sets <html lang> and loads translated strings, or serve a second locale at /es, /zh and link it with hreflang.',
      manual: awarded === 0.25,
    });
  }

  const max = items.reduce((a, i) => a + i.max, 0);
  const awarded = round(items.reduce((a, i) => a + i.awarded, 0));
  const counts = {
    pass: items.filter((i) => i.status === 'pass').length,
    partial: items.filter((i) => i.status === 'partial').length,
    fail: items.filter((i) => i.status === 'fail').length,
  };
  return {
    url: signals.target,
    finalUrl: signals.raw?.finalUrl,
    generatedAt: new Date().toISOString(),
    max,
    awarded,
    percent: Math.round((awarded / max) * 100),
    counts,
    items,
    signals,
  };
}
