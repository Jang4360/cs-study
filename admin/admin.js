/**
 * AI insight admin (docs/intent/ai-insights.md "관리자 화면"). Served only by server/admin.mjs on OCI-1 (Tailscale).
 * - 🔔 → notification panel ("날짜 · 인사이트 N개") → big centered dialog: 제목 – 요약 – 출처 + checkbox, [완료] / 닫기
 *   each candidate shows its article type as a tag; a dropdown changes it before [완료] (docs/intent/ai-insights-sources-formats.md)
 * - main: article cards; [수정] → multi-select (border changes), reorder (drag or ◀ ▶), [삭제] [활성화] [비활성화] [완료]
 * - card → article (same layout as the public page) → ✎ edit the text
 * [완료] in edit mode publishes: content/insights → build → commit → push (server side).
 */
import { el, clear, svgFromMarkup } from '/js/ui/dom.js';
import { buildInsightArticle } from '/js/views/ai-article.js';
import { insightMetaRow, typeInfo } from '/js/views/ai-home.js';

const app = document.getElementById('app');
let catalog = null;
let data = null; // /api/admin/state
let edit = null; // { order: string[], status: {id: s}, deleted: Set, selected: Set }
let notice = null; // { ok, text }
let viewCleanup = null;

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/admin/${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) throw new Error(json.error || `HTTP ${res.status}`);
  return { status: res.status, json };
}

const bellSvg = () => svgFromMarkup('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>');
const penSvg = () => svgFromMarkup('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>');

// ---------------------------------------------------------------- shell
let mainEl;
let bellBtn;
let bellCount;
let panel;

function renderShell() {
  clear(app);
  bellCount = el('span', { className: 'bell-count', 'data-testid': 'bell-count' });
  bellBtn = el('button', {
    type: 'button', className: 'bell-btn', 'aria-label': '알림', 'aria-expanded': 'false', 'aria-controls': 'notif-panel', 'data-testid': 'bell',
    onClick: () => togglePanel(),
  }, bellSvg(), bellCount);
  panel = el('div', { className: 'notif-panel', id: 'notif-panel', hidden: true, 'data-testid': 'notif-panel', role: 'region', 'aria-label': '알림' });
  mainEl = el('main', { id: 'main-content', className: 'app-main admin-main', tabindex: '-1' });
  app.append(
    el('header', { className: 'global-header' },
      el('div', { className: 'global-header-inner' },
        el('a', { href: '#/', className: 'brand-mark' },
          el('span', { className: 'brand-dot', 'aria-hidden': 'true' }),
          el('span', { className: 'brand-name' }, 'AI 인사이트 관리'),
        ),
        el('div', { className: 'admin-header-right' },
          el('a', { href: '/index.html#/ai', className: 'global-nav-link', target: '_blank', rel: 'noopener', 'data-testid': 'public-preview' }, '공개 화면'),
          el('div', { className: 'bell-wrap' }, bellBtn, panel),
        ),
      ),
    ),
    mainEl,
  );
  document.addEventListener('click', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !bellBtn.contains(e.target)) togglePanel(false);
  });
}

function syncBell() {
  const n = data.notifications.length;
  bellCount.textContent = n ? String(n) : '';
  bellCount.hidden = n === 0;
  bellBtn.setAttribute('aria-label', n ? `알림 ${n}개` : '알림');
  clear(panel);
  panel.append(el('p', { className: 'notif-panel-title' }, '알림'));
  if (n === 0) panel.append(el('p', { className: 'muted-text notif-empty', 'data-testid': 'notif-empty' }, '새 알림이 없습니다.'));
  for (const note of data.notifications) {
    panel.append(el('button', {
      type: 'button', className: 'notif-card', 'data-testid': `notif-card-${note.id}`,
      onClick: () => openCandidates(note.id),
    }, el('span', { className: 'notif-card-date' }, note.date), ` · 인사이트 ${note.count}개`));
  }
}

function togglePanel(force) {
  const open = force ?? panel.hidden;
  panel.hidden = !open;
  bellBtn.setAttribute('aria-expanded', String(open));
}

