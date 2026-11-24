/**
 * Sequence diagram for the experiential quest format (docs/intent/ui-calm-explanatory-motion.md).
 *
 * seq = { t0, lanes: [{ id, label }], steps: [{ t, from, to, kind, label }],
 *         parties?: { left: { label, lanes: [ids] }, right: { label, lanes: [ids] } } }
 * kind: request | response | commit | error | timeout
 *
 * Two vertical lifelines: left = the side that sends the request, right = the side that answers.
 * A step between the two sides is an arrow with its label; a step inside one side (DB commit, a slow
 * notification call, a timeout decision) is a note next to that side's lifeline.
 * Without `parties`, the first lane is the left side and every other lane the right side.
 *
 * Playback: starts when the card scrolls into view, one item every 1.5 s. Pause, step once, replay.
 * The card scrolls inside itself and follows the newest item unless the learner scrolled up to read.
 * Reduced motion: every item is shown at once.
 *
 * mountSequence(seq, { testId, onEnd }) -> { element, destroy() }
 */
import { el, clear } from '../ui/dom.js';
import { STEP_MS, prefersReducedMotion } from './timeseries.js';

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

export function mountSequence(seq, { testId = 'seq', onEnd, stepMs = STEP_MS } = {}) {
  const lanes = seq.lanes || [];
  const laneLabel = (id) => lanes.find((l) => l.id === id)?.label || id;
  const steps = seq.steps || [];
  const parties = seq.parties || {
    left: { label: laneLabel(lanes[0]?.id), lanes: [lanes[0]?.id] },
    right: { label: lanes.slice(1).map((l) => l.label).join(' · '), lanes: lanes.slice(1).map((l) => l.id) },
  };
  const sideOf = (id) => (parties.left.lanes.includes(id) ? 'left' : 'right');
  const reduced = prefersReducedMotion();

  let shown = 0;
  let timer = null;
  let ended = false;
  let started = false;
  let follow = true;
  let autoScrolling = false;
  let autoScrollTimer = null;
  let observer = null;
  let destroyed = false;

  // ---------- DOM ----------
  const heads = el('div', { className: 'seq-heads', 'aria-hidden': 'true' },
    el('span', { className: 'seq-head is-left' }, parties.left.label),
    el('span', { className: 'seq-head is-right' }, parties.right.label),
  );
  const list = el('ol', { className: 'seq-items', 'aria-live': 'polite' });
  const stage = el('div', { className: 'seq-stage' },
    el('span', { className: 'seq-lifeline is-left', 'aria-hidden': 'true' }),
    el('span', { className: 'seq-lifeline is-right', 'aria-hidden': 'true' }),
    list,
  );
  const scroller = el('div', {
    className: 'seq-scroll',
    'data-testid': `${testId}-scroll`,
    tabindex: '0',
    role: 'region',
    'aria-label': `흐름: ${parties.left.label} ↔ ${parties.right.label} (위로 스크롤하면 지난 항목)`,
  }, heads, stage);

  const playBtn = el('button', { type: 'button', className: 'ctl-btn ctl-primary', 'data-testid': `${testId}-play`, onClick: () => togglePlay() });
  const nextBtn = el('button', { type: 'button', className: 'ctl-btn', 'data-testid': `${testId}-next`, onClick: () => { started = true; stop(); follow = true; setShown(shown + 1); } }, '한 칸 →');
  const replayBtn = el('button', { type: 'button', className: 'ctl-btn', 'data-testid': `${testId}-replay`, onClick: () => replay() }, '다시 보기');
  const count = el('span', { className: 'ctl-count', 'data-testid': `${testId}-count` });
  const controls = el('div', { className: 'ctl-row', role: 'group', 'aria-label': '흐름 재생' }, playBtn, nextBtn, replayBtn, count);

  const root = el('div', { className: 'seq', 'data-testid': testId }, scroller, controls);

  // ---------- scrolling ----------
  scroller.addEventListener('scroll', () => {
    if (autoScrolling) return;
    follow = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 32;
  }, { passive: true });
  scroller.addEventListener('scrollend', () => { autoScrolling = false; });
  // a wheel, touch or key from the learner wins over an auto-scroll still in flight
  const userIntent = () => { autoScrolling = false; clearTimeout(autoScrollTimer); };
  for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) scroller.addEventListener(ev, userIntent, { passive: true });

  function scrollToItem(item) {
    if (!follow || !item) return;
    const delta = item.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 16;
    if (delta <= 0) return; // already visible
    const target = Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop + delta);
    if (Math.abs(target - scroller.scrollTop) < 2) return;
    autoScrolling = true;
    clearTimeout(autoScrollTimer);
    autoScrollTimer = setTimeout(() => { autoScrolling = false; }, 700);
    scroller.scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
  }

  // ---------- items ----------
  function buildItem(i, isNew) {
    const s = steps[i];
    const fromSide = sideOf(s.from);
    const toSide = sideOf(s.to);
    const time = el('span', { className: 'seq-time' }, formatOffset(s.t));
    const kindTag = el('span', { className: 'seq-kind' }, KIND_LABELS[s.kind] || s.kind);
    const base = {
      'data-testid': `${testId}-step-${i}`,
      'data-kind': s.kind,
      'data-t': String(s.t),
    };
    if (fromSide !== toSide) {
      const dir = fromSide === 'left' ? 'right' : 'left';
      return el('li', { ...base, className: `seq-item is-arrow dir-${dir} kind-${s.kind}${isNew ? ' is-new' : ''}`, 'data-shape': 'arrow' },
        el('div', { className: 'seq-arrow-zone' },
          el('p', { className: 'seq-label' },
            time, kindTag,
            el('span', { className: 'sr-only' }, `${laneLabel(s.from)}에서 ${laneLabel(s.to)}로: `),
            el('span', { className: 'seq-text' }, s.label),
          ),
          el('span', { className: 'seq-arrow', 'aria-hidden': 'true' }, el('span', { className: 'seq-arrow-head' })),
        ),
      );
    }
    const who = s.from === s.to ? laneLabel(s.from) : `${laneLabel(s.from)} → ${laneLabel(s.to)}`;
    return el('li', { ...base, className: `seq-item is-note side-${fromSide} kind-${s.kind}${isNew ? ' is-new' : ''}`, 'data-shape': 'note' },
      el('div', { className: 'seq-note' },
        el('p', { className: 'seq-note-head' }, time, kindTag, el('span', { className: 'seq-who' }, who)),
        el('p', { className: 'seq-text' }, s.label),
      ),
    );
  }

  function syncList(prev) {
    const rendered = list.children.length;
    if (shown === 0) {
      clear(list);
      list.appendChild(el('li', { className: 'seq-empty' }, started ? '' : '화면에 들어오면 흐름이 하나씩 펼쳐집니다.'));
      return;
    }
    if (shown < rendered || list.querySelector('.seq-empty')) clear(list);
    let last = null;
    for (let i = list.children.length; i < shown; i++) {
      last = buildItem(i, i >= prev && !reduced);
      last.dataset.shownAt = String(Math.round(performance.now()));
      list.appendChild(last);
    }
    for (const li of list.children) li.classList.toggle('is-latest', li === list.lastElementChild);
    if (last) scrollToItem(last);
  }

  function syncControls() {
    const playing = timer !== null;
    playBtn.textContent = playing ? '❚❚ 멈춤' : '▶ 재생';
    playBtn.setAttribute('aria-pressed', String(playing));
    playBtn.disabled = !playing && shown >= steps.length;
    nextBtn.disabled = shown >= steps.length;
    replayBtn.disabled = shown === 0 && !playing;
    count.textContent = `${shown} / ${steps.length}`;
    root.dataset.shown = String(shown);
    const active = document.activeElement;
    if ((active === nextBtn || active === playBtn) && active.disabled) replayBtn.focus();
  }

  function setShown(next) {
    const prev = shown;
    shown = Math.max(0, Math.min(steps.length, next));
    syncList(prev);
    syncControls();
    if (shown >= steps.length && !ended) {
      ended = true;
      onEnd?.();
    }
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    syncControls();
  }

  function play() {
    started = true;
    if (shown >= steps.length) return;
    if (reduced) {
      setShown(steps.length);
      return;
    }
    follow = true;
    setShown(shown + 1);
    if (shown >= steps.length) return;
    timer = setInterval(() => {
      setShown(shown + 1);
      if (shown >= steps.length) stop();
    }, stepMs);
    syncControls();
  }

  function togglePlay() {
    if (timer !== null) stop();
    else play();
  }

  function replay() {
    stop();
    ended = false;
    follow = true;
    shown = 0;
    clear(list);
    scroller.scrollTop = 0;
    follow = true;
    play();
  }

  // ---------- mount ----------
  if (reduced) {
    started = true;
    setShown(steps.length);
  } else {
    syncList(0);
    syncControls();
    const begin = () => {
      if (!started && !destroyed) play();
    };
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          observer = null;
          begin();
        }
      }, { threshold: 0.4 });
      observer.observe(scroller);
    } else {
      queueMicrotask(begin);
    }
  }

  return {
    element: root,
    destroy() {
      destroyed = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      clearTimeout(autoScrollTimer);
      observer?.disconnect();
    },
  };
}
