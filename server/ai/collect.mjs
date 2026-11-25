// Daily candidate collection (docs/intent/ai-insights.md "매일 흐름" 1–2):
// new items only (seen-record), topic filter, primary-evidence rule, score, top N.
import { parseFeed, extractLinks, extractDatedSections, firstExternalLink, normalizeUrl, htmlToText, pageText } from './feeds.mjs';
import { isHttpsUrl } from '../../scripts/lib/insight-schema.mjs';
import { createHash } from 'node:crypto';

const DAY = 24 * 60 * 60 * 1000;

/** Short ASCII keywords ("AI", "AX", "MCP") match as whole words, case-sensitive; others case-insensitively. */
export function keywordHits(text, keywords) {
  const s = String(text || '');
  const lower = s.toLowerCase();
  const hits = [];
  for (const k of keywords || []) {
    const isShortAscii = /^[A-Za-z]{1,3}$/.test(k);
    const ok = isShortAscii
      ? new RegExp(`(^|[^A-Za-z])${k}([^A-Za-z]|$)`).test(s)
      : lower.includes(k.toLowerCase());
    if (ok) hits.push(k);
  }
  return hits;
}

// Every outbound request goes through safeFetchText (https only, public hosts only, capped body).
export { safeFetchText as defaultFetchText } from './net.mjs';
import { safeFetchText } from './net.mjs';

const itemKey = (url) => createHash('sha1').update(url).digest('hex').slice(0, 16);

function hostOf(u) {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return '';
  }
}
const hostIn = (host, list) => (list || []).some((h) => host === h || host.endsWith(`.${h}`));

/**
 * @param {{ config, store, fetchText?, now?: Date, log?: (msg: string) => void }} opts
 * @returns {Promise<{ candidates: object[], newItems: number, seenKeys: string[], snapshots: [string, object][] }>}
 */