// ---------------------------------------------------------------- candidates dialog
async function openCandidates(id) {
  togglePanel(false);
  const { json: note } = await api(`notifications/${encodeURIComponent(id)}`);
  const checks = new Map();
  const status = el('p', { className: 'cand-status', role: 'status', 'data-testid': 'candidate-status' });
  const doneBtn = el('button', { type: 'button', className: 'btn btn-primary', 'data-testid': 'candidate-done' }, '완료');
  const closeBtn = el('button', { type: 'button', className: 'btn btn-secondary', 'data-testid': 'candidate-close' }, '닫기');
  let busy = false;

  // Type: the AI's choice is shown as a tag; the dropdown changes it, and [완료] generates in the chosen format.
  const typeSel = new Map();
  const typeLabel = (id) => typeInfo(catalog.ai, id).label;
  const list = el('ol', { className: 'cand-list' }, note.candidates.map((c) => {
    const box = el('input', { type: 'checkbox', className: 'cand-check', id: `cand-${c.id}`, 'data-testid': `candidate-check-${c.id}` });
    checks.set(c.id, box);
    const tag = el('span', { className: 'insight-type-tag', 'data-testid': `candidate-type-tag-${c.id}`, 'data-type': c.type }, typeLabel(c.type));
    const sel = el('select', {
      className: 'cand-type-select', 'aria-label': `${c.title} ${catalog.ai.labels.type}`, 'data-testid': `candidate-type-${c.id}`,
      onChange: () => {
        tag.textContent = typeLabel(sel.value);
        tag.dataset.type = sel.value;
      },
    }, (catalog.ai.types || []).map((t) => el('option', { value: t.id }, t.label)));
    sel.value = c.type;
    typeSel.set(c.id, sel);
    const sources = c.sources?.length ? c.sources : [c.source];
    return el('li', { className: 'cand-item', 'data-testid': `candidate-${c.id}` },
      box,
      el('div', { className: 'cand-body' },
        el('div', { className: 'cand-type-row' }, tag,
          el('label', { className: 'cand-type-label' }, el('span', { className: 'form-hint' }, '유형 바꾸기'), sel)),
        el('label', { className: 'cand-title', for: `cand-${c.id}` }, c.title),
        el('p', { className: 'cand-summary' }, c.summary),
        el('div', { className: 'cand-source' },
          el('span', { className: 'insight-source-label' }, sources.length > 1 ? `출처 ${sources.length}개` : '출처'),
          el('ul', { className: 'cand-source-list' }, sources.map((src) => el('li', null,
            el('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer', className: 'source-ref-link' }, `${src.name} — ${src.title}`)))),
          c.tags?.length ? el('span', { className: 'cand-tags' }, c.tags.map((t) => el('span', { className: 'meta-tag' }, t))) : null,
        ),
        c.lastError ? el('p', { className: 'cand-error' }, `지난번 생성 실패: ${c.lastError}`) : null,
      ),
    );
  }));

  const dialog = el('div', { className: 'sheet-dialog cand-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cand-title', 'data-testid': 'candidate-modal' },
    el('div', { className: 'cand-head' },
      el('h2', { className: 'sheet-title', id: 'cand-title' }, `${note.date} · 인사이트 ${note.candidates.length}개`),
      el('p', { className: 'sheet-desc' }, '아티클로 만들 후보를 고르세요. 체크하지 않은 후보는 [완료] 때 버립니다. 그냥 닫으면 알림이 그대로 남습니다.'),
    ),
    el('div', { className: 'cand-scroll' }, list),
    el('div', { className: 'cand-foot' }, status, el('div', { className: 'sheet-actions' }, closeBtn, doneBtn)),
  );
  const backdrop = el('div', { className: 'sheet-backdrop', 'data-testid': 'candidate-backdrop' }, dialog);
  const close = () => {
    if (busy) return;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    bellBtn.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey);
  closeBtn.addEventListener('click', close);
  doneBtn.addEventListener('click', async () => {
    const selected = [...checks].filter(([, b]) => b.checked).map(([id]) => id);
    busy = true;
    doneBtn.disabled = true;
    closeBtn.disabled = true;
    status.textContent = selected.length ? `아티클 ${selected.length}편을 만드는 중입니다. 편당 1~2분 걸릴 수 있습니다…` : '알림을 정리하는 중…';
    try {
      const types = Object.fromEntries(selected.map((cid) => [cid, typeSel.get(cid).value]));
      const { json } = await api(`notifications/${encodeURIComponent(id)}/complete`, { method: 'POST', body: { selected, types } });
      busy = false;
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      notice = json.failed.length
        ? { ok: false, text: `${json.created.length}편 생성, ${json.failed.length}편 실패(알림에 남김): ${json.failed.map((f) => f.error).join(' / ')}` }
        : { ok: true, text: selected.length ? `${json.created.length}편을 비활성·검토 대기로 만들었습니다. 확인 후 [수정]에서 활성화하세요.` : '후보를 모두 버렸습니다.' };
      await refresh();
    } catch (err) {
      busy = false;
      doneBtn.disabled = false;
      closeBtn.disabled = false;
      status.textContent = `실패: ${err.message}`;
    }
  });
  document.body.appendChild(backdrop);
  (note.candidates.length ? checks.values().next().value : doneBtn).focus();
}

