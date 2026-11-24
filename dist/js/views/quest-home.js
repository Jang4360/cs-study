/**
 * Quest Home view (#/): experiential incidents + learn-based competency radar.
 * Quest keeps only a progress record (new / in-progress / finished); no score or verdict.
 */
import { loadAllAvailableIncidents, getCompetencyMeta } from '../content.js';
import { loadState, resetState, getQuestStatus, getProgress, getLearnDoneIds, QUEST_STEPS } from '../store.js';
import { computeCompetency } from '../competency.js';
import { navigate } from '../router.js';
import { el, clear, checkIconSvg } from '../ui/dom.js';
import { renderRadar } from '../ui/radar.js';
import { openConfirmSheet } from '../ui/sheet.js';

const STEP_LABELS = {
  briefing: '상황',
  metrics: '지표 읽기',
  cause: '흐름으로 원인',
  options: '해결안',
  outcome: '결과 돌려 보기',
};

export async function renderQuestHome(container, { catalog }) {
  const [incidentsById, compMeta] = await Promise.all([
    loadAllAvailableIncidents(),
    getCompetencyMeta(),
  ]);

  const domainMap = new Map((catalog.domains || []).map((d) => [d.id, d]));

  function render() {
    clear(container);
    const state = loadState();
    const scores = computeCompetency({ learnDone: getLearnDoneIds(state) }, compMeta);

    const hero = el('section', { className: 'quest-hero' },
      el('div', { className: 'quest-hero-copy' },
        el('p', { className: 'quest-season-kicker' }, catalog.quest?.season || '시즌 1'),
        el('h1', { className: 'quest-hero-title' }, '지표를 읽고, 해결안을 직접 돌려 보세요'),
        el('p', { className: 'quest-hero-sub' }, '정답을 맞히는 곳이 아닙니다. 선택지마다 무엇을 얻고 무엇을 내주는지, 상황이 바뀌면 결과가 어떻게 달라지는지 눈으로 확인합니다.'),
      ),
    );

    const stages = (catalog.quest?.stages || []).filter((s) => incidentsById[s.id]);
    const stageNodes = stages.map((stage, idx) => {
      const inc = incidentsById[stage.id];
      const status = getQuestStatus(state, stage.id);
      const prog = getProgress(state, stage.id);
      const num = String(idx + 1).padStart(2, '0');
      const domainId = inc.domains?.primary;
      const domainLabel = domainMap.get(domainId)?.label || domainId || '';
      const total = inc.scenarios.length * inc.decision.options.length;

      const badgeEl = status === 'finished'
        ? el('div', { className: 'stage-circle is-solved', 'aria-hidden': 'true' }, checkIconSvg(22))
        : el('div', { className: 'stage-circle is-current', 'aria-hidden': 'true' },
            el('span', { className: 'stage-circle-num' }, num),
          );

      const statusText = status === 'finished'
        ? '마침'
        : status === 'in-progress'
          ? `진행 중 · ${QUEST_STEPS.indexOf(prog.step) + 1}/${QUEST_STEPS.length} ${STEP_LABELS[prog.step]}`
          : '시작 전';

      return el('li', {
        className: `stage-item stage-status-${status === 'finished' ? 'solved-independent' : 'current'}`,
        'data-testid': `stage-${stage.id}`,
        'data-status': status,
      },
        el('div', { className: 'stage-node-col' }, badgeEl),
        el('div', { className: 'stage-card' },
          el('div', { className: 'stage-card-top' },
            el('span', { className: 'stage-num-tag' }, `STAGE ${num}`),
            domainLabel ? el('span', { className: `domain-chip domain-${domainId}` }, domainLabel) : null,
            el('span', { className: 'board-chip', 'data-testid': `stage-status-${stage.id}` }, statusText),
          ),
          el('h2', { className: 'stage-title' }, inc.title),
          el('p', { className: 'stage-summary' }, inc.summary),
          prog.explored.length
            ? el('p', { className: 'stage-progress-note' }, `돌려 본 갈래 ${prog.explored.length} / ${total}`)
            : null,
          el('div', { className: 'stage-actions' },
            el('button', {
              type: 'button',
              className: `btn ${status === 'finished' ? 'btn-secondary' : 'btn-primary'} stage-start-btn`,
              'data-testid': `stage-start-${stage.id}`,
              onClick: () => navigate(`#/incident/${encodeURIComponent(stage.id)}`),
            }, status === 'new' ? '시작하기' : status === 'in-progress' ? '이어서' : '다시 보기'),
          ),
        ),
      );
    });

    const mapPanel = el('section', { className: 'quest-map-panel', 'data-panel': '', 'aria-label': '사건' },
      el('div', { className: 'section-head-row' },
        el('h2', { className: 'section-heading' }, '사건'),
      ),
      el('ol', { className: 'stage-path' }, stageNodes),
    );

    const radarPanel = el('aside', { className: 'quest-radar-panel', 'data-panel': '', 'aria-label': '나의 역량' },
      el('h2', { className: 'section-heading' }, '분야별 역량'),
      renderRadar({
        scores,
        domains: catalog.domains,
        maxPerDomain: catalog.competency?.maxPerDomain ?? 10,
        ruleText: catalog.competency?.rule || '',
        testId: 'competency-radar',
        includeAxisTestIds: true,
      }),
    );

    const footer = el('div', { className: 'quest-home-footer' },
      el('button', {
        type: 'button',
        className: 'btn btn-ghost-danger',
        'data-testid': 'reset-progress',
        onClick: () => {
          openConfirmSheet({
            title: '학습·사건 기록을 모두 초기화할까요?',
            description: '사건 진행 기록과 학습 완료 표시, 역량 점수가 모두 삭제됩니다.',
            confirmLabel: '모두 초기화',
            cancelLabel: '취소',
            confirmTestId: 'reset-confirm',
            danger: true,
            onConfirm: () => {
              resetState();
              render();
            },
          });
        },
      }, '진행 기록 초기화'),
    );

    container.appendChild(el('div', { className: 'quest-home', 'data-testid': 'quest-home' },
      hero,
      el('div', { className: 'quest-home-grid' }, mapPanel, radarPanel),
      footer,
    ));
  }

  render();
  return { destroy() {} };
}
