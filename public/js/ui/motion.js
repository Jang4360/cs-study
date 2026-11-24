/**
 * Calm screen motion: when a screen (route or quest step) changes, its blocks fade in with a short stagger.
 * When only part of a screen changes (the metric on screen, the shown result), only that part fades in.
 * No pointer effects, no blur, no glow. Does nothing when the user prefers reduced motion. No content text here.
 * The explanatory animations of charts and sequences live in js/exp/ and are not driven from here.
 */

// Blocks that enter with a stagger when a screen changes.
const ENTER = [
  '.quest-hero', '.quest-map-panel', '.quest-radar-panel',
  '.exp-topbar', '.exp-intro', '.exp-card', '.exp-takeaway', '.pager',
  '.learn-header', '.learn-cat-card', '.learn-radar-box', '.topic-card',
  '.category-header', '.topic-hero', '.topic-definition', '.topic-section',
].join(',');

// Blocks that re-enter when only the shown result changes (scenario/option switch).
const RESULT = '.outcome-headline, .stat-tile, .tradeoff-col, .outcome-fits';

const KEYFRAMES = [
  { opacity: 0, transform: 'translateY(8px)' },
  { opacity: 1, transform: 'none' },
];
const TIMING = { duration: 420, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'backwards' };
const STEP_MS = 40;

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function play(nodes) {
  nodes.forEach((node, i) => {
    if (typeof node.animate !== 'function') return;
    node.animate(KEYFRAMES, { ...TIMING, delay: Math.min(i, 10) * STEP_MS });
  });
}

function viewKey() {
  const pill = document.querySelector('.exp-step-pill.is-active');
  return `${window.location.hash}|${pill ? pill.dataset.testid : ''}`;
}

export function startMotion(root) {
  if (!root || prefersReducedMotion() || typeof MutationObserver !== 'function') return;

  let lastKey = null;
  let lastResult = null;
  let lastMetric = null;
  let queued = false;
  const resultKey = () => root.querySelector('.outcome-headline')?.textContent || '';
  const metricKey = () => root.querySelector('[data-testid="metrics-view"]')?.dataset.metric || '';

  function onChange() {
    queued = false;
    const key = viewKey();
    if (key !== lastKey) {
      lastKey = key;
      lastResult = resultKey();
      lastMetric = metricKey();
      play([...root.querySelectorAll(ENTER)]);
    } else if (metricKey() !== lastMetric) {
      lastMetric = metricKey();
      play([...root.querySelectorAll('.metric-slot > *')]);
    } else if (resultKey() !== lastResult) {
      lastResult = resultKey();
      play([...root.querySelectorAll(RESULT)]);
    }
  }

  new MutationObserver((records) => {
    // charts and sequences mutate on every playback tick; ignore them
    if (records.every((r) => r.target.closest?.('.seq, .ts-chart'))) return;
    if (queued) return;
    queued = true;
    requestAnimationFrame(onChange);
  }).observe(root, { childList: true, subtree: true });
}