// ---------------------------------------------------------------- list
function effectiveStatus(a) {
  return edit?.status[a.id] || a.status;
}

function badgeRow(a) {
  const st = effectiveStatus(a);
  return el('div', { className: 'admin-badges' },
    el('span', { className: `admin-badge is-${st}`, 'data-testid': `admin-status-${a.id}` }, st === 'active' ? '활성' : '비활성'),
    a.review === 'pending' && st !== 'active' ? el('span', { className: 'admin-badge is-pending' }, '검토 대기') : null,
    edit && edit.status[a.id] && edit.status[a.id] !== a.status ? el('span', { className: 'admin-badge is-changed' }, '바뀜') : null,
  );
}

function renderList() {
  clear(mainEl);
  const byId = new Map(data.articles.map((a) => [a.id, a]));
  const ids = edit ? edit.order.filter((id) => !edit.deleted.has(id)) : data.articles.map((a) => a.id);

  const editBtn = el('button', {
    type: 'button', className: `tag-btn${edit ? ' is-on' : ''}`, 'aria-pressed': String(!!edit), 'data-testid': 'edit-toggle',
    onClick: () => {
      edit = edit ? null : { order: data.articles.map((a) => a.id), status: {}, deleted: new Set(), selected: new Set() };
      renderList();
    },
  }, edit ? '수정 취소' : '수정');

  const grid = el('div', { className: `insight-grid admin-grid${edit ? ' is-editing' : ''}`, 'data-testid': 'admin-grid' });
  ids.forEach((id, idx) => {
    const a = byId.get(id);
    const selected = edit?.selected.has(id);
    const card = el('article', {
      className: `insight-card admin-card${selected ? ' is-selected' : ''}${effectiveStatus(a) === 'inactive' ? ' is-inactive' : ''}`,
      'data-testid': `admin-card-${id}`, 'data-id': id, 'data-status': effectiveStatus(a), 'data-selected': String(!!selected),
      draggable: edit ? 'true' : null,
    },
      el('div', { className: 'admin-card-top' }, badgeRow(a), edit ? el('span', { className: 'admin-order-num' }, String(idx + 1).padStart(2, '0')) : null),
      insightMetaRow(a, catalog.ai),
      el('h2', { className: 'insight-card-title' },
        edit
          ? el('span', null, a.title)
          : el('a', { href: `#/article/${encodeURIComponent(id)}`, className: 'insight-card-link', 'data-testid': `admin-open-${id}` }, a.title),
      ),
      el('p', { className: 'insight-card-summary' }, a.summary),
      a.source ? el('a', { href: a.source.url, className: 'insight-source-link', target: '_blank', rel: 'noopener noreferrer' },
        el('span', { className: 'insight-source-label' }, catalog.ai.labels.sourceLink),
        el('span', { className: 'insight-source-title' }, a.source.title),
        el('span', { 'aria-hidden': 'true' }, '↗')) : null,
      edit ? el('div', { className: 'admin-move' },
        el('button', { type: 'button', className: 'ctl-btn', 'aria-label': `${a.title} 앞으로`, 'data-testid': `move-up-${id}`, disabled: idx === 0, onClick: (e) => { e.stopPropagation(); move(id, -1); } }, '◀ 앞으로'),
        el('button', { type: 'button', className: 'ctl-btn', 'aria-label': `${a.title} 뒤로`, 'data-testid': `move-down-${id}`, disabled: idx === ids.length - 1, onClick: (e) => { e.stopPropagation(); move(id, 1); } }, '뒤로 ▶'),
      ) : null,
    );
    if (edit) {
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-pressed', String(!!selected));
      const toggle = (e) => {
        if (e.target.closest('a, button')) {
          if (e.target.closest('a')) e.preventDefault();
          if (e.target.closest('button')) return;
        }
        if (edit.selected.has(id)) edit.selected.delete(id);
        else edit.selected.add(id);
        renderList();
        mainEl.querySelector(`[data-id="${id}"]`)?.focus();
      };
      card.addEventListener('click', toggle);
      card.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          toggle(e);
        }
      });
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
        card.classList.add('is-dragging');
      });
      card.addEventListener('dragend', () => card.classList.remove('is-dragging'));
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      });
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = e.dataTransfer.getData('text/plain');
        if (!from || from === id || !edit.order.includes(from)) return; // only our own cards can be dropped
        const order = edit.order.filter((x) => x !== from);
        order.splice(order.indexOf(id) + (edit.order.indexOf(from) < edit.order.indexOf(id) ? 1 : 0), 0, from);
        edit.order = order;
        renderList();
      });
    }
    grid.append(card);
  });

  const empty = ids.length === 0 ? el('div', { className: 'category-empty', 'data-testid': 'admin-empty' },
    el('p', { className: 'category-empty-title' }, '아직 글이 없습니다.'),
    el('p', { className: 'category-empty-desc' }, '🔔 알림에서 후보를 골라 [완료]하면 비활성 글로 들어옵니다.')) : null;

  const sel = edit ? edit.selected.size : 0;
  const actions = edit ? el('div', { className: 'edit-actions', 'data-testid': 'edit-actions', role: 'toolbar', 'aria-label': '선택한 글' },
    el('span', { className: 'edit-sel-count', 'data-testid': 'edit-sel-count' }, `${sel}개 선택`),
    el('button', { type: 'button', className: 'tag-btn is-danger', disabled: sel === 0, 'data-testid': 'act-delete', onClick: () => bulk('delete') }, '삭제'),
    el('button', { type: 'button', className: 'tag-btn', disabled: sel === 0, 'data-testid': 'act-activate', onClick: () => bulk('active') }, '활성화'),
    el('button', { type: 'button', className: 'tag-btn', disabled: sel === 0, 'data-testid': 'act-deactivate', onClick: () => bulk('inactive') }, '비활성화'),
    el('button', { type: 'button', className: 'tag-btn is-primary', 'data-testid': 'act-done', onClick: finishEdit }, '완료'),
  ) : null;

  mainEl.append(el('div', { className: 'admin-home', 'data-testid': 'admin-home', 'data-editing': String(!!edit) },
    el('div', { className: 'admin-head' },
      el('div', null,
        el('h1', { className: 'learn-title' }, 'AI 인사이트'),
        el('p', { className: 'learn-subtitle' }, '활성 글만 공개 사이트에 보입니다. 새로 만든 글은 비활성·검토 대기로 들어옵니다.'),
      ),
      editBtn,
    ),
    noticeNode(),
    lastPublishNode(),
    empty || grid,
    actions,
  ));
}

