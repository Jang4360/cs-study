/**
 * AI home (#/ai, #/ai/guides): sub tabs "인사이트" and "사용 후기·가이드"(준비 중).
 * Insight cards come from content/insights/index.json (published = active only).
 * All text comes from catalog.ai and the insight JSON.
 */
import { loadInsightIndex } from '../content.js';
import { el, clear } from '../ui/dom.js';

/** Article type (catalog.ai.types); articles made before types existed count as 'insight'. */
export function typeInfo(ai, type) {
  const types = ai.types || [];
  return types.find((t) => t.id === (type || 'insight')) || types.find((t) => t.id === 'insight') || { id: 'insight', label: '', sections: [] };
}

export function insightMetaRow(item, ai, { showDate = true } = {}) {
  const info = typeInfo(ai, item.type);
  return el('div', { className: 'insight-meta-row' },
    el('span', { className: 'insight-tags' },
      el('span', { className: 'insight-type-tag', 'data-testid': 'insight-type', 'data-type': info.id },
        el('span', { className: 'sr-only' }, `${ai.labels.type} `), info.label),
      (item.tags || []).map((t) => el('span', { className: 'meta-tag insight-tag' }, t)),
    ),
    showDate && el('span', { className: 'insight-date' },
      el('span', { className: 'sr-only' }, `${ai.labels.sourceDate} `),
      el('time', { datetime: item.sourceDate }, item.sourceDate),
    ),
  );
}

/** Card: whole card opens the article; the original source link at the bottom opens the source directly. */
export function insightCard(item, ai, { href, testId } = {}) {
  return el('article', { className: 'insight-card', 'data-testid': testId || `insight-card-${item.id}` },
    insightMetaRow(item, ai),
    el('h2', { className: 'insight-card-title' },
      el('a', { href: href || `#/ai/insights/${encodeURIComponent(item.id)}`, className: 'insight-card-link', 'data-testid': `insight-open-${item.id}` }, item.title),
    ),
    el('p', { className: 'insight-card-summary' }, item.summary),
    el('a', {
      href: item.source.url,
      className: 'insight-source-link',
      target: '_blank',
      rel: 'noopener noreferrer',
      'data-testid': `insight-source-${item.id}`,
    },
      el('span', { className: 'insight-source-label' }, ai.labels.sourceLink),
      el('span', { className: 'insight-source-title' }, item.source.title),
      el('span', { 'aria-hidden': 'true' }, '↗'),
    ),
  );
}

export async function renderAiHome(container, { catalog, route }) {
  const ai = catalog.ai;
  const tab = route.params.tab;
  const items = tab === 'insights' ? await loadInsightIndex() : [];

  clear(container);
  const tabs = el('nav', { className: 'ai-tabs', 'aria-label': ai.title },
    ai.tabs.map((t) => el('a', {
      href: t.id === 'insights' ? '#/ai' : `#/ai/${t.id}`,
      className: `ai-tab${t.id === tab ? ' is-active' : ''}`,
      'aria-current': t.id === tab ? 'page' : null,
      'data-testid': `ai-tab-${t.id}`,
    },
      t.label,
      t.status ? el('span', { className: 'ai-tab-status' }, t.status) : null,
    )),
  );

  let body;
  if (tab === 'insights') {
    body = items.length === 0
      ? el('div', { className: 'category-empty', 'data-testid': 'insight-empty' },
          el('p', { className: 'category-empty-title' }, ai.labels.empty))
      : el('section', { className: 'insight-grid', 'data-testid': 'insight-list' }, items.map((it) => insightCard(it, ai)));
  } else {
    const t = ai.tabs.find((x) => x.id === tab);
    body = el('div', { className: 'category-empty', 'data-testid': 'guides-upcoming' },
      el('p', { className: 'category-empty-title' }, t.status),
      el('p', { className: 'category-empty-desc' }, t.description),
    );
  }

  container.appendChild(el('div', { className: 'ai-home', 'data-testid': 'ai-home', 'data-tab': tab },
    el('header', { className: 'learn-header' },
      el('h1', { className: 'learn-title' }, ai.title),
      el('p', { className: 'learn-subtitle' }, ai.subtitle),
    ),
    tabs,
    body,
  ));
  return { destroy() {} };
}
