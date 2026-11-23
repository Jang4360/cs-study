/**
 * Time-series chart for the experiential quest format.
 * chart = { unit, xLabels[], yMin?, yMax?, series: [{ label, role: 'baseline'|'current'|'alt', values[] }],
 *           thresholds?: [{ value, label }], title? }
 * Lines are drawn in a stretchable SVG (non-scaling strokes); labels, points and threshold captions are HTML,
 * so text stays legible at any width. A data table is included for exact values and screen readers.
 */
import { el } from '../ui/dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export function formatNumber(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v ?? '');
  if (Number.isInteger(v)) return v.toLocaleString('ko-KR');
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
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

/**
 * @returns {HTMLElement} figure
 */
export function renderTimeseries(chart, { testId, animate = true } = {}) {
  const xLabels = chart.xLabels || [];
  const n = Math.max(1, xLabels.length);
  const { yMin, yMax } = computeRange(chart);
  const xPct = (i) => ((i + 0.5) / n) * 100;
  const yPct = (v) => (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * 100;
  const unit = chart.unit ? ` ${chart.unit}` : '';

  const svg = svgEl('svg', {
    class: 'ts-lines',
    viewBox: '0 0 100 100',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  for (const frac of [0, 0.5, 1]) {
    svg.appendChild(svgEl('line', {
      x1: 0, x2: 100, y1: frac * 100, y2: frac * 100,
      class: 'ts-grid', 'vector-effect': 'non-scaling-stroke',
    }));
  }
  for (const t of chart.thresholds || []) {
    const y = yPct(t.value);
    svg.appendChild(svgEl('line', {
      x1: 0, x2: 100, y1: y, y2: y,
      class: 'ts-threshold', 'vector-effect': 'non-scaling-stroke',
    }));
  }

  // Baseline is static; current/alt lines live in their own overlay <svg> so the reveal animation clips an
  // HTML box (clip-path on an SVG shape would use its fill-box, which is 0px tall for a flat line).
  const overlay = svgEl('svg', {
    class: `ts-lines ts-overlay${animate ? ' is-animated' : ''}`,
    viewBox: '0 0 100 100',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const dots = [];
  const polyline = (s) => svgEl('polyline', {
    points: (s.values || []).map((v, i) => `${xPct(i).toFixed(3)},${yPct(v).toFixed(3)}`).join(' '),
    class: `ts-line role-${s.role || 'current'}`,
    'vector-effect': 'non-scaling-stroke',
    fill: 'none',
  });
  const nonBase = (chart.series || []).filter((s) => s.role !== 'baseline');
  nonBase.forEach((s, si) => {
    overlay.appendChild(polyline(s));
    (s.values || []).forEach((v, i) => {
      const dot = el('span', {
        className: `ts-dot role-${s.role || 'current'}${animate ? ' is-animated' : ''}`,
        style: { left: `${xPct(i)}%`, top: `${yPct(v)}%` },
        title: `${s.label} · ${xLabels[i] ?? ''} · ${formatNumber(v)}${unit}`,
      });
      dot.style.setProperty('--ts-delay', `${300 + si * 120 + i * 60}ms`);
      dots.push(dot);
    });
  });
  // Baseline drawn on top (dashed) so it stays visible when another series has the same values.
  const baseLayer = svgEl('svg', {
    class: 'ts-lines',
    viewBox: '0 0 100 100',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  for (const s of (chart.series || []).filter((x) => x.role === 'baseline')) baseLayer.appendChild(polyline(s));

  const thresholdLabels = (chart.thresholds || []).map((t) => el('span', {
    className: 'ts-threshold-label',
    style: { top: `${yPct(t.value)}%` },
  }, t.label));

  const yAxis = el('div', { className: 'ts-yaxis', 'aria-hidden': 'true' },
    el('span', null, formatNumber(yMax)),
    el('span', null, formatNumber(Math.round(((yMin + yMax) / 2) * 100) / 100)),
    el('span', null, formatNumber(yMin)),
  );

  const plot = el('div', { className: 'ts-plot' }, svg, overlay, baseLayer, ...dots, ...thresholdLabels);

  const xAxis = el('div', { className: 'ts-xaxis', 'aria-hidden': 'true' },
    xLabels.map((x, i) => el('span', null, xLabels.length > 7 && i % Math.ceil(xLabels.length / 7) !== 0 ? '' : x)),
  );

  const legend = el('ul', { className: 'ts-legend' },
    (chart.series || []).map((s) => el('li', { className: `ts-legend-item role-${s.role || 'current'}` },
      el('span', { className: 'ts-swatch', 'aria-hidden': 'true' }),
      s.label,
    )),
    (chart.thresholds || []).length
      ? el('li', { className: 'ts-legend-item role-threshold' },
          el('span', { className: 'ts-swatch', 'aria-hidden': 'true' }),
          '기준선',
        )
      : null,
  );

  const table = el('details', { className: 'ts-table-wrap' },
    el('summary', null, '수치 표로 보기'),
    el('div', { className: 'ts-table-scroll' },
      el('table', { className: 'ts-table', 'data-testid': testId ? `${testId}-table` : null },
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, chart.unit ? `구간 (${chart.unit})` : '구간'),
          xLabels.map((x) => el('th', { scope: 'col' }, x)),
        )),
        el('tbody', null, (chart.series || []).map((s) => el('tr', null,
          el('th', { scope: 'row' }, s.label),
          (s.values || []).map((v) => el('td', null, formatNumber(v))),
        ))),
      ),
    ),
  );

  return el('figure', {
    className: 'ts-chart',
    'data-testid': testId || null,
    role: 'group',
    'aria-label': chart.title || '시계열 차트',
  },
    chart.title ? el('figcaption', { className: 'ts-title' }, chart.title) : null,
    el('div', { className: 'ts-body' }, yAxis, el('div', { className: 'ts-main' }, plot, xAxis)),
    legend,
    table,
  );
}
