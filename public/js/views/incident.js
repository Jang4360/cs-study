/**
 * Experiential quest view (#/incident/:id) for content format "experience-v1".
 * Flow: 상황 → 지표 읽기 → 흐름으로 원인 → 해결안 고르기 → 결과(시나리오 2개 × 선택지, 나란히 비교) → 정리.
 * No verdicts, scores or hints: only a progress record (store.updateProgress).
 * All incident text comes from the content JSON.
 */
import { loadIncident, loadAllTopics } from '../content.js';
import { loadState, getProgress, updateProgress } from '../store.js';
import { el, clear } from '../ui/dom.js';
import { mountChart, formatNumber } from '../exp/timeseries.js';
import { mountSequence } from '../exp/sequence.js';

const STEPS = [
  { id: 'briefing', label: '상황' },
  { id: 'metrics', label: '지표 읽기' },
  { id: 'cause', label: '흐름으로 원인' },
  { id: 'options', label: '해결안' },
  { id: 'outcome', label: '결과 돌려 보기' },
];

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Count a numeric stat up from 0 (skipped when reduced motion is requested). */
function countUp(node, target, suffix, timers) {
  if (typeof target !== 'number' || prefersReducedMotion() || target === 0) {
    node.textContent = `${formatNumber(target)}${suffix}`;
    return;
  }
  const start = performance.now();
  const dur = 700;
  const tick = (now) => {
    const p = Math.max(0, Math.min(1, (now - start) / dur));
    const eased = 1 - (1 - p) ** 3;
    node.textContent = `${formatNumber(Math.round(target * eased))}${suffix}`;
    if (p < 1) timers.push(requestAnimationFrame(tick));
  };
  node.textContent = `0${suffix}`;
  timers.push(requestAnimationFrame(tick));
}