function noticeNode() {
  if (!notice) return null;
  return el('p', { className: `admin-notice ${notice.ok ? 'is-ok' : 'is-bad'}`, role: 'status', 'data-testid': 'admin-notice' }, notice.text);
}

function lastPublishNode() {
  const p = data.publish;
  if (!p || notice) return null;
  return el('p', { className: 'muted-text admin-last-publish' }, `마지막 반영: ${new Date(p.at).toLocaleString('ko-KR')} — ${p.message}`);
}

function move(id, dir) {
  const visible = edit.order.filter((x) => !edit.deleted.has(x));
  const i = visible.indexOf(id);
  const j = i + dir;
  if (j < 0 || j >= visible.length) return;
  [visible[i], visible[j]] = [visible[j], visible[i]];
  edit.order = [...visible, ...edit.order.filter((x) => edit.deleted.has(x))];
  renderList();
  mainEl.querySelector(`[data-testid="move-${dir < 0 ? 'up' : 'down'}-${id}"]`)?.focus();
}

function bulk(kind) {
  for (const id of edit.selected) {
    if (kind === 'delete') edit.deleted.add(id);
    else edit.status[id] = kind;
  }
  if (kind === 'delete') edit.selected.clear();
  renderList();
}

async function finishEdit() {
  const btn = mainEl.querySelector('[data-testid="act-done"]');
  btn.disabled = true;
  btn.textContent = '반영 중…';
  try {
    const body = { order: edit.order.filter((x) => !edit.deleted.has(x)), status: edit.status, delete: [...edit.deleted] };
    const { json } = await api('publish', { method: 'POST', body });
    notice = { ok: json.ok, text: json.message };
    edit = null;
    data = json.state;
    syncBell();
    renderList();
  } catch (err) {
    notice = { ok: false, text: `반영 실패: ${err.message}` };
    btn.disabled = false;
    btn.textContent = '완료';
    renderList();
  }
}

