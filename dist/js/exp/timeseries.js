/**
 * Explanatory time-series chart for the experiential quest format.
 *
 * chart = { unit, xLabels[], yMin?, yMax?, title?,
 *           series: [{ label, role: 'baseline'|'current'|'alt', values[] }],
 *           thresholds?: [{ value, label }],
 *           story?: [{ caption, marks: [mark] }] }
 * mark  = { type: 'point', series, index, value, label, tone? }
 *       | { type: 'gap', index, from, to, value, label, tone? }      (from/to: series role or a threshold value)
 *       | { type: 'threshold', value, tone? }
 *       | { type: 'span', from, to, label, tone? }                   (index range)
 *
 * mountChart(chart, { testId }) -> { element, destroy() }
 * Playback (docs/intent/ui-calm-explanatory-motion.md): when the card scrolls into view the lines are drawn, then one
 * story step is added every 1.5 s — marks land on the exact data coordinates and the caption under the chart changes.
 * The learner can pause, step once, or replay. Reduced motion: everything is shown at once, captions as a list.
 * The SVG is laid out in real pixels (re-laid out on resize), so marks and data points share one coordinate system.
 * All text comes from the content JSON; this file only adds control labels.
 */
import { el, clear } from '../ui/dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const STEP_MS = 1500;
const DRAW_MS = 900;

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

export function formatNumber(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v ?? '');
  if (Number.isInteger(v)) return v.toLocaleString('ko-KR');
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function computeRange(chart) {
  const all = [];
  for (const s of chart.series || []) all.push(...(s.values || []));
  for (const t of chart.thresholds || []) all.push(t.value);
  const dataMin = all.length ? Math.min(...all) : 0;
  const dataMax = all.length ? Math.max(...all) : 1;
  const yMin = Number.isFinite(chart.yMin) ? chart.yMin : Math.min(0, dataMin);
  let yMax = Number.isFinite(chart.yMax) ? chart.yMax : dataMax * 1.1;
  if (yMax <= yMin) yMax = yMin + 1;
  return { yMin, yMax };
}

/** "Nice" tick values inside [yMin, yMax] (about four intervals). */
function niceTicks(yMin, yMax) {
  const rough = (yMax - yMin) / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= rough) || rough;
  const ticks = [];
  for (let v = Math.ceil(yMin / step - 1e-9) * step; v <= yMax + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6 + 0);
  return ticks;
}

/** requestAnimationFrame tween; returns a cancel function. Calls fn(1) synchronously when ms <= 0. */
function tween(ms, fn, done) {
  if (ms <= 0) {
    fn(1);
    done?.();
    return () => {};
  }
  let raf = 0;
  let cancelled = false;
  const start = performance.now();
  const frame = (now) => {
    if (cancelled) return;
    // rAF timestamps can be slightly earlier than the performance.now() taken at start
    const p = Math.max(0, Math.min(1, (now - start) / ms));
    fn(1 - (1 - p) ** 3);
    if (p < 1) raf = requestAnimationFrame(frame);
    else done?.();
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
  };
}

