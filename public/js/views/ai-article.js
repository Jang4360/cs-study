/**
 * AI insight article (#/ai/insights/:id). Fixed order (docs/intent/ai-insights.md):
 *   1 3줄 요약 · 2 목차(오른쪽 고정) · 3 무엇이 나왔나 / 왜 중요한가 · 4 핵심 내용
 *   5 판단(원문 근거가 있을 때만) · 6 함정(있을 때만) · 7 출처 · 8 함께 보면 좋은 인사이트
 * buildInsightArticle() is also used by the admin page (admin/admin.js) to preview the same layout.
 */
import { loadInsightIndex, loadInsight } from '../content.js';
import { el, clear } from '../ui/dom.js';
import { insightMetaRow } from './ai-home.js';

function paras(list, cls = 'insight-p') {
  return (list || []).map((t) => el('p', { className: cls }, t));
}

function bullets(list) {
  return list && list.length ? el('ul', { className: 'insight-list' }, list.map((t) => el('li', null, t))) : null;
}

function extLink(url, text, testId) {
  return el('a', { href: url, className: 'source-ref-link', target: '_blank', rel: 'noopener noreferrer', 'data-testid': testId }, text);
}

/**
 * @param {object} a published article
 * @param {{ ai: object, related?: object[], hrefFor?: (id: string) => string }} opts
 * @returns {{ node: HTMLElement, destroy: () => void }}
 */
export function buildInsightArticle(a, { ai, related = [], hrefFor = (id) => `#/ai/insights/${encodeURIComponent(id)}` }) {
  const S = ai.sections;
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

  sec('summary', S.summary,
    el('ol', { className: 'insight-summary3', 'data-testid': 'insight-summary3' }, a.summary3.map((t) => el('li', null, t))),
  );
  sec('what-why', S.whatWhy,
    el('h3', { className: 'insight-subhead' }, S.what), ...paras(a.what),
    el('h3', { className: 'insight-subhead' }, S.why), ...paras(a.why),
  );
  const coreNodes = a.core.map((c, i) => {
    const id = `ins-core-${i + 1}`;
    return el('div', { className: 'insight-core-block', id },
      el('h3', { className: 'insight-subhead' }, c.heading),
      ...paras(c.paragraphs), bullets(c.bullets),
    );
  });
  sec('core', S.core, ...coreNodes);
  a.core.forEach((c, i) => toc.push({ id: `ins-core-${i + 1}`, title: c.heading, key: 'core', level: 2 }));

  if (a.judgment) {
    sec('judgment', S.judgment,
      el('div', { className: 'misconception-row' },
        a.judgment.use?.length ? el('div', { className: 'misconception-col insight-judge is-use' },
          el('span', { className: 'insight-judge-tag' }, S.use), bullets(a.judgment.use)) : null,
        a.judgment.avoid?.length ? el('div', { className: 'misconception-col insight-judge is-avoid' },
          el('span', { className: 'insight-judge-tag' }, S.avoid), bullets(a.judgment.avoid)) : null,
      ),
    );
  }
  if (a.pitfalls?.length) sec('pitfalls', S.pitfalls, bullets(a.pitfalls));

  sec('sources', S.sources,
    el('ol', { className: 'sources-ref-list', 'data-testid': 'insight-sources' },
      a.sources.map((s, i) => el('li', null, extLink(s.url, s.title, `insight-source-ref-${i}`))),
    ),
  );
  sec('related', S.related,
    related.length
      ? el('ul', { className: 'insight-related', 'data-testid': 'insight-related' },
          related.map((r) => el('li', null, el('a', { href: hrefFor(r.id), className: 'insight-related-link' }, r.title))))
      : el('p', { className: 'muted-text' }, ai.labels.noRelated),
  );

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

  const node = el('article', { className: 'insight-view', 'data-testid': 'insight-article', 'data-id': a.id },
    el('header', { className: 'insight-hero' },
      insightMetaRow(a, ai, { showDate: false }),
      el('h1', { className: 'topic-title insight-title' }, a.title),
      el('p', { className: 'insight-dates' },
        `${ai.labels.sourceDate} `, el('time', { datetime: a.sourceDate, 'data-testid': 'insight-source-date' }, a.sourceDate),
        ' · ',
        `${ai.labels.createdAt} `, el('time', { datetime: a.createdAt, 'data-testid': 'insight-created-at' }, a.createdAt),
      ),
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