// ---------------------------------------------------------------- article view & editor
async function renderArticle(id, editing) {
  const { json: a } = await api(`articles/${encodeURIComponent(id)}`);
  clear(mainEl);
  const back = el('a', { href: '#/', className: 'topic-back-link', 'data-testid': 'admin-back' }, '← 목록');
  if (editing) {
    mainEl.append(el('div', { className: 'topic-view' }, el('nav', { className: 'topic-topnav' }, back), articleForm(a)));
    return;
  }
  // same rule as the published page (scripts/lib/insight-schema.mjs computeRelated): most shared tags, then newer
  const related = data.articles
    .filter((x) => x.id !== a.id && x.status === 'active')
    .map((o) => ({ o, n: o.tags.filter((t) => a.tags.includes(t)).length }))
    .filter((x) => x.n > 0)
    .sort((x, y) => y.n - x.n || y.o.sourceDate.localeCompare(x.o.sourceDate))
    .slice(0, 3)
    .map((x) => x.o);
  const view = buildInsightArticle(a, { ai: catalog.ai, related, hrefFor: (rid) => `#/article/${encodeURIComponent(rid)}` });
  viewCleanup = view.destroy;
  mainEl.append(el('div', { className: 'topic-view insight-page' },
    noticeNode(),
    el('nav', { className: 'topic-topnav admin-article-nav' },
      back,
      el('span', { className: `admin-badge is-${a.status}` }, a.status === 'active' ? '활성' : '비활성'),
      a.review === 'pending' ? el('span', { className: 'admin-badge is-pending' }, '검토 대기') : null,
      el('a', { href: `#/article/${encodeURIComponent(id)}/edit`, className: 'icon-btn', 'aria-label': '글 수정', title: '글 수정', 'data-testid': 'article-edit' }, penSvg()),
    ),
    view.node,
  ));
}

const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const blocks = (s) => s.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);

function parseCoreBody(text) {
  const paragraphs = [];
  const bullets = [];
  for (const b of blocks(text)) {
    const ls = lines(b);
    if (ls.every((l) => l.startsWith('- '))) bullets.push(...ls.map((l) => l.slice(2).trim()));
    else paragraphs.push(ls.join(' '));
  }
  return { paragraphs, bullets };
}
const coreBodyText = (c) => [...(c.paragraphs || []), (c.bullets || []).map((b) => `- ${b}`).join('\n')].filter(Boolean).join('\n\n');

function field(label, control, hint) {
  return el('label', { className: 'form-field' }, el('span', { className: 'form-label' }, label), hint ? el('span', { className: 'form-hint' }, hint) : null, control);
}

