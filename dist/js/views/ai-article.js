/**
 * AI insight article (#/ai/insights/:id). Four types, each with a fixed section order taken from
 * catalog.ai.types[type].sections (docs/intent/ai-insights-sources-formats.md 3절; checked against
 * scripts/lib/insight-schema.mjs TYPE_FORMATS by validate-content):
 *   guide    : 3줄 요약 · 이런 분께 · 무엇이고 왜 지금 · 설치·설정 · 바로 써 보는 프롬프트 · 요금·조건 · 대안·언제 쓰지 말까 · 주의점
 *   features : 3줄 요약 · 신기능(기능마다 무엇이 바뀌었나 → 누가 쓸 수 있나 → 켜는 법 → 주의)
 *   compare  : 3줄 요약 · 비교표 · 항목별 요약 · 상황별 추천
 *   insight  : 3줄 요약 · 무엇이 나왔나/왜 중요한가 · 핵심 내용 · 판단 · 함정   (articles without a type)
 * then 출처 · 함께 보면 좋은 인사이트 for all. Optional sections are left out when the article has no data for them.
 * The TOC sits on the right and stays fixed. buildInsightArticle() is also used by the admin page (admin/admin.js).
 */
import { loadInsightIndex, loadInsight } from '../content.js';
import { el, clear } from '../ui/dom.js';
import { insightMetaRow, typeInfo } from './ai-home.js';

function paras(list, cls = 'insight-p') {
  return (list || []).map((t) => el('p', { className: cls }, t));
}

function bullets(list) {
  return list && list.length ? el('ul', { className: 'insight-list' }, list.map((t) => el('li', null, t))) : null;
}

function extLink(url, text, testId) {
  return el('a', { href: url, className: 'source-ref-link', target: '_blank', rel: 'noopener noreferrer', 'data-testid': testId }, text);
}

/** Numbered steps; a step's command (copied from the official docs) is shown as a code block. */
function steps(list, testId) {
  return el('ol', { className: 'insight-steps', 'data-testid': testId },
    (list || []).map((s) => el('li', null,
      el('p', { className: 'insight-p' }, s.text),
      s.code ? el('pre', { className: 'insight-code', tabindex: '0' }, el('code', null, s.code)) : null,
    )));
}

function judgeRow(useTitle, use, avoidTitle, avoid) {
  return el('div', { className: 'misconception-row' },
    use?.length ? el('div', { className: 'misconception-col insight-judge is-use' },
      el('span', { className: 'insight-judge-tag' }, useTitle), bullets(use)) : null,
    avoid?.length ? el('div', { className: 'misconception-col insight-judge is-avoid' },
      el('span', { className: 'insight-judge-tag' }, avoidTitle), bullets(avoid)) : null,
  );
}

/**
 * @param {object} a published article
 * @param {{ ai: object, related?: object[], hrefFor?: (id: string) => string }} opts
 * @returns {{ node: HTMLElement, destroy: () => void }}
 */
