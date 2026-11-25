// AI insight article schema (docs/intent/ai-insights.md).
// Shared by scripts/validate-content.mjs (published content/insights/), the admin server (saving edits)
// and the generator (checking Claude's output). Plain functions, no dependencies.

export const ADMIN_ONLY_FIELDS = ['status', 'review', 'candidate', 'updatedAt'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const INSIGHT_ID_RE = /^ins-\d{8}-[a-z0-9]{4,12}$/;

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isStrList = (v, min = 0) => Array.isArray(v) && v.length >= min && v.every(isStr);

/**
 * @param {object} a article
 * @param {{ tags?: Set<string>|null, published?: boolean, ctx?: string }} opts
 * @returns {string[]} errors
 */
export function validateInsight(a, { tags = null, published = false, ctx = 'insight' } = {}) {
  const errs = [];
  const fail = (m) => errs.push(`${ctx}: ${m}`);
  if (!a || typeof a !== 'object' || Array.isArray(a)) return [`${ctx}: must be an object`];

  if (!INSIGHT_ID_RE.test(a.id || '')) fail(`id "${a.id}" must look like ins-YYYYMMDD-xxxx`);
  if (!isStr(a.title)) fail('title is required');
  if (!isStrList(a.tags, 1)) fail('tags must be a non-empty string array');
  else if (tags) for (const t of a.tags) if (!tags.has(t)) fail(`tag "${t}" is not in catalog.ai.tags`);
  for (const f of ['sourceDate', 'createdAt']) if (!DATE_RE.test(a[f] || '')) fail(`${f} must be YYYY-MM-DD`);

  if (!isStrList(a.summary3) || a.summary3.length !== 3) fail('summary3 must have exactly 3 lines');
  if (!isStrList(a.what, 1)) fail('what must be a non-empty paragraph list');
  if (!isStrList(a.why, 1)) fail('why must be a non-empty paragraph list');

  if (!Array.isArray(a.core) || a.core.length === 0) fail('core must be a non-empty section list');
  else a.core.forEach((s, i) => {
    if (!isStr(s?.heading)) fail(`core[${i}].heading is required`);
    const paras = s?.paragraphs ?? [];
    const bullets = s?.bullets ?? [];
    if (!isStrList(paras) || !isStrList(bullets)) fail(`core[${i}] paragraphs/bullets must be string arrays`);
    else if (paras.length + bullets.length === 0) fail(`core[${i}] needs at least one paragraph or bullet`);
  });

  // Judgment and pitfalls exist only when the source supports them; omit the field instead of leaving it empty.
  if (a.judgment !== undefined) {
    const j = a.judgment;
    if (!j || !isStrList(j.use ?? []) || !isStrList(j.avoid ?? []) || (j.use?.length ?? 0) + (j.avoid?.length ?? 0) === 0) {
      fail('judgment must have use/avoid string lists with at least one line (or be omitted)');
    }
  }
  if (a.pitfalls !== undefined && !isStrList(a.pitfalls, 1)) fail('pitfalls must be a non-empty string list (or be omitted)');

  if (!Array.isArray(a.sources) || a.sources.length === 0) fail('sources must list the original first');
  else a.sources.forEach((s, i) => {
    if (!isStr(s?.title)) fail(`sources[${i}].title is required`);
    if (!isHttpsUrl(s?.url)) fail(`sources[${i}].url "${s?.url}" must be an https URL`);
  });

  if (a.related !== undefined && !isStrList(a.related)) fail('related must be a string array');

  if (published) {
    for (const f of ADMIN_ONLY_FIELDS) if (a[f] !== undefined) fail(`admin-only field "${f}" must not be published`);
  } else if (a.status !== undefined && a.status !== 'active' && a.status !== 'inactive') {
    fail('status must be active or inactive');
  }
  return errs;
}

export function isHttpsUrl(u) {
  if (typeof u !== 'string') return false;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' && !!p.hostname;
  } catch {
    return false;
  }
}

/** Strip admin-only fields: what goes into content/insights/<id>.json */
export function toPublished(a, related = []) {
  const out = {};
  for (const k of ['id', 'title', 'tags', 'sourceDate', 'createdAt', 'summary3', 'what', 'why', 'core', 'judgment', 'pitfalls', 'sources']) {
    if (a[k] !== undefined) out[k] = a[k];
  }
  out.related = related;
  return out;
}

/** Card row in content/insights/index.json */
export function toIndexItem(a) {
  return {
    id: a.id,
    title: a.title,
    tags: a.tags,
    sourceDate: a.sourceDate,
    createdAt: a.createdAt,
    summary: a.summary3[0],
    source: { title: a.sources[0].title, url: a.sources[0].url },
  };
}

/** Related = other published articles sharing the most tags (ties: newer first), at most 3. */
export function computeRelated(article, published) {
  const mine = new Set(article.tags);
  return published
    .filter((o) => o.id !== article.id)
    .map((o) => ({ id: o.id, n: o.tags.filter((t) => mine.has(t)).length, d: o.sourceDate }))
    .filter((x) => x.n > 0)
    .sort((x, y) => y.n - x.n || (y.d > x.d ? 1 : y.d < x.d ? -1 : 0))
    .slice(0, 3)
    .map((x) => x.id);
}
