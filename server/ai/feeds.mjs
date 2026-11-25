// Minimal, dependency-free readers for RSS/Atom feeds and feed-less pages (docs/intent/ai-insights.md "소스").
// Runs only in the OCI-1 batch; the public site never fetches anything external.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

function unCdata(s) {
  return String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

/**
 * HTML -> readable plain text (paragraph breaks kept). Not a sanitizer: output is only ever used as text.
 * keepLinks: absolute https links stay visible as "text (url)" so the generator can cite them as extra sources.
 */
export function htmlToText(html, { keepLinks = false } = {}) {
  let s = String(html ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  if (keepLinks) {
    s = s.replace(/<a\b[^>]*?href\s*=\s*["'](https:\/\/[^"'\s]+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, inner) => `${inner} (${decodeEntities(href)})`);
  }
  s = s.replace(/<(script|style|noscript|svg|template|iframe|nav|footer|form|button)\b[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<(br|hr)\s*\/?>/gi, '\n');
  s = s.replace(/<\/?(p|div|section|article|h[1-6]|li|ul|ol|pre|blockquote|tr|table|dd|dt|header|main)\b[^>]*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s.split('\n').map((l) => l.replace(/[ \t\f\v ]+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Main readable text of an article page: prefer <article>/<main>, fall back to <body>. */
export function pageText(html, opts = {}) {
  const s = String(html ?? '');
  const pick = s.match(/<article\b[\s\S]*<\/article>/i) || s.match(/<main\b[\s\S]*<\/main>/i) || s.match(/<body\b[\s\S]*<\/body>/i);
  return htmlToText(pick ? pick[0] : s, opts);
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? unCdata(m[1]).trim() : '';
}

function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const attr = (a, n) => (a.match(new RegExp(`${n}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1];
  const alt = links.find((a) => !attr(a, 'rel') || attr(a, 'rel') === 'alternate');
  return decodeEntities(attr(alt || links[0] || '', 'href') || '');
}

/** @returns {{ title, url, guid, date: string|null, html: string }[]} */
export function parseFeed(xml) {
  const src = String(xml ?? '');
  const isAtom = /<feed\b/i.test(src) && /<entry\b/i.test(src);
  const blocks = [...src.matchAll(isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  return blocks.map((b) => {
    const title = htmlToText(decodeEntities(tag(b, 'title'))).replace(/\n/g, ' ');
    const url = isAtom ? atomLink(b) : decodeEntities(tag(b, 'link'));
    const guid = decodeEntities(tag(b, isAtom ? 'id' : 'guid')) || url;
    const rawDate = tag(b, 'published') || tag(b, 'updated') || tag(b, 'pubDate') || tag(b, 'dc:date');
    const t = rawDate ? Date.parse(rawDate) : NaN;
    const html = decodeEntitiesIfEscaped(tag(b, 'content:encoded') || tag(b, 'content') || tag(b, 'description') || tag(b, 'summary'));
    return { title, url: url.trim(), guid: guid.trim(), date: Number.isFinite(t) ? new Date(t).toISOString() : null, html };
  }).filter((x) => x.title && x.url);
}

// Atom content type="html" is entity-escaped markup; CDATA content is raw markup.
function decodeEntitiesIfEscaped(s) {
  return /&lt;[a-z/]/i.test(s) && !/<[a-z/]/i.test(s) ? decodeEntities(s) : s;
}

/** Links on a listing page whose path matches `pathPattern` (RegExp source), resolved against baseUrl. */
export function extractLinks(html, baseUrl, pathPattern) {
  const re = new RegExp(pathPattern);
  const found = new Map();
  for (const m of String(html ?? '').matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u;
    try {
      u = new URL(decodeEntities(m[1]), baseUrl);
    } catch {
      continue;
    }
    if (u.origin !== new URL(baseUrl).origin || !re.test(u.pathname)) continue;
    u.hash = '';
    u.search = '';
    const heading = m[2].match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
    const text = htmlToText(heading ? heading[1] : m[2]).split('\n').join(' ').trim();
    const key = u.toString();
    const prev = found.get(key);
    if (!prev || (text.length > prev.title.length && text.length < 200)) {
      found.set(key, { url: key, title: text && text.length < 200 ? text : slugTitle(u.pathname) });
    }
  }
  return [...found.values()];
}

function slugTitle(p) {
  const slug = p.split('/').filter(Boolean).pop() || p;
  return slug.replace(/[-_]+/g, ' ');
}

/**
 * Changelog pages that embed dated markdown sections (e.g. Gemini API "## November 19, 2026 {% id="11-19-2026" %}").
 * @returns {{ title, url, guid, date, text }[]}
 */
export function extractDatedSections(html, pageUrl, label) {
  const text = decodeEntities(String(html ?? '').replace(/<[^>]+>/g, '\n'));
  const re = /^##\s+([A-Z][a-z]+ \d{1,2}, \d{4})\s*(?:\{%\s*id="([0-9-]+)"\s*%\})?\s*$/gm;
  const heads = [...text.matchAll(re)];
  return heads.map((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : Math.min(text.length, h.index + 12000);
    const body = text.slice(h.index + h[0].length, end).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
    const t = Date.parse(`${h[1]} 00:00:00 UTC`);
    const anchor = h[2] || h[1].toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return { title: `${label} — ${h[1]}`, url: `${pageUrl}#${anchor}`, guid: `${pageUrl}#${anchor}`, date: Number.isFinite(t) ? new Date(t).toISOString() : null, text: body.slice(0, 8000) };
  });
}

/** First link in an HTML fragment that leaves the aggregator's own host (used for buzz sources → primary evidence). */
export function firstExternalLink(html, ownHosts) {
  for (const m of String(html ?? '').matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const u = new URL(decodeEntities(m[1]));
      if (u.protocol === 'https:' && !ownHosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return u.toString();
    } catch {
      // relative or malformed
    }
  }
  return null;
}

/** Dedupe key for an item's primary URL: drop tracking params, trailing slash; keep the hash only when asked. */
export function normalizeUrl(raw, { keepHash = false } = {}) {
  try {
    const u = new URL(raw);
    u.hostname = u.hostname.toLowerCase();
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|ref_|source$|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    if (!keepHash) u.hash = '';
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
    return u.toString();
  } catch {
    return String(raw);
  }
}