export function buildInsightArticle(a, { ai, related = [], hrefFor = (id) => `#/ai/insights/${encodeURIComponent(id)}` }) {
  const S = ai.sections;
  const info = typeInfo(ai, a.type);
  const sections = [];
  const toc = [];
  const sec = (key, title, ...children) => {
    const id = `ins-sec-${key}`;
    toc.push({ id, title, key, level: 1 });
    const node = el('section', { className: 'insight-section', id, 'data-section': key, 'aria-labelledby': `${id}-h` },
      el('h2', { className: 'insight-section-title', id: `${id}-h` }, title),
      ...children,
    );
    sections.push(node);
    return node;
  };
  const sub = (key, items, titleOf) => items.forEach((x, i) => toc.push({ id: `ins-${key}-${i + 1}`, title: titleOf(x), key, level: 2 }));

  // One builder per section key; a builder returns false when the article has nothing for that (optional) section.
  const build = {
    summary: () => sec('summary', S.summary,
      el('ol', { className: 'insight-summary3', 'data-testid': 'insight-summary3' }, a.summary3.map((t) => el('li', null, t)))),
    // insight
    'what-why': () => (a.what || a.why) && sec('what-why', S['what-why'],
      el('h3', { className: 'insight-subhead' }, S.what), ...paras(a.what),
      el('h3', { className: 'insight-subhead' }, S.why), ...paras(a.why)),
    core: () => a.core?.length && (sec('core', S.core, ...a.core.map((c, i) => el('div', { className: 'insight-core-block', id: `ins-core-${i + 1}` },
      el('h3', { className: 'insight-subhead' }, c.heading), ...paras(c.paragraphs), bullets(c.bullets)))), sub('core', a.core, (c) => c.heading), true),
    judgment: () => a.judgment && sec('judgment', S.judgment, judgeRow(S.use, a.judgment.use, S.avoid, a.judgment.avoid)),
    pitfalls: () => a.pitfalls?.length && sec('pitfalls', S.pitfalls, bullets(a.pitfalls)),
    // guide
    audience: () => a.audience?.length && sec('audience', S.audience, bullets(a.audience)),
    intro: () => a.intro && sec('intro', S.intro,
      el('h3', { className: 'insight-subhead' }, S.introWhat), ...paras(a.intro.what),
      el('h3', { className: 'insight-subhead' }, S.introWhyNow), ...paras(a.intro.whyNow)),
    setup: () => a.setup?.length && sec('setup', S.setup, steps(a.setup, 'insight-setup')),
    prompts: () => a.prompts?.length && sec('prompts', S.prompts,
      ...a.prompts.map((p) => el('div', { className: 'insight-prompt' },
        el('h3', { className: 'insight-subhead' }, p.title),
        el('pre', { className: 'insight-code', tabindex: '0' }, el('code', null, p.prompt))))),
    pricing: () => a.pricing?.length && sec('pricing', S.pricing, bullets(a.pricing)),
    alternatives: () => a.alternatives && sec('alternatives', S.alternatives,
      judgeRow(S.alternativesList, a.alternatives.alternatives, S.alternativesAvoid, a.alternatives.avoid)),
    cautions: () => a.cautions?.length && sec('cautions', S.cautions, bullets(a.cautions)),
    // features: one block per feature, parts always in the order what -> who -> how -> caution
    features: () => a.features?.length && (sec('features', S.features, ...a.features.map((f, i) => el('div', {
      className: 'insight-core-block insight-feature', id: `ins-features-${i + 1}`, 'data-testid': `insight-feature-${i + 1}`,
    },
      el('h3', { className: 'insight-subhead insight-feature-name' }, f.name),
      el('div', { 'data-part': 'what' }, el('p', { className: 'insight-part-label' }, S.featureWhat), ...paras(f.what)),
      f.who?.length ? el('div', { 'data-part': 'who' }, el('p', { className: 'insight-part-label' }, S.featureWho), bullets(f.who)) : null,
      f.how?.length ? el('div', { 'data-part': 'how' }, el('p', { className: 'insight-part-label' }, S.featureHow), steps(f.how)) : null,
      f.caution?.length ? el('div', { 'data-part': 'caution' }, el('p', { className: 'insight-part-label' }, S.featureCaution), bullets(f.caution)) : null,
    ))), sub('features', a.features, (f) => f.name), true),
    // compare
    table: () => a.table && sec('table', S.table,
      el('div', { className: 'insight-table-wrap', tabindex: '0', role: 'region', 'aria-label': S.table },
        el('table', { className: 'insight-table', 'data-testid': 'insight-compare-table' },
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, S.tableItem), a.table.tools.map((t) => el('th', { scope: 'col' }, t)))),
          el('tbody', null, a.table.rows.map((r) => el('tr', null, el('th', { scope: 'row' }, r.label), r.values.map((v) => el('td', null, v)))))))),
    items: () => a.items?.length && (sec('items', S.items, ...a.items.map((x, i) => el('div', { className: 'insight-core-block', id: `ins-items-${i + 1}` },
      el('h3', { className: 'insight-subhead' }, x.name), ...paras(x.summary), bullets(x.bullets)))), sub('items', a.items, (x) => x.name), true),
    recommend: () => a.recommend?.length && sec('recommend', S.recommend,
      el('ul', { className: 'insight-recommend', 'data-testid': 'insight-recommend' }, a.recommend.map((r) => el('li', null,
        el('p', { className: 'insight-p' }, el('span', { className: 'insight-part-label' }, `${S.recommendSituation} `), r.situation),
        el('p', { className: 'insight-p' }, el('span', { className: 'insight-part-label' }, `${S.recommendPick} `), el('strong', null, r.pick), ` — ${r.reason}`))))),
    sources: () => sec('sources', S.sources,
      el('ol', { className: 'sources-ref-list', 'data-testid': 'insight-sources' },
        a.sources.map((s, i) => el('li', null, extLink(s.url, s.title, `insight-source-ref-${i}`))))),
    related: () => sec('related', S.related,
      related.length
        ? el('ul', { className: 'insight-related', 'data-testid': 'insight-related' },
            related.map((r) => el('li', null, el('a', { href: hrefFor(r.id), className: 'insight-related-link' }, r.title))))
        : el('p', { className: 'muted-text' }, ai.labels.noRelated)),
  };
  for (const key of info.sections) build[key]?.();

  const tocLinks = new Map();
  const tocNav = el('nav', { className: 'insight-toc', 'aria-label': S.toc, 'data-testid': 'insight-toc', 'data-section': 'toc' },
    el('p', { className: 'insight-toc-title' }, S.toc),
    el('ol', { className: 'insight-toc-list' },
      toc.map((t) => {
        const link = el('a', {
          href: `#${t.id}`,
          className: `insight-toc-link level-${t.level}`,
          'data-target': t.id,
          onClick: (ev) => {
            ev.preventDefault();
            document.getElementById(t.id)?.scrollIntoView({ block: 'start' });
            if (t.level === 1) markCurrent(t.id);
          },
        }, t.title);
        if (t.level === 1) tocLinks.set(t.id, link);
        return el('li', null, link);
      }),
    ),
  );

  const node = el('article', { className: 'insight-view', 'data-testid': 'insight-article', 'data-id': a.id, 'data-type': info.id },
    el('header', { className: 'insight-hero' },
      insightMetaRow(a, ai, { showDate: false }),
      el('h1', { className: 'topic-title insight-title' }, a.title),
      el('p', { className: 'insight-dates' },
        `${ai.labels.sourceDate} `, el('time', { datetime: a.sourceDate, 'data-testid': 'insight-source-date' }, a.sourceDate),
        ' · ',
        `${ai.labels.createdAt} `, el('time', { datetime: a.createdAt, 'data-testid': 'insight-created-at' }, a.createdAt),
      ),
      info.officialNote ? el('p', { className: 'insight-official-note', 'data-testid': 'insight-official-note' }, ai.labels.officialNote) : null,
    ),
    el('div', { className: 'insight-layout' },
      el('div', { className: 'insight-main' }, sections),
      el('aside', { className: 'insight-aside' }, tocNav),
    ),
  );

  // Highlight the section currently being read (calm: weight + left line only).
  function markCurrent(id) {
    for (const [lid, link] of tocLinks) link.classList.toggle('is-current', lid === id);
  }
  let observer = null;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) markCurrent(e.target.id);
    }, { rootMargin: '-20% 0px -70% 0px' });
    for (const s of sections) observer.observe(s);
  }
  // The last short sections can never reach the observer band: at the bottom of the page, mark the last one.
  const onScroll = () => {
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) markCurrent(sections.at(-1).id);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return { node, destroy() { observer?.disconnect(); window.removeEventListener('scroll', onScroll); } };
}

export async function renderAiArticle(container, { catalog, route }) {
  const ai = catalog.ai;
  const [items, article] = await Promise.all([loadInsightIndex(), loadInsight(route.params.id)]);
  clear(container);
  const back = el('a', { href: '#/ai', className: 'topic-back-link', 'data-testid': 'insight-back' }, `← ${ai.labels.back}`);
  if (!article) {
    container.appendChild(el('div', { className: 'error-shell', 'data-testid': 'insight-not-found' },
      el('h1', null, ai.labels.notFound), back));
    return { destroy() {} };
  }
  const byId = new Map(items.map((it) => [it.id, it]));
  const related = (article.related || []).map((id) => byId.get(id)).filter(Boolean);
  const view = buildInsightArticle(article, { ai, related });
  container.appendChild(el('div', { className: 'topic-view insight-page' },
    el('nav', { className: 'topic-topnav' }, back),
    view.node,
  ));
  return { destroy: view.destroy };
}