export function mountChart(chart, { testId = 'chart' } = {}) {
  const xLabels = chart.xLabels || [];
  const n = Math.max(2, xLabels.length);
  const series = chart.series || [];
  const thresholds = chart.thresholds || [];
  const story = Array.isArray(chart.story) && chart.story.length ? chart.story : null;
  const { yMin, yMax } = computeRange(chart);
  const ticks = niceTicks(yMin, yMax);
  const unit = chart.unit || '';
  const reduced = prefersReducedMotion();
  const byRole = new Map(series.map((s) => [s.role, s]));

  // state
  let step = story ? -1 : 0; // index of the last story step shown (-1 = nothing yet)
  let drawn = false; // lines drawn
  let drawing = false; // line reveal in progress
  let destroyed = false;
  let timer = null;
  let started = false;
  let cancels = [];
  let geom = null;
  let observer = null;
  let resizeObs = null;

  // ---------- DOM ----------
  const svg = svgEl('svg', { class: 'ts-svg', role: 'img', 'aria-label': chart.title || '시계열 차트' });
  const canvas = el('div', { className: 'ts-canvas' }, svg);

  const legend = el('ul', { className: 'ts-legend' },
    series.map((s) => el('li', { className: `ts-legend-item role-${s.role || 'current'}` },
      el('span', { className: 'ts-swatch', 'aria-hidden': 'true' }),
      s.label,
    )),
  );

  const captionNum = el('span', { className: 'ts-caption-num', 'data-testid': `${testId}-step` });
  const captionText = el('p', { className: 'ts-caption', 'data-testid': `${testId}-caption`, 'aria-live': 'polite' });
  const captionList = el('ol', { className: 'ts-caption-list', 'data-testid': `${testId}-captions` });
  const captionRow = story
    ? el('div', { className: 'ts-caption-row' }, captionNum, captionText, captionList)
    : null;

  const playBtn = el('button', { type: 'button', className: 'ctl-btn ctl-primary', 'data-testid': `${testId}-play`, onClick: () => togglePlay() });
  const nextBtn = el('button', { type: 'button', className: 'ctl-btn', 'data-testid': `${testId}-next`, onClick: () => { started = true; stop(); showStep(step + 1, true); } }, '한 칸 →');
  const replayBtn = el('button', { type: 'button', className: 'ctl-btn', 'data-testid': `${testId}-replay`, onClick: () => replay() }, '다시 보기');
  const dots = el('span', { className: 'ctl-dots', 'aria-hidden': 'true' },
    (story || []).map(() => el('span', { className: 'ctl-dot' })),
  );
  const controls = story
    ? el('div', { className: 'ctl-row', role: 'group', 'aria-label': '그래프 설명 재생' }, playBtn, nextBtn, replayBtn, dots)
    : null;

  const table = el('details', { className: 'ts-table-wrap' },
    el('summary', null, '수치 표로 보기'),
    el('div', { className: 'ts-table-scroll' },
      el('table', { className: 'ts-table', 'data-testid': `${testId}-table` },
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, unit ? `구간 (${unit})` : '구간'),
          xLabels.map((x) => el('th', { scope: 'col' }, x)),
        )),
        el('tbody', null, series.map((s) => el('tr', null,
          el('th', { scope: 'row' }, s.label),
          (s.values || []).map((v) => el('td', null, formatNumber(v))),
        ))),
      ),
    ),
  );

  const root = el('figure', { className: 'ts-chart', 'data-testid': testId },
    chart.title ? el('figcaption', { className: 'ts-title' }, chart.title) : null,
    legend,
    canvas,
    captionRow,
    controls,
    table,
  );

  // ---------- geometry ----------
  function layout() {
    const W = Math.max(240, Math.round(canvas.clientWidth || 600));
    const H = W < 480 ? 230 : 290;
    const labelChars = Math.max(...ticks.map((t) => formatNumber(t).length));
    const padL = 14 + labelChars * 7.4;
    const pad = { l: padL, r: 18, t: 26, b: 30 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const x = (i) => pad.l + (pw * i) / (n - 1);
    const y = (v) => pad.t + (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * ph;
    return { W, H, pad, pw, ph, x, y };
  }

  const toneClass = (mk) => `tone-${mk.tone || (mk.type === 'threshold' ? 'neutral' : 'data')}`;
  const valueOf = (end, i) => (typeof end === 'number' ? end : byRole.get(end)?.values?.[i]);

  // label boxes already placed in the current render (for collision avoidance)
  let placed = [];

  /**
   * Place a text label at the first candidate position that stays inside the chart and does not overlap a label
   * already placed. candidates: [{ x, y, anchor }]. Uses the real rendered text box (getBBox).
   */
  function placeLabel(g, text, candidates, cls = 'ts-mark-label') {
    const { W, H } = geom;
    const node = svgEl('text', { class: cls }, text);
    g.appendChild(node);
    let fallback = null;
    for (const c of candidates) {
      node.setAttribute('x', c.x.toFixed(2));
      node.setAttribute('y', c.y.toFixed(2));
      node.setAttribute('text-anchor', c.anchor);
      let box;
      try { box = node.getBBox(); } catch { box = null; }
      if (!box || !box.width) return node; // not laid out yet (detached): keep the first candidate
      const inside = box.x >= 2 && box.x + box.width <= W - 2 && box.y >= 0 && box.y + box.height <= H;
      const free = !placed.some((p) => box.x < p.x + p.width + 4 && box.x + box.width + 4 > p.x && box.y < p.y + p.height && box.y + box.height > p.y);
      if (inside && !fallback) fallback = { c, box };
      if (inside && free) {
        placed.push(box);
        return node;
      }
    }
    const use = fallback || { c: candidates[0] };
    node.setAttribute('x', use.c.x.toFixed(2));
    node.setAttribute('y', use.c.y.toFixed(2));
    node.setAttribute('text-anchor', use.c.anchor);
    if (use.box) placed.push(use.box);
    return node;
  }

  /** Candidates around a point: above, below, left, right (each also nudged toward the inside). */
  function around(x, y) {
    const { W, pad } = geom;
    const nearRight = x > W - pad.r - 60;
    const nearLeft = x < pad.l + 60;
    const mid = nearRight ? 'end' : nearLeft ? 'start' : 'middle';
    return [
      { x, y: y - 12, anchor: mid },
      { x, y: y + 20, anchor: mid },
      { x: x - 10, y: y + 4, anchor: 'end' },
      { x: x + 10, y: y + 4, anchor: 'start' },
      { x, y: y - 28, anchor: mid },
      { x, y: y + 36, anchor: mid },
    ];
  }

  function drawStatic() {
    geom = layout();
    const { W, H, pad, pw, ph, x, y } = geom;
    clear(svg);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const defs = svgEl('defs');
    const clipId = `clip-${testId}-${Math.random().toString(36).slice(2, 8)}`;
    const clip = svgEl('clipPath', { id: clipId });
    const clipRect = svgEl('rect', { x: 0, y: 0, width: drawn ? W : 0, height: H, class: 'ts-reveal' });
    clip.appendChild(clipRect);
    defs.appendChild(clip);
    svg.appendChild(defs);

    // plot area (also the reference box for coordinate tests)
    svg.appendChild(svgEl('rect', {
      x: pad.l, y: pad.t, width: pw, height: ph, class: 'ts-plot-area',
      'data-ymin': yMin, 'data-ymax': yMax, 'data-n': n,
    }));

    const grid = svgEl('g', { class: 'ts-grid' });
    for (const t of ticks) {
      grid.appendChild(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(t), y2: y(t) }));
      grid.appendChild(svgEl('text', { x: pad.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'ts-tick' }, formatNumber(t)));
    }
    const every = Math.ceil(n / (W < 480 ? 4 : 7));
    xLabels.forEach((lab, i) => {
      if (i % every !== 0) return;
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      grid.appendChild(svgEl('text', { x: x(i), y: H - 8, 'text-anchor': anchor, class: 'ts-tick' }, lab));
    });
    if (unit) grid.appendChild(svgEl('text', { x: pad.l - 8, y: 12, 'text-anchor': 'end', class: 'ts-tick ts-unit' }, unit));
    svg.appendChild(grid);

    svg.appendChild(svgEl('g', { class: 'ts-layer-spans' }));

    // thresholds without a story are always visible
    if (!story) {
      const tg = svgEl('g', { class: 'ts-layer-thresholds' });
      for (const t of thresholds) {
        tg.appendChild(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(t.value), y2: y(t.value), class: 'ts-threshold' }));
        const lab = svgEl('text', { x: W - pad.r, y: y(t.value) - 6, 'text-anchor': 'end', class: 'ts-threshold-label' }, t.label);
        tg.appendChild(lab);
      }
      svg.appendChild(tg);
    }

    const lines = svgEl('g', { class: 'ts-layer-lines', 'clip-path': `url(#${clipId})` });
    const order = ['baseline', 'alt', 'current'];
    for (const s of [...series].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))) {
      lines.appendChild(svgEl('polyline', {
        points: (s.values || []).map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' '),
        class: `ts-line role-${s.role || 'current'}`,
        'data-role': s.role,
        fill: 'none',
      }));
    }
    svg.appendChild(lines);
    svg.appendChild(svgEl('g', { class: 'ts-layer-marks' }));
    return clipRect;
  }

  function buildMark(mk, k, animate) {
    const { W, pad, ph, x, y } = geom;
    const g = svgEl('g', { class: `ts-mark ${toneClass(mk)}`, 'data-mark': mk.type, 'data-step': k });
    if (mk.type !== 'span') svg.querySelector('.ts-layer-marks').appendChild(g); // spans sit behind the lines
    const anims = [];
    if (mk.type === 'point') {
      const v = byRole.get(mk.series)?.values?.[mk.index];
      const cx = x(mk.index);
      const cy = y(v);
      const c = svgEl('circle', { cx: cx.toFixed(2), cy: cy.toFixed(2), r: 5, class: 'ts-mark-dot', 'data-series': mk.series, 'data-index': mk.index });
      const halo = svgEl('circle', { cx: cx.toFixed(2), cy: cy.toFixed(2), r: 5, class: 'ts-mark-halo' });
      g.append(halo, c);
      placeLabel(g, mk.label, around(cx, cy));
      if (animate) anims.push((p) => halo.setAttribute('r', (5 + 9 * p).toFixed(2)), (p) => halo.style.setProperty('opacity', String(0.35 * (1 - p))));
      else halo.style.setProperty('opacity', '0');
    } else if (mk.type === 'gap') {
      const a = valueOf(mk.from, mk.index);
      const b = valueOf(mk.to, mk.index);
      const gx = x(mk.index);
      const y1 = y(a);
      const y2 = y(b);
      const line = svgEl('line', { x1: gx, x2: gx, y1, y2: animate ? y1 : y2, class: 'ts-mark-gap', 'data-index': mk.index, 'data-from': String(mk.from), 'data-to': String(mk.to) });
      const capA = svgEl('line', { x1: gx - 5, x2: gx + 5, y1, y2: y1, class: 'ts-mark-cap' });
      const capB = svgEl('line', { x1: gx - 5, x2: gx + 5, y1: y2, y2, class: 'ts-mark-cap' });
      g.append(line, capA, capB);
      const my = (y1 + y2) / 2 + 4;
      const side = gx < W - pad.r - 90
        ? [{ x: gx + 9, y: my, anchor: 'start' }, { x: gx - 9, y: my, anchor: 'end' }]
        : [{ x: gx - 9, y: my, anchor: 'end' }, { x: gx + 9, y: my, anchor: 'start' }];
      placeLabel(g, mk.label, [...side, ...side.map((c) => ({ ...c, y: c.y + 18 })), ...side.map((c) => ({ ...c, y: c.y - 18 }))]);
      if (animate) anims.push((p) => line.setAttribute('y2', (y1 + (y2 - y1) * p).toFixed(2)));
    } else if (mk.type === 'threshold') {
      const t = thresholds.find((th) => Math.abs(th.value - mk.value) < 1e-9);
      const ty = y(mk.value);
      const line = svgEl('line', { x1: pad.l, x2: animate ? pad.l : W - pad.r, y1: ty, y2: ty, class: 'ts-mark-threshold', 'data-value': mk.value });
      g.appendChild(line);
      if (t) {
        placeLabel(g, t.label, [
          { x: W - pad.r, y: ty - 7, anchor: 'end' }, { x: W - pad.r, y: ty + 16, anchor: 'end' },
          { x: pad.l + 4, y: ty - 7, anchor: 'start' }, { x: pad.l + 4, y: ty + 16, anchor: 'start' },
        ]);
      }
      if (animate) anims.push((p) => line.setAttribute('x2', (pad.l + (W - pad.r - pad.l) * p).toFixed(2)));
    } else if (mk.type === 'span') {
      const x1 = x(mk.from);
      const x2 = x(mk.to);
      const w = Math.max(2, x2 - x1);
      svg.querySelector('.ts-layer-spans').appendChild(g);
      const rect = svgEl('rect', { x: x1, y: pad.t, width: animate ? 0 : w, height: ph, class: 'ts-mark-span', 'data-from': mk.from, 'data-to': mk.to });
      g.appendChild(rect);
      const sx = (x1 + x2) / 2;
      placeLabel(g, mk.label, [{ x: sx, y: pad.t - 6, anchor: 'middle' }, { x: x1 + 4, y: pad.t - 6, anchor: 'start' }, { x: x2 - 4, y: pad.t - 6, anchor: 'end' }, { x: sx, y: pad.t + 14, anchor: 'middle' }]);
      if (animate) anims.push((p) => rect.setAttribute('width', (w * p).toFixed(2)));
    }
    if (animate) {
      g.style.setProperty('opacity', '0');
      cancels.push(tween(420, (p) => {
        g.style.setProperty('opacity', String(Math.min(1, p * 1.6)));
        for (const f of anims) f(p);
      }));
    }
  }

  function renderMarks(upTo, animateStep) {
    for (const node of svg.querySelectorAll('.ts-mark')) node.remove();
    placed = [];
    if (!story) return;
    for (let k = 0; k <= upTo; k++) {
      for (const mk of story[k].marks || []) buildMark(mk, k, k === animateStep);
    }
  }

  function syncCaption() {
    if (!story) return;
    const shownAll = reduced && step === story.length - 1 && !started;
    captionList.hidden = !shownAll;
    captionText.hidden = shownAll;
    captionNum.hidden = shownAll;
    if (shownAll) {
      clear(captionList);
      story.forEach((st) => captionList.appendChild(el('li', null, st.caption)));
    } else if (step >= 0) {
      captionNum.textContent = `${step + 1} / ${story.length}`;
      if (captionText.textContent !== story[step].caption) {
        captionText.textContent = story[step].caption;
        captionText.style.animation = 'none';
        void captionText.offsetWidth; // restart the fade for the new caption
        captionText.style.animation = '';
      }
    } else {
      captionNum.textContent = `0 / ${story.length}`;
      captionText.textContent = '';
    }
    [...dots.children].forEach((d, i) => d.classList.toggle('is-on', i <= step));
    root.dataset.step = String(step);
  }

  function syncControls() {
    if (!story) return;
    const playing = timer !== null;
    playBtn.textContent = playing ? '❚❚ 멈춤' : '▶ 재생';
    playBtn.setAttribute('aria-pressed', String(playing));
    playBtn.disabled = !playing && step >= story.length - 1 && drawn;
    nextBtn.disabled = step >= story.length - 1 && drawn;
    // keep keyboard focus on a usable control
    const active = document.activeElement;
    if ((active === nextBtn && nextBtn.disabled) || (active === playBtn && playBtn.disabled)) replayBtn.focus();
  }

  function drawLines(animate, then) {
    const clipRect = svg.querySelector('.ts-reveal');
    const { W, pad } = geom;
    drawing = true;
    cancels.push(tween(animate ? DRAW_MS : 0, (p) => clipRect.setAttribute('width', (p >= 1 ? W : pad.l + (W - pad.l) * p).toFixed(2)), () => {
      drawing = false;
      drawn = true;
      then?.();
    }));
  }

  /** Show story step k (clamped). animate: run the entrance of the new marks. */
  function showStep(k, animate) {
    if (!story) return;
    if (!drawn) {
      for (const c of cancels) c();
      cancels = [];
      drawing = false;
      drawLines(false);
    }
    const next = Math.max(0, Math.min(story.length - 1, k));
    const isNew = next !== step;
    step = next;
    renderMarks(step, isNew && animate && !reduced ? step : -1);
    syncCaption();
    syncControls();
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    syncControls();
  }

  function startTimer() {
    timer = setInterval(() => {
      if (step >= story.length - 1) {
        stop();
        return;
      }
      showStep(step + 1, true);
      if (step >= story.length - 1) stop();
    }, STEP_MS);
    syncControls();
  }

  function play() {
    started = true;
    if (!story) {
      drawLines(!reduced);
      return;
    }
    if (!drawn) {
      // draw the lines, show the first step as soon as they are drawn, then one step every 1.5 s
      timer = -1; // "playing" while drawing
      syncControls();
      drawLines(!reduced, () => {
        if (timer === null) return; // paused while drawing
        timer = null;
        showStep(0, true);
        if (step < story.length - 1) startTimer();
        else syncControls();
      });
      return;
    }
    if (step >= story.length - 1) return;
    startTimer();
  }

  function togglePlay() {
    if (timer !== null) {
      if (timer === -1) {
        // pause during the line draw: finish drawing, keep step 0
        timer = null;
        showStep(0, false);
        return;
      }
      stop();
    } else {
      play();
    }
  }

  function replay() {
    stop();
    if (reduced) {
      // reduced motion: no timed playback, back to the complete picture
      for (const c of cancels) c();
      cancels = [];
      drawn = true;
      drawStatic();
      if (story) {
        step = story.length - 1;
        started = false;
        renderMarks(step, -1);
      }
      syncCaption();
      syncControls();
      return;
    }
    for (const c of cancels) c();
    cancels = [];
    drawn = false;
    step = story ? -1 : 0;
    drawStatic();
    syncCaption();
    play();
  }

  // ---------- mount ----------
  drawStatic();
  if (reduced) {
    // reduced motion: final state at once, all captions listed
    drawn = true;
    drawStatic();
    if (story) {
      step = story.length - 1;
      renderMarks(step, -1);
    }
  }
  syncCaption();
  syncControls();

  // first layout happens once the figure is in the document and has a width
  if (typeof ResizeObserver === 'function') {
    let lastW = 0;
    resizeObs = new ResizeObserver(() => {
      const w = Math.round(canvas.clientWidth);
      if (!w || w === lastW) return;
      lastW = w;
      for (const c of cancels) c();
      cancels = [];
      // a line reveal cut short by the re-layout counts as finished (otherwise the lines would stay clipped)
      const wasDrawing = drawing;
      drawing = false;
      if (wasDrawing) drawn = true;
      const wasWaiting = timer === -1;
      drawStatic();
      if (drawn) {
        if (wasWaiting) {
          timer = null;
          if (story) {
            step = Math.max(step, 0);
            startTimer();
          }
        }
      }
      if (story && step >= 0) renderMarks(step, -1);
      syncCaption();
      syncControls();
    });
    resizeObs.observe(canvas);
  }

  if (!reduced) {
    const begin = () => {
      if (started || destroyed) return;
      play();
    };
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          observer = null;
          begin();
        }
      }, { threshold: 0.45 });
      observer.observe(canvas);
    } else {
      queueMicrotask(begin);
    }
  }

  return {
    element: root,
    destroy() {
      destroyed = true;
      if (timer !== null && timer !== -1) clearInterval(timer);
      timer = null;
      for (const c of cancels) c();
      cancels = [];
      observer?.disconnect();
      resizeObs?.disconnect();
    },
  };
}
