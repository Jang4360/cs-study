// Daily candidate collection (docs/intent/ai-insights.md "매일 흐름" 1–2, docs/intent/ai-insights-sources-formats.md 1–3):
// new items only (seen-record + yesterday's snapshot), loose topic filter, primary-evidence rule, score,
// release-note bundles ("Claude 신기능 N가지"), then a pool of topN + poolExtra units for the summarizer.
// Nothing is recorded as seen until the batch calls finalize() with what it actually proposed.
import { parseFeed, extractLinks, extractDatedSections, parseTrending, extractMarkdownRepoLinks, parseGithubRepos, firstExternalLink, normalizeUrl, htmlToText, pageText } from './feeds.mjs';
import { isHttpsUrl, ARTICLE_TYPES } from '../../scripts/lib/insight-schema.mjs';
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

const SNAPSHOT_TYPES = new Set(['page-links', 'dated-sections', 'github-trending', 'readme-links']);
const usesSnapshot = (src) => SNAPSHOT_TYPES.has(src.type) || src.diff === true;
const ROLE_DEFAULT_TYPE = { feature: 'features', launch: 'guide', tool: 'guide', method: 'insight' };

export function defaultTypeFor(src) {
  return ARTICLE_TYPES.includes(src.defaultType) ? src.defaultType : ROLE_DEFAULT_TYPE[src.role] || 'insight';
}

/** Fetch + parse one source. Returns entries, or null when the source answered with a non-200 (already logged). */
async function readSource(src, { config, fetchText, now, log }) {
  const get = async (url) => {
    const res = await fetchText(url, { userAgent: config.userAgent, ...(src.maxBytes ? { maxBytes: src.maxBytes } : {}) });
    if (res.status !== 200) {
      // 403/429 etc. are a bot block or rate limit: log and move on, never retry around it.
      log(`fail ${src.id}: HTTP ${res.status} (not retried)`);
      return null;
    }
    return res.body;
  };
  const fetchUrl = src.fetchUrl || src.url;
  switch (src.type) {
    case 'feed': {
      const body = await get(fetchUrl);
      return body === null ? null : parseFeed(body).map((it) => ({ ...it, text: htmlToText(it.html, { keepLinks: true }) }));
    }
    case 'page-links': {
      const body = await get(fetchUrl);
      return body === null ? null : extractLinks(body, src.url, src.pathPattern).map((l) => ({ ...l, guid: l.url, date: null, html: '', text: '' }));
    }
    case 'dated-sections': {
      const body = await get(fetchUrl);
      return body === null ? null : extractDatedSections(body, src.url, src.label || src.name, { markdown: !!src.markdown }).map((x) => ({ ...x, html: '' }));
    }
    case 'github-trending': {
      const body = await get(fetchUrl);
      return body === null ? null : parseTrending(body).map((x) => ({ ...x, html: '' }));
    }
    case 'readme-links': {
      const body = await get(fetchUrl);
      return body === null ? null : extractMarkdownRepoLinks(body).map((x) => ({ ...x, html: '' }));
    }
    case 'github-repos': {
      const body = await get(fetchUrl);
      return body === null ? null : parseGithubRepos(body).map((x) => ({ ...x, html: '' }));
    }
    case 'github-search': {
      const since = new Date(now.getTime() - (src.windowDays ?? 14) * DAY).toISOString().slice(0, 10);
      const byUrl = new Map();
      let anyOk = false;
      for (const q of src.queries || []) {
        const url = src.url.replace('{q}', encodeURIComponent(q).replace(/%20/g, '+')).replace('{since}', since);
        const body = await get(url);
        if (body === null) continue;
        anyOk = true;
        for (const r of parseGithubRepos(body)) if (!byUrl.has(r.url)) byUrl.set(r.url, { ...r, html: '', query: q });
      }
      return anyOk ? [...byUrl.values()] : null;
    }
    default:
      log(`skip ${src.id}: unknown type ${src.type}`);
      return null;
  }
}

/**
 * @param {{ config, store, fetchText?, now?: Date, log?: (msg: string) => void }} opts
 * @returns {Promise<{ pool: object[], newItems: number, finalize: (ids: string[]) => { seenKeys: string[], snapshots: [string, object][] } }>}
 */