export async function collect({ config, store, fetchText = safeFetchText, now = new Date(), log = () => {} }) {
  const seen = await store.loadSeen();
  const maxAge = (config.maxAgeDays ?? 3) * DAY;
  const items = [];
  // Feed-less pages: "settled" entries are never proposed again; "pending" ones are new but not proposed yet
  // (cut by the cap) and stay new until proposed or older than maxAgeDays.
  const pages = new Map();

  for (const src of config.sources) {
    if (src.enabled === false) {
      log(`skip ${src.id}: disabled${src.note ? ` (${src.note})` : ''}`);
      continue;
    }
    let res;
    try {
      res = await fetchText(src.url, { userAgent: config.userAgent });
    } catch (err) {
      log(`fail ${src.id}: ${err.message}`);
      continue;
    }
    if (res.status !== 200) {
      // 403/429 etc. are a bot block or rate limit: log and move on, never retry around it.
      log(`fail ${src.id}: HTTP ${res.status} (not retried)`);
      continue;
    }

    let raw = [];
    let page = null;
    if (src.type === 'feed') {
      raw = parseFeed(res.body).map((it) => ({ ...it, text: htmlToText(it.html, { keepLinks: true }) }));
    } else if (src.type === 'page-links' || src.type === 'page-sections') {
      const found = src.type === 'page-links'
        ? extractLinks(res.body, src.url, src.pathPattern).map((l) => ({ ...l, guid: l.url, date: null, html: '', text: '' }))
        : extractDatedSections(res.body, src.url, src.label || src.name).map((x) => ({ ...x, html: '' }));
      const prev = await store.loadSnapshot(src.id);
      if (!prev) {
        pages.set(src.id, { settled: new Set(found.map((f) => f.guid)), pending: {} });
        log(`ok ${src.id}: first run, recorded ${found.length} entries as baseline (nothing proposed)`);
        continue;
      }
      page = { settled: new Set(prev.guids || []), pending: {} };
      pages.set(src.id, page);
      for (const f of found) {
        if (page.settled.has(f.guid)) continue;
        const first = prev.pending?.[f.guid] || now.toISOString();
        if (now - Date.parse(first) > maxAge) page.settled.add(f.guid);
        else raw.push({ ...f, firstSeen: first });
      }
    } else {
      log(`skip ${src.id}: unknown type ${src.type}`);
      continue;
    }

    let kept = 0;
    const settle = (it) => page?.settled.add(it.guid);
    for (const it of raw) {
      const t = it.date ? Date.parse(it.date) : null;
      if (t && now - t > maxAge) { settle(it); continue; }
      const hay = src.includeTitleOnly ? it.title : `${it.title}\n${it.text}`;
      if (src.include && keywordHits(hay, src.include).length === 0) { settle(it); continue; }
      const lowerTitle = it.title.toLowerCase();
      if (src.exclude && src.exclude.some((x) => lowerTitle.includes(x.toLowerCase()) || it.url.toLowerCase().includes(x.toLowerCase()))) { settle(it); continue; }

      // Primary evidence: buzz sources only point at an original; the original link is what we cite.
      let primary = it.url;
      if (src.primary === 'external-in-content') primary = firstExternalLink(it.html, src.ownHosts || []);
      const host = hostOf(primary);
      if (!primary || !isHttpsUrl(primary) || hostIn(host, src.ownHosts) || hostIn(host, config.excludeHosts)) { settle(it); continue; }
      let role = src.role;
      let name = src.name;
      for (const r of src.roleByUrl || []) {
        if (primary.includes(r.pattern)) {
          role = r.role;
          name = r.name || name;
        }
      }
      const norm = normalizeUrl(primary, { keepHash: src.type === 'page-sections' });
      const key = itemKey(norm);
      if (seen[key]) { settle(it); continue; }
      if (page) page.pending[it.guid] = it.firstSeen;
      items.push({
        key, norm, primary, role, srcId: src.id, srcName: name, guid: it.guid,
        title: src.titlePrefix && !it.title.includes(src.titlePrefix) ? `${src.titlePrefix} ${it.title}` : it.title,
        date: it.date, text: (it.text || '').slice(0, 6000),
      });
      kept++;
    }
    log(`ok ${src.id}: ${raw.length} entries, ${kept} new & relevant`);
  }

  // Merge the same original seen from several sources (e.g. HN + Simon Willison): keep the primary role, count sources.
  const byNorm = new Map();
  for (const it of items) {
    const prev = byNorm.get(it.norm);
    if (!prev) byNorm.set(it.norm, { ...it, mentions: [it.srcName], members: [it] });
    else {
      if (!prev.mentions.includes(it.srcName)) prev.mentions.push(it.srcName);
      prev.members.push(it);
      if ((config.roleWeights[it.role] || 0) > (config.roleWeights[prev.role] || 0)) {
        Object.assign(prev, { ...it, mentions: prev.mentions, members: prev.members });
      }
    }
  }

  const scored = [...byNorm.values()].map((it) => {
    const topic = keywordHits(`${it.title}\n${it.text.slice(0, 1500)}`, config.topicKeywords).length;
    const ageDays = it.date ? Math.max(0, (now - Date.parse(it.date)) / DAY) : 1;
    const score = (config.roleWeights[it.role] || 1) + Math.min(topic, 4) * 0.75 + (it.mentions.length - 1) * 1.5 + Math.max(0, 1 - ageDays / 3);
    return { ...it, score: Math.round(score * 100) / 100, topicHits: topic };
  }).filter((it) => it.topicHits > 0 || it.role === 'tool' || it.role === 'case');

  const dateKey = (d) => (d ? Date.parse(d) : 0);
  scored.sort((a, b) => b.score - a.score || dateKey(b.date) - dateKey(a.date));
  // One source must not fill the whole list (e.g. 3 Claude Code patch releases): at most 2 per source.
  const perSource = new Map();
  const top = [];
  for (const it of scored) {
    const n = perSource.get(it.srcId) || 0;
    if (n >= 2) continue;
    perSource.set(it.srcId, n + 1);
    top.push(it);
    if (top.length >= (config.topN ?? 5)) break;
  }

  // Listing-page entries carry no text: read the original once so the summary is based on it, not on a title.
  for (const it of top) {
    if (it.text.length >= 200) continue;
    try {
      const r = await fetchText(it.primary, { userAgent: config.userAgent });
      if (r.status === 200) it.text = pageText(r.body, { keepLinks: true }).slice(0, 6000);
      else log(`note ${it.srcId}: original ${r.status}, summary uses the title only`);
    } catch (err) {
      log(`note ${it.srcId}: original not read (${err.message})`);
    }
  }

  // Only what was actually proposed is recorded as seen / settled; the rest may still be proposed while fresh.
  const proposed = new Set(top.map((it) => it.norm));
  const proposedItems = items.filter((it) => proposed.has(it.norm));
  for (const it of proposedItems) {
    const page = pages.get(it.srcId);
    if (page) {
      page.settled.add(it.guid);
      delete page.pending[it.guid];
    }
  }
  const snapshots = [...pages].map(([id, pg]) => [id, { at: now.toISOString(), guids: [...pg.settled], pending: pg.pending }]);

  const candidates = top.map((it, i) => ({
    id: `c${i + 1}`,
    score: it.score,
    publishedAt: it.date ? it.date.slice(0, 10) : null,
    source: { id: it.srcId, name: it.srcName, role: it.role, url: it.primary, title: it.title },
    mentions: it.mentions,
    content: it.text,
  }));
  return { candidates, newItems: byNorm.size, seenKeys: proposedItems.map((it) => it.key), snapshots };
}