function articleForm(a) {
  const S = catalog.ai.sections;
  const type = typeInfo(catalog.ai, a.type).id;
  const isInsight = type === 'insight';
  // non-insight types: their own sections are edited as JSON (field list from the server: insight-schema TYPE_FIELDS)
  const jsonFields = data.typeFields?.[type] || [];
  const typeJson = isInsight ? null : el('textarea', { className: 'form-input form-json', rows: '22', spellcheck: 'false', 'data-testid': 'form-type-json' },
    JSON.stringify(Object.fromEntries(jsonFields.filter((k) => a[k] !== undefined).map((k) => [k, a[k]])), null, 2));
  const title = el('input', { type: 'text', className: 'form-input', value: a.title, 'data-testid': 'form-title' });
  const sourceDate = el('input', { type: 'date', className: 'form-input', value: a.sourceDate });
  const tagBoxes = catalog.ai.tags.map((t) => {
    const box = el('input', { type: 'checkbox', value: t });
    box.checked = a.tags.includes(t);
    return el('label', { className: 'form-tag' }, box, ` ${t}`);
  });
  const sum = [0, 1, 2].map((i) => el('input', { type: 'text', className: 'form-input', value: a.summary3[i] || '', 'data-testid': `form-summary-${i}` }));
  const ta = (v, rows = 4, testId) => el('textarea', { className: 'form-input', rows: String(rows), 'data-testid': testId }, v);
  const what = ta((a.what || []).join('\n\n'), 4, 'form-what');
  const why = ta((a.why || []).join('\n\n'), 4, 'form-why');
  const coreWrap = el('div', { className: 'form-core' });
  const addCore = (c = { heading: '', paragraphs: [], bullets: [] }) => {
    const h = el('input', { type: 'text', className: 'form-input', value: c.heading, placeholder: '소제목' });
    const body = ta(coreBodyText(c), 6);
    const box = el('fieldset', { className: 'form-core-block' },
      el('legend', null, '소제목과 내용'), h, body,
      el('button', { type: 'button', className: 'btn btn-sm btn-ghost-danger', onClick: () => box.remove() }, '이 소제목 빼기'));
    box._get = () => ({ heading: h.value.trim(), ...parseCoreBody(body.value) });
    coreWrap.append(box);
  };
  (a.core || []).forEach((c) => addCore(c));
  const use = ta((a.judgment?.use || []).join('\n'), 3);
  const avoid = ta((a.judgment?.avoid || []).join('\n'), 3);
  const pitfalls = ta((a.pitfalls || []).join('\n'), 3);
  const sources = ta(a.sources.map((s) => `${s.title} | ${s.url}`).join('\n'), 3, 'form-sources');
  const err = el('p', { className: 'admin-notice is-bad', hidden: true, role: 'alert', 'data-testid': 'form-error' });

  const save = async () => {
    const body = {
      title: title.value.trim(),
      sourceDate: sourceDate.value,
      tags: tagBoxes.map((l) => l.querySelector('input')).filter((b) => b.checked).map((b) => b.value),
      summary3: sum.map((i) => i.value.trim()),
      sources: lines(sources.value).map((l) => {
        const i = l.lastIndexOf('|');
        return i > 0 ? { title: l.slice(0, i).trim(), url: l.slice(i + 1).trim() } : { title: l, url: l };
      }),
    };
    if (isInsight) {
      Object.assign(body, {
        what: blocks(what.value).map((b) => lines(b).join(' ')),
        why: blocks(why.value).map((b) => lines(b).join(' ')),
        core: [...coreWrap.children].map((b) => b._get()),
        judgment: lines(use.value).length + lines(avoid.value).length ? { use: lines(use.value), avoid: lines(avoid.value) } : null,
        pitfalls: lines(pitfalls.value).length ? lines(pitfalls.value) : null,
      });
    } else {
      let parsed;
      try {
        parsed = JSON.parse(typeJson.value);
      } catch (e) {
        err.hidden = false;
        err.textContent = `저장하지 못했습니다: 본문 JSON을 읽을 수 없습니다 (${e.message})`;
        return;
      }
      const unknown = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.keys(parsed).filter((k) => !jsonFields.includes(k)) : null;
      if (!unknown || unknown.length) {
        err.hidden = false;
        err.textContent = unknown
          ? `저장하지 못했습니다: 이 유형에 없는 섹션 ${unknown.map((k) => `"${k}"`).join(', ')} — 쓸 수 있는 섹션: ${jsonFields.join(', ')}`
          : '저장하지 못했습니다: 본문 JSON은 { "섹션": … } 형태의 객체여야 합니다.';
        return;
      }
      // a section removed from the JSON is removed from the article (only optional ones may be; the server checks)
      for (const k of jsonFields) body[k] = Object.prototype.hasOwnProperty.call(parsed, k) ? parsed[k] : null;
    }
    try {
      await api(`articles/${encodeURIComponent(a.id)}`, { method: 'PUT', body });
      notice = { ok: true, text: '글을 저장했습니다. 공개 사이트에는 [수정] → [완료] 때 반영됩니다.' };
      await refresh(false);
      location.hash = `#/article/${encodeURIComponent(a.id)}`;
    } catch (e) {
      err.hidden = false;
      err.textContent = `저장하지 못했습니다: ${e.message}`;
    }
  };

  return el('form', { className: 'admin-form', 'data-testid': 'article-form', onSubmit: (e) => { e.preventDefault(); save(); } },
    el('h1', { className: 'learn-title' }, '글 수정'),
    el('p', { className: 'form-hint' }, `${catalog.ai.labels.type}: ${typeInfo(catalog.ai, type).label}`),
    err,
    field('제목', title),
    el('div', { className: 'form-field' }, el('span', { className: 'form-label' }, '주제 태그'), el('div', { className: 'form-tags' }, tagBoxes)),
    field('원문 날짜', sourceDate),
    el('div', { className: 'form-field' }, el('span', { className: 'form-label' }, S.summary), ...sum),
    ...(isInsight ? [
      field(S.what, what, '문단은 빈 줄로 나눕니다.'),
      field(S.why, why, '문단은 빈 줄로 나눕니다.'),
      el('div', { className: 'form-field' }, el('span', { className: 'form-label' }, S.core), el('span', { className: 'form-hint' }, '문단은 빈 줄로, 항목은 "- "로 시작합니다.'), coreWrap,
        el('button', { type: 'button', className: 'btn btn-sm btn-secondary', onClick: () => addCore() }, '소제목 추가')),
      field(`${S.judgment} — ${S.use}`, use, '한 줄에 하나. 원문에 근거가 없으면 비워 두면 섹션이 빠집니다.'),
      field(`${S.judgment} — ${S.avoid}`, avoid, '한 줄에 하나.'),
      field(S.pitfalls, pitfalls, '한 줄에 하나. 비우면 섹션이 빠집니다.'),
    ] : [
      field(`${typeInfo(catalog.ai, type).label} 본문 (JSON)`, typeJson,
        `섹션: ${typeInfo(catalog.ai, type).sections.filter((k) => !['summary', 'sources', 'related'].includes(k)).map((k) => `${k}=${S[k]}`).join(', ')}. 선택 섹션은 키를 지우면 빠집니다. 명령(code)·프롬프트는 공식 문서·README에 있는 것만 둡니다.`),
    ]),
    field(S.sources, sources, '"제목 | https://주소" 한 줄에 하나. 첫 줄이 카드 아래 원문 링크입니다.'),
    el('div', { className: 'sheet-actions' },
      el('a', { href: `#/article/${encodeURIComponent(a.id)}`, className: 'btn btn-secondary' }, '취소'),
      el('button', { type: 'submit', className: 'btn btn-primary', 'data-testid': 'article-save' }, '저장'),
    ),
  );
}

// ---------------------------------------------------------------- routing
async function route() {
  viewCleanup?.();
  viewCleanup = null;
  const h = location.hash.replace(/^#/, '') || '/';
  const m = h.match(/^\/article\/([^/]+)(\/edit)?$/);
  try {
    if (m) await renderArticle(decodeURIComponent(m[1]), !!m[2]);
    else renderList();
  } catch (err) {
    clear(mainEl);
    mainEl.append(el('div', { className: 'error-shell' }, el('h1', null, '표시하지 못했습니다'), el('p', null, err.message), el('a', { href: '#/', className: 'btn btn-primary' }, '목록으로')));
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function refresh(rerender = true) {
  data = (await api('state')).json;
  if (edit) {
    // articles created while editing (🔔 → [완료]) join the edit order at the front, like the server does
    const known = new Set(edit.order);
    edit.order = [...data.articles.map((x) => x.id).filter((id) => !known.has(id)), ...edit.order.filter((id) => data.articles.some((x) => x.id === id))];
  }
  syncBell();
  if (rerender) await route();
}

async function boot() {
  catalog = await fetch('/content/catalog.json').then((r) => r.json());
  renderShell();
  window.addEventListener('hashchange', route);
  await refresh();
}

boot();
