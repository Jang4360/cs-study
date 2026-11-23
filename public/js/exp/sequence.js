/**
 * Sequence player for the experiential quest format: a request flow revealed step by step.
 * seq = { t0, lanes: [{ id, label }], steps: [{ t, from, to, kind, label }] }
 * kind: request | response | commit | error | timeout  (from === to renders as a marker on that lane)
 * mountSequence(seq, { testId, autoplay, onEnd }) -> { element, destroy() }
 * Controls are created once and updated in place (keyboard focus is kept while stepping or playing).
 */
import { el, clear } from '../ui/dom.js';

const KIND_LABELS = {
  request: '요청',
  response: '응답',
  commit: '기록',
  error: '실패·거부',
  timeout: '판단',
};

export function formatOffset(ms) {
  if (ms < 60_000) return `+${(ms / 1000).toFixed(3)}초`;
  const totalMin = Math.round(ms / 60_000);
  if (totalMin < 60) return `+${totalMin}분`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `+${h}시간 ${m}분` : `+${h}시간`;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountSequence(seq, { testId = 'seq', autoplay = false, onEnd, stepMs = 650 } = {}) {
  const lanes = seq.lanes || [];
  const laneIndex = new Map(lanes.map((l, i) => [l.id, i]));
  const laneLabel = (id) => lanes.find((l) => l.id === id)?.label || id;
  const steps = seq.steps || [];
  const n = Math.max(1, lanes.length);
  const reduced = prefersReducedMotion();
  const lanePos = (id) => ((laneIndex.get(id) ?? 0) + 0.5) / n * 100;

  let shown = 0; // number of revealed steps
  let timer = null;
  let ended = false;

  const root = el('div', {
    className: 'seq',
    'data-testid': testId,
    style: { '--lane-count': String(n) },
  });

  const playBtn = el('button', {
    type: 'button',
    className: 'seq-btn seq-btn-primary',
    'data-testid': `${testId}-play`,
    onClick: () => play(),
  });
  const nextBtn = el('button', {
    type: 'button',
    className: 'seq-btn',
    'data-testid': `${testId}-next`,
    onClick: () => { stop(); setShown(shown + 1); },
  }, '다음');
  const allBtn = el('button', {
    type: 'button',
    className: 'seq-btn',
    'data-testid': `${testId}-all`,
    onClick: () => { stop(); setShown(steps.length); },
  }, '전체');
  const resetBtn = el('button', {
    type: 'button',
    className: 'seq-btn',
    'data-testid': `${testId}-reset`,
    onClick: () => { stop(); ended = false; setShown(0); },
  }, '처음');
  const count = el('span', { className: 'seq-count', 'data-testid': `${testId}-count` });

  const controls = el('div', { className: 'seq-controls', role: 'group', 'aria-label': '흐름 재생' },
    playBtn, nextBtn, allBtn, resetBtn, count,
  );
  const header = el('div', { className: 'seq-lanes', 'aria-hidden': 'true' },
    el('span', { className: 'seq-time-head' }, seq.t0 ? `기준 ${seq.t0}` : ''),
    el('div', { className: 'seq-lane-heads' },
      lanes.map((l) => el('span', { className: 'seq-lane-head', 'data-lane': l.id }, l.label)),
    ),
  );
  const body = el('ol', { className: 'seq-steps', 'aria-live': 'polite' });
  root.append(controls, header, body);

  function stop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    syncControls();
  }

  // Move focus off a control that is about to become disabled, so keyboard users are not dropped to <body>.
  function keepFocus() {
    const active = document.activeElement;
    if ((active === nextBtn || active === allBtn) && shown >= steps.length) playBtn.focus();
    else if (active === resetBtn && shown === 0) playBtn.focus();
  }

  function syncControls() {
    const playing = timer !== null;
    playBtn.textContent = playing ? '정지' : (shown >= steps.length ? '다시 재생' : '재생');
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-pressed', String(playing));
    nextBtn.disabled = shown >= steps.length;
    allBtn.disabled = shown >= steps.length;
    resetBtn.disabled = shown === 0;
    count.textContent = `${shown} / ${steps.length}`;
  }

  function setShown(next) {
    const prev = shown;
    shown = Math.max(0, Math.min(steps.length, next));
    syncBody(prev);
    keepFocus();
    syncControls();
    if (shown >= steps.length && !ended) {
      ended = true;
      onEnd?.();
    }
  }

  function play() {
    if (timer !== null) {
      stop();
      return;
    }
    if (reduced) {
      setShown(steps.length);
      return;
    }
    if (shown >= steps.length) {
      ended = false;
      setShown(0);
    }
    timer = setInterval(() => {
      setShown(shown + 1);
      if (shown >= steps.length) stop();
    }, stepMs);
    syncControls();
  }

  function buildStep(i, isNew) {
    const s = steps[i];
    const isSelf = s.from === s.to;
    const fromPct = lanePos(s.from);
    const toPct = lanePos(s.to);
    const left = Math.min(fromPct, toPct);
    const width = Math.abs(toPct - fromPct);
    const dir = toPct >= fromPct ? 'right' : 'left';
    const srText = isSelf
      ? `${laneLabel(s.from)}: ${s.label}`
      : `${laneLabel(s.from)} → ${laneLabel(s.to)}: ${s.label}`;

    return el('li', {
      className: `seq-step kind-${s.kind}${isNew ? ' is-new' : ''}`,
      'data-testid': `${testId}-step-${i}`,
      'data-kind': s.kind,
    },
      el('span', { className: 'seq-time' }, formatOffset(s.t)),
      el('div', { className: 'seq-track' },
        el('div', { className: 'seq-rail', 'aria-hidden': 'true' },
          lanes.map(() => el('span', { className: 'seq-lifeline' })),
          isSelf
            ? el('span', { className: `seq-marker kind-${s.kind}`, style: { left: `${fromPct}%` } })
            : el('span', {
                className: `seq-arrow dir-${dir} kind-${s.kind}`,
                style: { left: `${left}%`, width: `${width}%` },
              }, el('span', { className: 'seq-arrow-head' })),
        ),
        el('p', { className: 'seq-label' },
          el('span', { className: `seq-kind kind-${s.kind}` }, KIND_LABELS[s.kind] || s.kind),
          el('span', { className: 'sr-only' }, srText),
          el('span', { 'aria-hidden': 'true' }, s.label),
        ),
      ),
    );
  }

  // Append only newly revealed steps so screen readers announce just the new ones.
  function syncBody(prev) {
    const rendered = body.querySelectorAll('.seq-step').length;
    if (shown < rendered || shown === 0) clear(body);
    if (shown === 0) {
      body.appendChild(el('li', { className: 'seq-empty' }, '재생을 누르면 흐름이 시간 순서대로 펼쳐집니다.'));
      return;
    }
    body.querySelector('.seq-empty')?.remove();
    const start = body.querySelectorAll('.seq-step').length;
    for (let i = start; i < shown; i++) {
      body.appendChild(buildStep(i, i >= prev && !reduced));
    }
  }

  syncBody(0);
  syncControls();
  if (autoplay) {
    if (reduced) setShown(steps.length);
    else play();
  }

  return {
    element: root,
    destroy() {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
  };
}
