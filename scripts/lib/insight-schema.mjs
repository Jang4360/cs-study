// AI insight article schema (docs/intent/ai-insights.md, types: docs/intent/ai-insights-sources-formats.md 3절).
// Shared by scripts/validate-content.mjs (published content/insights/), the admin server (saving edits)
// and the generator (checking Claude's output). Plain functions, no dependencies.

export const ADMIN_ONLY_FIELDS = ['status', 'review', 'candidate', 'updatedAt'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const INSIGHT_ID_RE = /^ins-\d{8}-[a-z0-9]{4,12}$/;

/** The four article types. Articles made before types existed have no `type` and count as 'insight'. */
export const ARTICLE_TYPES = ['guide', 'features', 'compare', 'insight'];
export const typeOf = (a) => (a && a.type) || 'insight';

/**
 * Section order per type (the format). catalog.json ai.types[].sections must list exactly these, in this order;
 * the public renderer follows the catalog, scripts/validate-content.mjs checks the two agree.
 * `required` sections must be present; the others appear only when the source supports them, in this order.
 */
export const TYPE_FORMATS = {
  guide: {
    sections: ['summary', 'audience', 'intro', 'setup', 'prompts', 'pricing', 'alternatives', 'cautions', 'sources', 'related'],
    required: ['summary', 'audience', 'intro', 'setup', 'sources', 'related'],
  },
  features: {
    sections: ['summary', 'features', 'sources', 'related'],
    required: ['summary', 'features', 'sources', 'related'],
  },
  compare: {
    sections: ['summary', 'table', 'items', 'recommend', 'sources', 'related'],
    required: ['summary', 'table', 'items', 'recommend', 'sources', 'related'],
  },
  insight: {
    sections: ['summary', 'what-why', 'core', 'judgment', 'pitfalls', 'sources', 'related'],
    required: ['summary', 'what-why', 'core', 'sources', 'related'],
  },
};

/** Article fields that belong to one type only (a guide must not carry `core`, etc.). */
export const TYPE_FIELDS = {
  guide: ['audience', 'intro', 'setup', 'prompts', 'pricing', 'alternatives', 'cautions'],
  features: ['features'],
  compare: ['table', 'items', 'recommend'],
  insight: ['what', 'why', 'core', 'judgment', 'pitfalls'],
};
export const ALL_TYPE_FIELDS = [...new Set(Object.values(TYPE_FIELDS).flat())];
const COMMON_FIELDS = ['id', 'type', 'title', 'tags', 'sourceDate', 'createdAt', 'summary3', 'sources'];

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isStrList = (v, min = 0) => Array.isArray(v) && v.length >= min && v.every(isStr);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Unknown keys inside a section are refused (a typo like "cmd" for "code" would otherwise be saved and never shown). */
function onlyKeys(o, keys, ctx, fail) {
  if (!isObj(o)) return;
  for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${ctx}: unknown field "${k}"`);
}

/** Is a section present in this article? (used by the renderer rule and the validator) */
export function hasSection(a, key) {
  switch (key) {
    case 'summary': return a.summary3 !== undefined;
    case 'what-why': return a.what !== undefined || a.why !== undefined;
    case 'sources': case 'related': return true;
    default: return a[key] !== undefined;
  }
}

function checkSteps(list, ctx, fail) {
  if (!Array.isArray(list) || list.length === 0) return fail(`${ctx} must be a non-empty step list`);
  list.forEach((s, i) => {
    if (!isObj(s) || !isStr(s.text)) fail(`${ctx}[${i}].text is required`);
    onlyKeys(s, ['text', 'code'], `${ctx}[${i}]`, fail);
    if (s?.code !== undefined && !isStr(s.code)) fail(`${ctx}[${i}].code must be a non-empty string (or be omitted)`);
  });
}

const SECTION_CHECKS = {
  // insight
  'what-why': (a, fail) => {
    if (!isStrList(a.what, 1)) fail('what must be a non-empty paragraph list');
    if (!isStrList(a.why, 1)) fail('why must be a non-empty paragraph list');
  },
  core: (a, fail) => {
    if (!Array.isArray(a.core) || a.core.length === 0) return fail('core must be a non-empty section list');
    a.core.forEach((s, i) => {
      if (!isStr(s?.heading)) fail(`core[${i}].heading is required`);
      const paras = s?.paragraphs ?? [];
      const bullets = s?.bullets ?? [];
      if (!isStrList(paras) || !isStrList(bullets)) fail(`core[${i}] paragraphs/bullets must be string arrays`);
      else if (paras.length + bullets.length === 0) fail(`core[${i}] needs at least one paragraph or bullet`);
      onlyKeys(s, ['heading', 'paragraphs', 'bullets'], `core[${i}]`, fail);
    });
  },
  // Judgment and pitfalls exist only when the source supports them; omit the field instead of leaving it empty.
  judgment: (a, fail) => {
    const j = a.judgment;
    if (!isObj(j) || !isStrList(j.use ?? []) || !isStrList(j.avoid ?? []) || (j.use?.length ?? 0) + (j.avoid?.length ?? 0) === 0) {
      fail('judgment must have use/avoid string lists with at least one line (or be omitted)');
    }
    onlyKeys(j, ['use', 'avoid'], 'judgment', fail);
  },
  pitfalls: (a, fail) => { if (!isStrList(a.pitfalls, 1)) fail('pitfalls must be a non-empty string list (or be omitted)'); },
  // guide
  audience: (a, fail) => { if (!isStrList(a.audience, 1)) fail('audience must be a non-empty string list'); },
  intro: (a, fail) => {
    if (!isObj(a.intro) || !isStrList(a.intro.what, 1) || !isStrList(a.intro.whyNow, 1)) fail('intro needs non-empty what and whyNow paragraph lists');
    onlyKeys(a.intro, ['what', 'whyNow'], 'intro', fail);
  },
  setup: (a, fail) => checkSteps(a.setup, 'setup', fail),
  prompts: (a, fail) => {
    if (!Array.isArray(a.prompts) || a.prompts.length === 0) return fail('prompts must be a non-empty list (or be omitted)');
    a.prompts.forEach((p, i) => {
      if (!isObj(p) || !isStr(p.title) || !isStr(p.prompt)) fail(`prompts[${i}] needs title and prompt`);
      onlyKeys(p, ['title', 'prompt'], `prompts[${i}]`, fail);
    });
  },
  pricing: (a, fail) => { if (!isStrList(a.pricing, 1)) fail('pricing must be a non-empty string list (or be omitted)'); },
  alternatives: (a, fail) => {
    const x = a.alternatives;
    if (!isObj(x) || !isStrList(x.alternatives ?? []) || !isStrList(x.avoid ?? []) || (x.alternatives?.length ?? 0) + (x.avoid?.length ?? 0) === 0) {
      fail('alternatives must have alternatives/avoid string lists with at least one line (or be omitted)');
    }
    onlyKeys(x, ['alternatives', 'avoid'], 'alternatives', fail);
  },
  cautions: (a, fail) => { if (!isStrList(a.cautions, 1)) fail('cautions must be a non-empty string list (or be omitted)'); },
  // features
  features: (a, fail) => {
    if (!Array.isArray(a.features) || a.features.length === 0) return fail('features must be a non-empty list');
    a.features.forEach((f, i) => {
      const c = `features[${i}]`;
      if (!isObj(f) || !isStr(f.name)) return fail(`${c}.name is required`);
      if (!isStrList(f.what, 1)) fail(`${c}.what must be a non-empty paragraph list`);
      if (f.who !== undefined && !isStrList(f.who, 1)) fail(`${c}.who must be a non-empty string list (or be omitted)`);
      if (f.how !== undefined) checkSteps(f.how, `${c}.how`, fail);
      if (f.caution !== undefined && !isStrList(f.caution, 1)) fail(`${c}.caution must be a non-empty string list (or be omitted)`);
      onlyKeys(f, ['name', 'what', 'who', 'how', 'caution'], c, fail);
    });
  },
  // compare
  table: (a, fail) => {
    const t = a.table;
    if (!isObj(t) || !isStrList(t.tools, 2) || !Array.isArray(t.rows) || t.rows.length === 0) return fail('table needs tools (2+) and rows');
    onlyKeys(t, ['tools', 'rows'], 'table', fail);
    t.rows.forEach((r, i) => {
      onlyKeys(r, ['label', 'values'], `table.rows[${i}]`, fail);
      if (!isObj(r) || !isStr(r.label) || !Array.isArray(r.values) || r.values.length !== t.tools.length || !r.values.every((v) => typeof v === 'string')) {
        fail(`table.rows[${i}] needs a label and one value per tool (${t.tools.length})`);
      }
    });
  },
  items: (a, fail) => {
    if (!Array.isArray(a.items) || a.items.length === 0) return fail('items must be a non-empty list');
    a.items.forEach((x, i) => {
      if (!isObj(x) || !isStr(x.name) || !isStrList(x.summary, 1)) fail(`items[${i}] needs name and a non-empty summary list`);
      if (x?.bullets !== undefined && !isStrList(x.bullets)) fail(`items[${i}].bullets must be a string list`);
      onlyKeys(x, ['name', 'summary', 'bullets'], `items[${i}]`, fail);
    });
  },
  recommend: (a, fail) => {
    if (!Array.isArray(a.recommend) || a.recommend.length === 0) return fail('recommend must be a non-empty list');
    a.recommend.forEach((r, i) => {
      if (!isObj(r) || !isStr(r.situation) || !isStr(r.pick) || !isStr(r.reason)) fail(`recommend[${i}] needs situation, pick, reason`);
      onlyKeys(r, ['situation', 'pick', 'reason'], `recommend[${i}]`, fail);
    });
  },
};

/**
 * @param {object} a article
 * @param {{ tags?: Set<string>|null, published?: boolean, ctx?: string }} opts
 * @returns {string[]} errors
 */
export function validateInsight(a, { tags = null, published = false, ctx = 'insight' } = {}) {
  const errs = [];
  const fail = (m) => errs.push(`${ctx}: ${m}`);
  if (!isObj(a)) return [`${ctx}: must be an object`];

  if (!INSIGHT_ID_RE.test(a.id || '')) fail(`id "${a.id}" must look like ins-YYYYMMDD-xxxx`);
  if (a.type !== undefined && !ARTICLE_TYPES.includes(a.type)) fail(`type "${a.type}" must be one of ${ARTICLE_TYPES.join(', ')}`);
  const type = ARTICLE_TYPES.includes(typeOf(a)) ? typeOf(a) : 'insight';
  if (!isStr(a.title)) fail('title is required');
  if (!isStrList(a.tags, 1)) fail('tags must be a non-empty string array');
  else if (tags) for (const t of a.tags) if (!tags.has(t)) fail(`tag "${t}" is not in catalog.ai.tags`);
  for (const f of ['sourceDate', 'createdAt']) if (!DATE_RE.test(a[f] || '')) fail(`${f} must be YYYY-MM-DD`);
  if (!isStrList(a.summary3) || a.summary3.length !== 3) fail('summary3 must have exactly 3 lines');

  // Format of the type: its own sections (required ones present, optional ones well formed), no other type's fields.
  const fmt = TYPE_FORMATS[type];
  for (const key of fmt.sections) {
    if (['summary', 'sources', 'related'].includes(key)) continue;
    const present = hasSection(a, key);
    if (!present) {
      if (fmt.required.includes(key)) fail(`${type}: section "${key}" is required`);
      continue;
    }
    SECTION_CHECKS[key](a, fail);
  }
  for (const f of ALL_TYPE_FIELDS) {
    if (a[f] !== undefined && !TYPE_FIELDS[type].includes(f)) fail(`${type}: field "${f}" belongs to another article type`);
  }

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

/** catalog.ai.types must name the four types with exactly the TYPE_FORMATS section order, and label every section. */
export function validateTypeCatalog(ai) {
  const errs = [];
  const types = Array.isArray(ai?.types) ? ai.types : [];
  const ids = types.map((t) => t?.id);
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...ARTICLE_TYPES].sort())) errs.push(`catalog.ai.types must list ${ARTICLE_TYPES.join(', ')} (got ${ids.join(', ')})`);
  for (const t of types) {
    const fmt = TYPE_FORMATS[t?.id];
    if (!fmt) continue;
    if (!isStr(t.label)) errs.push(`catalog.ai.types(${t.id}).label is required`);
    if (JSON.stringify(t.sections) !== JSON.stringify(fmt.sections)) {
      errs.push(`catalog.ai.types(${t.id}).sections must be ${fmt.sections.join(' > ')} (got ${(t.sections || []).join(' > ')})`);
    }
    for (const s of fmt.sections) if (!isStr(ai.sections?.[s])) errs.push(`catalog.ai.sections.${s} label is missing (type ${t.id})`);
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
  const type = typeOf(a);
  for (const k of [...COMMON_FIELDS, ...TYPE_FIELDS[type] || []]) {
    if (k === 'type') out.type = type;
    else if (a[k] !== undefined) out[k] = a[k];
  }
  out.related = related;
  return out;
}

/** Card row in content/insights/index.json */
export function toIndexItem(a) {
  return {
    id: a.id,
    type: typeOf(a),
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