export async function collect({ config, store, fetchText = safeFetchText, now = new Date(), log = () => {} }) {
  const seen = await store.loadSeen();
  const items = [];
  // Snapshot sources: "settled" entries are never proposed again; "pending" ones are new but not proposed yet
  // (cut by the cap) and stay new until proposed or older than the source's maxAgeDays.
  const pages = new Map();

  for (const src of config.sources) {
    if (src.enabled === false) {
      log(`skip ${src.id}: disabled${src.note ? ` (${src.note})` : ''}`);
      continue;
    }
    const maxAge = (src.maxAgeDays ?? config.maxAgeDays ?? 3) * DAY;
    let raw;
    try {
      raw = await readSource(src, { config, fetchText, now, log });
    } catch (err) {
      log(`fail ${src.id}: ${err.message}`);
      continue;
    }
    if (raw === null) continue;

    let page = null;
    if (usesSnapshot(src)) {
      const prev = await store.loadSnapshot(src.id);
      if (!prev && raw.length === 0) {
        // an empty first answer (interstitial, layout change) must not become the baseline: tomorrow would flood
        log(`note ${src.id}: first run found no entries, baseline not recorded yet`);
        continue;
      }
      page = { settled: new Set(prev?.guids || []), pending: {} };
      pages.set(src.id, page);
      const fresh = [];
      let baseline = 0;
      for (const f of raw) {
        if (page.settled.has(f.guid)) continue;
        const t = f.date ? Date.parse(f.date) : NaN;
        // First run: undated entries become the baseline; dated ones (release notes) are new if recent enough.
        if (!prev && !(Number.isFinite(t) && now - t <= maxAge)) {
          page.settled.add(f.guid);
          baseline++;
          continue;
        }
        const first = prev?.pending?.[f.guid] || now.toISOString();
        if (now - Date.parse(first) > maxAge) {
          page.settled.add(f.guid);
          continue;
        }
        fresh.push({ ...f, firstSeen: first });
      }
      if (!prev) log(`ok ${src.id}: first run, recorded ${baseline} entries as baseline`);
      raw = fresh;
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
      if (src.excludeCategories && (it.categories || []).some((c) => src.excludeCategories.includes(c))) { settle(it); continue; }
      if (it.fork || it.archived) { settle(it); continue; }
      // Stars can still grow: a repo under the bar is not settled, it may qualify tomorrow.
      if (src.minStars && (it.stars ?? 0) < src.minStars) continue;

      // Primary evidence: aggregators only point at an original; the original link is what we cite.
      let title = it.title;
      if (src.titlePattern) {
        // e.g. awesome-mcp-servers: only commits whose body has an "Add …" line count, and that line is the title
        const re = new RegExp(src.titlePattern);
        const line = `${it.title}\n${it.text}`.split('\n').map((l) => l.trim()).find((l) => re.test(l));
        if (!line) { settle(it); continue; }
        title = line.match(re)[1];
      }
      let primary = it.url;
      if (src.primary === 'external-in-content') primary = firstExternalLink(it.html, src.ownHosts || []);
      if (src.primaryPattern) {
        // the cited original is the repository named on that line (last "(owner/repo)"), never the list commit itself
        const all = [...title.matchAll(new RegExp(src.primaryPattern.regex, 'g'))];
        primary = all.length ? src.primaryPattern.template.replace('$1', all.at(-1)[1]) : null;
      }
      const host = hostOf(primary);
      if (!primary || !isHttpsUrl(primary) || hostIn(host, src.ownHosts) || hostIn(host, config.excludeHosts)) { settle(it); continue; }
      // Dated sections and changelog feeds point at anchors of one page: the anchor is what tells them apart.
      // Elsewhere a hash (#readme) is dropped so the same repo from two sources merges.
      const norm = normalizeUrl(primary, { keepHash: src.type === 'dated-sections' || src.keepHash === true });
      const key = itemKey(norm);
      if (seen[key]) { settle(it); continue; }
      if (page) page.pending[it.guid] = it.firstSeen;
      items.push({
        key, norm, primary, role: src.role, srcId: src.id, srcName: src.name, guid: it.guid,
        bundle: src.bundle || null, defaultType: defaultTypeFor(src), always: src.always === true, categories: it.categories || [],
        title: src.titlePrefix && !title.includes(src.titlePrefix) ? `${src.titlePrefix} ${title}` : title,
        date: it.date || null, text: (it.text || '').slice(0, 6000), stars: it.stars ?? null,
      });
      kept++;
    }
    log(`ok ${src.id}: ${raw.length} entries, ${kept} new & relevant`);
  }

  // Merge the same original seen from several sources (e.g. Show HN + GitHub search): keep the strongest role, count sources.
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

  const always = new Set(config.alwaysRoles || []);
  const scored = [...byNorm.values()].map((it) => {
    const topic = keywordHits(`${it.title}\n${it.text.slice(0, 1500)}`, config.topicKeywords).length;
    const ageDays = it.date ? Math.max(0, (now - Date.parse(it.date)) / DAY) : 1;
    const stars = it.stars ? Math.min(2, Math.log10(it.stars + 1) * 0.5) : 0;
    const score = (config.roleWeights[it.role] || 1) + Math.min(topic, 4) * 0.75 + (it.mentions.length - 1) * 1.5 + Math.max(0, 1 - ageDays / 3) + stars;
    return { ...it, score: Math.round(score * 100) / 100, topicHits: topic };
  }).filter((it) => it.topicHits > 0 || always.has(it.role) || it.members.some((m) => m.always));

  const dateKey = (d) => (d ? Date.parse(d) : 0);
  const byScore = (a, b) => b.score - a.score || dateKey(b.date) - dateKey(a.date);
  scored.sort(byScore);

  // Release-note bundles: 2+ fresh feature items of the same product family become one "신기능 정리" unit.
  const units = [];
  const groups = new Map();
  for (const it of scored) {
    if (it.role === 'feature' && it.bundle) {
      if (!groups.has(it.bundle)) groups.set(it.bundle, []);
      groups.get(it.bundle).push(it);
    } else units.push({ kind: 'single', srcKey: it.srcId, score: it.score, type: it.defaultType, members: [it] });
  }
  for (const [bundle, list] of groups) {
    if (list.length === 1) {
      units.push({ kind: 'single', srcKey: list[0].srcId, score: list[0].score, type: list[0].defaultType, members: list });
      continue;
    }
    const members = [...list].sort((a, b) => dateKey(b.date) - dateKey(a.date)).slice(0, config.bundleMax ?? 8);
    units.push({
      kind: 'bundle', bundle, srcKey: `bundle:${bundle}`, type: 'features', members,
      score: Math.round((Math.max(...members.map((m) => m.score)) + 1) * 100) / 100,
      label: config.bundles?.[bundle]?.label || bundle,
    });
  }
  units.sort((a, b) => b.score - a.score || dateKey(b.members[0].date) - dateKey(a.members[0].date));

  // One source must not fill the whole list (e.g. 3 trending repos): at most 2 units per source / bundle.
  const want = (config.topN ?? 5) + (config.poolExtra ?? 3);
  const perSource = new Map();
  const pool = [];
  for (const u of units) {
    const n = perSource.get(u.srcKey) || 0;
    if (n >= 2) continue;
    perSource.set(u.srcKey, n + 1);
    pool.push(u);
    if (pool.length >= want) break;
  }

  // Listing-page entries carry no text: read the original once so the summary is based on it, not on a title.
  for (const u of pool) {
    for (const it of u.members) {
      if (it.text.length >= 200) continue;
      try {
        const r = await fetchText(it.primary, { userAgent: config.userAgent });
        if (r.status === 200) it.text = pageText(r.body, { keepLinks: true }).slice(0, 6000);
        else log(`note ${it.srcId}: original ${r.status}, summary uses the title only`);
      } catch (err) {
        log(`note ${it.srcId}: original not read (${err.message})`);
      }
    }
  }

  const srcInfo = (it) => ({ id: it.srcId, name: it.srcName, role: it.role, url: it.primary, title: it.title, publishedAt: it.date ? it.date.slice(0, 10) : null });
  const poolOut = pool.map((u, i) => {
    const first = u.members[0];
    const content = u.kind === 'bundle'
      ? u.members.map((m, k) => `### [${k + 1}] ${m.title}\n${m.primary}\n${m.text.slice(0, Math.floor(12000 / u.members.length))}`).join('\n\n')
      : first.text;
    return {
      id: `p${i + 1}`,
      score: u.score,
      type: u.type,
      bundle: u.kind === 'bundle' ? { id: u.bundle, label: u.label } : null,
      publishedAt: first.date ? first.date.slice(0, 10) : null,
      source: srcInfo(first),
      sources: u.members.map(srcInfo),
      mentions: [...new Set(u.members.flatMap((m) => m.mentions || [m.srcName]))],
      content,
    };
  });
  const membersById = new Map(pool.map((u, i) => [`p${i + 1}`, u.members]));

  /** Record as seen / settled only what was actually proposed; the rest may still be proposed while fresh. */
  function finalize(proposedIds) {
    const proposedNorms = new Set(proposedIds.flatMap((id) => (membersById.get(id) || []).map((m) => m.norm)));
    const proposedItems = items.filter((it) => proposedNorms.has(it.norm));
    for (const it of proposedItems) {
      const pg = pages.get(it.srcId);
      if (pg) {
        pg.settled.add(it.guid);
        delete pg.pending[it.guid];
      }
    }
    const snapshots = [...pages].map(([id, pg]) => [id, { at: now.toISOString(), guids: [...pg.settled], pending: pg.pending }]);
    return { seenKeys: [...new Set(proposedItems.map((it) => it.key))], snapshots };
  }

  return { pool: poolOut, newItems: byNorm.size, finalize };
}