export async function renderIncidentView(container, { catalog, route }) {
  const id = route.params.id;
  const [inc, topics] = await Promise.all([loadIncident(id), loadAllTopics()]);

  if (!inc || inc.format !== 'experience-v1') {
    clear(container);
    container.appendChild(el('div', { className: 'error-shell' },
      el('h1', null, '사건을 찾을 수 없습니다'),
      el('a', { href: '#/', className: 'btn btn-primary' }, '퀘스트 홈으로'),
    ));
    return { destroy() {} };
  }

  const topicTitle = new Map(topics.map((t) => [t.id, t.title]));
  const domainLabel = new Map((catalog.domains || []).map((d) => [d.id, d.label]));
  const scenarioById = new Map(inc.scenarios.map((s) => [s.id, s]));
  const optionById = new Map(inc.decision.options.map((o) => [o.id, o]));
  const outcomeOf = (sid, oid) => inc.outcomes.find((o) => o.scenario === sid && o.option === oid);

  let progress = getProgress(loadState(), id);
  if (!progress.startedAt) progress = updateProgress(id, {});

  let mounted = []; // sequence handles
  let rafs = [];
  let metricsTakeawayOpen = false;
  let metricIdx = 0; // which metric is on screen (one at a time)
  let causeTakeawayOpen = false;
  let wrapupOpen = Boolean(progress.finishedAt);

  /** Mount an explanatory chart and register it for cleanup. */
  function chart(spec, testId) {
    const c = mountChart(spec, { testId });
    mounted.push(c);
    return c.element;
  }

  function cleanupMounted() {
    for (const m of mounted) m.destroy();
    mounted = [];
    for (const r of rafs) cancelAnimationFrame(r);
    rafs = [];
  }

  function go(step, extra = {}) {
    const stepChanged = step !== progress.step;
    progress = updateProgress(id, { step, ...extra });
    render({ scrollTop: stepChanged });
  }

  // ---------- shared pieces ----------

  function topBar() {
    const current = progress.step;
    return el('header', { className: 'exp-topbar' },
      el('div', { className: 'exp-topbar-main' },
        el('a', { href: '#/', className: 'exp-back-link', 'data-testid': 'incident-back' }, '← 퀘스트'),
        el('h1', { className: 'exp-title' }, inc.title),
        inc.simulated ? el('span', { className: 'sim-badge', 'data-testid': 'sim-badge' }, '가상 사건') : null,
        el('span', { className: `domain-chip domain-${inc.domains.primary}` }, domainLabel.get(inc.domains.primary) || inc.domains.primary),
      ),
      el('nav', { 'aria-label': '진행 단계' },
        el('ol', { className: 'exp-steps' },
          STEPS.map((s, i) => el('li', null,
            el('button', {
              type: 'button',
              className: `exp-step-pill${s.id === current ? ' is-active' : ''}`,
              'data-testid': `step-pill-${s.id}`,
              'aria-current': s.id === current ? 'step' : null,
              onClick: () => {
                if (s.id === 'outcome' && !progress.option) {
                  go('outcome', { option: inc.decision.options[0].id, scenario: progress.scenario || inc.scenarios[0].id });
                } else {
                  go(s.id);
                }
              },
            }, el('span', { className: 'exp-step-num' }, String(i + 1)), s.label),
          )),
        ),
      ),
    );
  }

  function nextButton(label, testId, onClick) {
    return el('div', { className: 'exp-next-row' },
      el('button', { type: 'button', className: 'btn btn-primary', 'data-testid': testId, onClick }, label),
    );
  }

  function conceptLinks() {
    const ids = inc.concepts || [];
    if (!ids.length) return null;
    return el('div', { className: 'exp-concepts', 'data-testid': 'concept-links' },
      el('span', { className: 'exp-concepts-label' }, '관련 개념'),
      ids.map((tid) => el('a', {
        href: `#/learn/topic/${encodeURIComponent(tid)}?from=${encodeURIComponent(id)}`,
        className: 'exp-concept-chip',
        'data-testid': `concept-${tid}`,
      }, topicTitle.get(tid) || tid)),
    );
  }

  // ---------- step 1: briefing ----------

  function renderBriefing() {
    const b = inc.briefing;
    const sys = b.system || {};
    const nodes = sys.nodes || [];
    const branchIdx = sys.branch ? nodes.findIndex((nd) => nd.id === sys.branch.from) : -1;

    const chain = el('div', { className: 'sys-map', 'aria-label': '시스템 구성' },
      el('ol', { className: 'sys-chain' },
        nodes.map((nd, i) => el('li', { className: 'sys-node-wrap' },
          el('span', { className: `sys-node${i === branchIdx ? ' has-branch' : ''}` }, nd.label),
          i < nodes.length - 1 ? el('span', { className: 'sys-arrow', 'aria-hidden': 'true' }, '→') : null,
          i === branchIdx
            ? el('span', { className: 'sys-branch' },
                el('span', { className: 'sys-branch-line', 'aria-hidden': 'true' }),
                el('span', { className: 'sys-node is-branch' }, sys.branch.label),
                sys.branch.note ? el('span', { className: 'sys-branch-note' }, sys.branch.note) : null,
              )
            : null,
        )),
      ),
      (sys.notes || []).length ? el('ul', { className: 'sys-notes' }, sys.notes.map((t) => el('li', null, t))) : null,
    );

    return el('section', { className: 'exp-step-view', 'data-testid': 'briefing-view' },
      el('div', { className: 'exp-card exp-brief-card', 'data-panel': '' },
        el('p', { className: 'exp-kicker' }, b.from),
        el('blockquote', { className: 'exp-message' }, b.message),
        el('dl', { className: 'exp-facts' },
          (b.facts || []).map((f) => [el('dt', null, f.label), el('dd', null, f.value)]),
        ),
      ),
      el('div', { className: 'exp-card', 'data-panel': '' },
        el('h2', { className: 'exp-card-title' }, '시스템'),
        chain,
      ),
      nextButton('지표 보러 가기 →', 'go-metrics', () => go('metrics')),
    );
  }

  // ---------- step 2: metrics ----------

  function renderMetrics() {
    const m = inc.metrics;
    const total = m.items.length;
    const slot = el('div', { className: 'metric-slot' });
    let current = null; // mounted chart of the metric on screen

    const prevBtn = el('button', {
      type: 'button', className: 'pager-btn', 'data-testid': 'metric-prev', 'aria-label': '이전 지표',
      onClick: () => showMetric(metricIdx - 1),
    }, '←');
    const nextBtn = el('button', {
      type: 'button', className: 'pager-btn', 'data-testid': 'metric-next', 'aria-label': '다음 지표',
      onClick: () => showMetric(metricIdx + 1),
    }, '→');
    const pos = el('span', { className: 'pager-pos', 'data-testid': 'metric-pos', 'aria-live': 'polite' });
    const dots = el('span', { className: 'pager-dots', 'aria-hidden': 'true' }, m.items.map(() => el('span', { className: 'pager-dot' })));
    const pager = el('div', { className: 'pager', role: 'group', 'aria-label': '지표 넘기기' }, prevBtn, pos, dots, nextBtn);

    function metricCard(item) {
      return el('article', {
        className: 'exp-card metric-card',
        'data-panel': '',
        'data-testid': `metric-${item.id}`,
        'aria-roledescription': '지표',
      },
        el('div', { className: 'metric-head' },
          el('span', { className: 'metric-group' }, item.group),
          el('h3', { className: 'metric-title' }, item.label),
        ),
        chart(item.chart, `metric-chart-${item.id}`),
        el('dl', { className: 'metric-guide' },
          el('div', null, el('dt', null, '이 지표가 뜻하는 것'), el('dd', null, item.meaning)),
          el('div', null, el('dt', null, '정상 범위'), el('dd', null, item.normal)),
          el('div', null, el('dt', null, '벗어나면 의심할 것'), el('dd', null, item.ifAbnormal)),
        ),
        el('details', { className: 'metric-reading', 'data-testid': `metric-reading-${item.id}` },
          el('summary', null, '오늘은 어떻게 읽히나 (한 문단 정리)'),
          el('p', null, item.reading),
        ),
      );
    }

    function showMetric(i) {
      const next = Math.max(0, Math.min(total - 1, i));
      if (current && next === metricIdx && slot.firstChild) return;
      metricIdx = next;
      if (current) {
        current.destroy();
        mounted = mounted.filter((x) => x !== current);
      }
      clear(slot);
      slot.appendChild(metricCard(m.items[metricIdx]));
      current = mounted.at(-1);
      pos.textContent = `${metricIdx + 1} / ${total}`;
      [...dots.children].forEach((d, k) => d.classList.toggle('is-on', k === metricIdx));
      prevBtn.disabled = metricIdx === 0;
      nextBtn.disabled = metricIdx === total - 1;
      // keep keyboard focus on a usable arrow
      if (document.activeElement === prevBtn && prevBtn.disabled) nextBtn.focus();
      if (document.activeElement === nextBtn && nextBtn.disabled) prevBtn.focus();
      view.dataset.metric = m.items[metricIdx].id;
    }

    const takeawayBox = () => el('div', { className: 'exp-takeaway', 'data-testid': 'metrics-takeaway', tabindex: '-1' },
      el('h3', null, '정리'),
      m.takeaway.map((t) => el('p', null, t)),
    );
    // Swap in place (no full re-render) so the metric on screen and its chart stay as they are.
    const takeaway = metricsTakeawayOpen
      ? takeawayBox()
      : el('div', { className: 'exp-next-row is-left' },
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            'data-testid': 'metrics-takeaway-toggle',
            onClick: (ev) => {
              metricsTakeawayOpen = true;
              const box = takeawayBox();
              ev.currentTarget.parentElement.replaceWith(box);
              box.focus();
            },
          }, `지표 ${total}개를 다 봤다면: 정리 보기`),
        );

    const view = el('section', {
      className: 'exp-step-view',
      'data-testid': 'metrics-view',
      onKeydown: (ev) => {
        if (ev.target.closest('input, textarea, select, summary')) return;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); showMetric(metricIdx - 1); }
        if (ev.key === 'ArrowRight') { ev.preventDefault(); showMetric(metricIdx + 1); }
      },
    },
      el('div', { className: 'exp-intro' },
        el('h2', { className: 'exp-step-title' }, '지표 읽기'),
        el('p', null, m.intro),
        el('p', { className: 'exp-muted' }, m.window),
      ),
      pager,
      slot,
      takeaway,
      nextButton('흐름으로 원인 확인 →', 'go-cause', () => go('cause')),
    );
    showMetric(metricIdx);
    return view;
  }

  // ---------- step 3: cause ----------

  function renderCause() {
    const c = inc.cause;
    const takeawayBox = el('div', { className: 'exp-takeaway-slot' });
    const showTakeaway = () => {
      causeTakeawayOpen = true;
      clear(takeawayBox);
      takeawayBox.appendChild(el('div', { className: 'exp-takeaway', 'data-testid': 'cause-takeaway' },
        el('h3', null, '무슨 일이 있었나'),
        c.takeaway.map((t) => el('p', null, t)),
      ));
    };
    const seq = mountSequence(c.sequence, {
      testId: 'cause-seq',
      onEnd: showTakeaway,
    });
    mounted.push(seq);
    if (causeTakeawayOpen) showTakeaway();

    return el('section', { className: 'exp-step-view', 'data-testid': 'cause-view' },
      el('div', { className: 'exp-intro' },
        el('h2', { className: 'exp-step-title' }, '흐름으로 원인 확인'),
        el('p', null, c.intro),
      ),
      el('div', { className: 'exp-card exp-seq-card', 'data-panel': '' }, seq.element),
      takeawayBox,
      conceptLinks(),
      nextButton('해결안 고르기 →', 'go-options', () => go('options')),
    );
  }

  // ---------- step 4: options ----------

  function renderOptions() {
    const d = inc.decision;
    return el('section', { className: 'exp-step-view', 'data-testid': 'options-view' },
      el('div', { className: 'exp-intro' },
        el('h2', { className: 'exp-step-title' }, '해결안 고르기'),
        el('p', null, d.question),
      ),
      el('div', { className: 'option-grid' },
        d.options.map((o, i) => el('button', {
          type: 'button',
          className: 'exp-card option-card',
          'data-panel': '',
          'data-testid': `option-${o.id}`,
          onClick: () => go('outcome', { option: o.id, scenario: progress.scenario || inc.scenarios[0].id }),
        },
          el('span', { className: 'option-num', 'aria-hidden': 'true' }, String(i + 1)),
          el('span', { className: 'option-label' }, o.label),
          el('span', { className: 'option-summary' }, o.summary),
          el('span', { className: 'option-who' }, `바꾸는 쪽: ${o.whoChanges}`),
          el('span', { className: 'option-go' }, '이걸로 돌려 보기 →'),
        )),
      ),
    );
  }

  // ---------- step 5: outcome ----------

  function statTiles(outcome, testPrefix) {
    return el('div', { className: 'stat-row' },
      outcome.stats.map((st, i) => {
        const suffix = st.unit ? st.unit : '';
        const valueNode = el('span', { className: 'stat-value' });
        if (typeof st.value === 'number') countUp(valueNode, st.value, suffix, rafs);
        else valueNode.textContent = st.value;
        return el('div', {
          className: `stat-tile tone-${st.tone || 'neutral'}`,
          'data-testid': `${testPrefix}-stat-${i}`,
          'data-value': String(st.value),
        },
          el('span', { className: 'stat-label' }, inc.statLabels[i]),
          valueNode,
          st.note ? el('span', { className: 'stat-note' }, st.note) : null,
        );
      }),
    );
  }

  function conditionsList(scn, compact = false) {
    return el('dl', { className: `scn-conditions${compact ? ' is-compact' : ''}` },
      scn.conditions.map((c) => [el('dt', null, c.label), el('dd', null, c.value)]),
    );
  }

  function singleOutcome(outcome) {
    const seq = mountSequence(outcome.sequence, { testId: 'outcome-seq' });
    mounted.push(seq);
    return el('div', {
      className: 'outcome-body',
      'data-testid': 'outcome-panel',
      'data-scenario': outcome.scenario,
      'data-option': outcome.option,
    },
      el('p', { className: 'outcome-headline', 'data-testid': 'outcome-headline' }, outcome.headline),
      statTiles(outcome, 'outcome'),
      el('div', { className: 'outcome-visuals' },
        el('div', { className: 'outcome-chart-wrap' }, chart(outcome.chart, 'outcome-chart')),
        el('div', { className: 'outcome-seq-wrap' },
          el('h3', { className: 'outcome-sub' }, '이 선택에서 흐름이 어떻게 바뀌나'),
          seq.element,
        ),
      ),
      el('div', { className: 'tradeoff-grid' },
        el('div', { className: 'tradeoff-col is-gain', 'data-testid': 'outcome-gains' },
          el('h3', null, '얻는 것'),
          el('ul', null, outcome.gains.map((g) => el('li', null, g))),
        ),
        el('div', { className: 'tradeoff-col is-cost', 'data-testid': 'outcome-costs' },
          el('h3', null, '내주는 것'),
          el('ul', null, outcome.costs.map((c) => el('li', null, c))),
        ),
      ),
      el('p', { className: 'outcome-fits', 'data-testid': 'outcome-fits' },
        el('strong', null, '이런 상황에 맞다 · '), outcome.fitsWhen,
      ),
    );
  }

  function compareOutcome(optionId) {
    return el('div', { className: 'compare-grid', 'data-testid': 'compare-panel', 'data-option': optionId },
      inc.scenarios.map((scn) => {
        const oc = outcomeOf(scn.id, optionId);
        return el('div', {
          className: 'compare-col',
          'data-testid': `compare-col-${scn.id}`,
        },
          el('h3', { className: 'compare-title' }, `시나리오 ${scn.id} · ${scn.label}`),
          conditionsList(scn, true),
          el('p', { className: 'outcome-headline' }, oc.headline),
          statTiles(oc, `compare-${scn.id}`),
          chart(oc.chart, `compare-chart-${scn.id}`),
          el('p', { className: 'outcome-fits' }, el('strong', null, '이런 상황에 맞다 · '), oc.fitsWhen),
        );
      }),
    );
  }

  function exploredMap() {
    const explored = new Set(progress.explored);
    const total = inc.scenarios.length * inc.decision.options.length;
    return el('div', { className: 'exp-card explored-card', 'data-panel': '', 'data-testid': 'explored-map' },
      el('div', { className: 'explored-head' },
        el('h3', { className: 'exp-card-title' }, '돌려 본 갈래'),
        el('span', { className: 'explored-count', 'data-testid': 'explored-count' }, `${explored.size} / ${total}`),
      ),
      el('div', { className: 'explored-scroll' },
        el('table', { className: 'explored-table' },
          el('thead', null, el('tr', null,
            el('th', { scope: 'col' }, ''),
            inc.decision.options.map((o) => el('th', { scope: 'col' }, o.label)),
          )),
          el('tbody', null, inc.scenarios.map((scn) => el('tr', null,
            el('th', { scope: 'row' }, `시나리오 ${scn.id}`),
            inc.decision.options.map((o) => {
              const key = `${scn.id}|${o.id}`;
              const seen = explored.has(key);
              const active = !progress.compare && progress.scenario === scn.id && progress.option === o.id;
              return el('td', null,
                el('button', {
                  type: 'button',
                  className: `explored-cell${seen ? ' is-seen' : ''}${active ? ' is-active' : ''}`,
                  'data-testid': `explored-cell-${scn.id}-${o.id}`,
                  'data-explored': String(seen),
                  onClick: () => go('outcome', { scenario: scn.id, option: o.id, compare: false, explore: key }),
                }, seen ? outcomeOf(scn.id, o.id).short : '아직 안 봄'),
              );
            }),
          ))),
        ),
      ),
    );
  }

  function wrapup() {
    const w = inc.wrapup;
    if (!wrapupOpen) {
      return el('div', { className: 'exp-next-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          'data-testid': 'finish-btn',
          onClick: (ev) => {
            wrapupOpen = true;
            progress = updateProgress(id, { finishedAt: progress.finishedAt || new Date().toISOString() });
            // Replace only this row so the outcome animations above are not restarted.
            const card = wrapup();
            ev.currentTarget.parentElement.replaceWith(card);
            card.focus();
            card.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          },
        }, '정리하고 마치기'),
      );
    }
    return el('div', { className: 'exp-card wrapup-card', 'data-panel': '', 'data-testid': 'wrapup', tabindex: '-1' },
      el('h3', { className: 'exp-card-title' }, '정리'),
      el('p', { className: 'exp-muted' }, '점수나 정답은 없습니다. 아래 질문에 스스로 말로 답해 보세요.'),
      el('ol', { className: 'wrapup-prompts' }, w.prompts.map((p) => el('li', null, p))),
      el('ul', { className: 'wrapup-notes' }, w.notes.map((t) => el('li', null, t))),
      conceptLinks(),
      el('p', { className: 'exp-muted', 'data-testid': 'finished-note' },
        progress.finishedAt ? `진행 기록: ${new Date(progress.finishedAt).toLocaleString('ko-KR')}에 마침` : ''),
    );
  }

  function renderOutcome() {
    const scenarioId = scenarioById.has(progress.scenario) ? progress.scenario : inc.scenarios[0].id;
    const optionId = optionById.has(progress.option) ? progress.option : inc.decision.options[0].id;
    const scn = scenarioById.get(scenarioId);
    const compare = progress.compare;

    // record what is on screen
    const keys = compare ? inc.scenarios.map((s) => `${s.id}|${optionId}`) : [`${scenarioId}|${optionId}`];
    for (const k of keys) {
      if (!progress.explored.includes(k)) progress = updateProgress(id, { explore: k });
    }

    const controls = el('div', { className: 'exp-card outcome-controls', 'data-panel': '' },
      el('div', { className: 'ctrl-row' },
        el('span', { className: 'ctrl-label', id: 'scn-label' }, '상황'),
        el('div', { className: 'seg', role: 'group', 'aria-labelledby': 'scn-label' },
          inc.scenarios.map((s) => el('button', {
            type: 'button',
            className: `seg-btn${!compare && s.id === scenarioId ? ' is-active' : ''}`,
            'data-testid': `scenario-tab-${s.id}`,
            'aria-pressed': String(!compare && s.id === scenarioId),
            onClick: () => go('outcome', { scenario: s.id, compare: false }),
          }, el('strong', null, `시나리오 ${s.id}`), el('span', null, s.label))),
          el('button', {
            type: 'button',
            className: `seg-btn seg-compare${compare ? ' is-active' : ''}`,
            'data-testid': 'compare-toggle',
            'aria-pressed': String(compare),
            onClick: () => go('outcome', { compare: !compare }),
          }, el('strong', null, '나란히 비교'), el('span', null, '같은 선택지, 두 상황')),
        ),
      ),
      compare ? null : conditionsList(scn),
      el('div', { className: 'ctrl-row' },
        el('span', { className: 'ctrl-label', id: 'opt-label' }, '선택지'),
        el('div', { className: 'opt-tabs', role: 'group', 'aria-labelledby': 'opt-label' },
          inc.decision.options.map((o) => el('button', {
            type: 'button',
            className: `opt-tab${o.id === optionId ? ' is-active' : ''}`,
            'data-testid': `option-tab-${o.id}`,
            'aria-pressed': String(o.id === optionId),
            onClick: () => go('outcome', { option: o.id }),
          }, o.label)),
        ),
      ),
    );

    const panel = el('div', { className: 'exp-card outcome-card', 'data-panel': '' },
      el('h2', { className: 'exp-step-title' },
        compare
          ? `${optionById.get(optionId).label} · ${inc.scenarios.map((x) => `시나리오 ${x.id}`).join('와 ')} 나란히`
          : `${optionById.get(optionId).label} · 시나리오 ${scenarioId}`,
      ),
      compare ? compareOutcome(optionId) : singleOutcome(outcomeOf(scenarioId, optionId)),
    );

    return el('section', { className: 'exp-step-view', 'data-testid': 'outcome-view', 'data-compare': String(compare) },
      controls,
      panel,
      exploredMap(),
      wrapup(),
    );
  }

  // ---------- render ----------

  function render({ scrollTop = false } = {}) {
    cleanupMounted();
    clear(container);
    const views = {
      briefing: renderBriefing,
      metrics: renderMetrics,
      cause: renderCause,
      options: renderOptions,
      outcome: renderOutcome,
    };
    const body = (views[progress.step] || renderBriefing)();
    container.appendChild(el('div', {
      className: 'exp-shell',
      'data-testid': 'incident-view',
      'data-step': progress.step,
    }, topBar(), body));
    if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' });
  }

  render();
  return {
    destroy() {
      cleanupMounted();
    },
  };
}
