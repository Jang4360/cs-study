// Acceptance tests owned by Claude. NEON must not edit this file.
// v0.4 contract — experiential quest (docs/intent/quest-experiential-format.md, docs/spec/experience-format.md)
// v0.5 — calm theme + explanatory motion (docs/intent/ui-calm-explanatory-motion.md): tests B, C, D, H and J–M
// Run: timeout 600 npx playwright test -c tests/acceptance/playwright.config.cjs --reporter=line
const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const T = (page, id) => page.getByTestId(id);
const INC = JSON.parse(fs.readFileSync(path.join(__dirname, '../../content/incidents/inc-002.json'), 'utf8'));
const outcomeOf = (s, o) => INC.outcomes.find((x) => x.scenario === s && x.option === o);
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('ko-KR') : v);

async function fresh(page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/#/');
  await expect(T(page, 'quest-home')).toBeVisible();
}

async function toOptions(page) {
  await T(page, 'stage-start-inc-002').click();
  await expect(T(page, 'briefing-view')).toBeVisible();
  await T(page, 'go-metrics').click();
  await T(page, 'go-cause').click();
  await T(page, 'go-options').click();
  await expect(T(page, 'options-view')).toBeVisible();
}

async function visiblePanels(page) {
  return page.locator('[data-panel]:visible').count();
}

test('A. quest home shows only inc-002; status new -> in-progress -> finished; modes look different', async ({ page }) => {
  await fresh(page);
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'quest');
  await expect(page.locator('[data-testid^="stage-inc-"]')).toHaveCount(1);
  await expect(T(page, 'stage-inc-002')).toHaveAttribute('data-status', 'new');
  for (const gone of ['inc-001', 'inc-003', 'inc-004', 'inc-010']) await expect(T(page, `stage-${gone}`)).toHaveCount(0);
  const questBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await T(page, 'nav-learn').click();
  await expect(T(page, 'learn-home')).toBeVisible();
  const learnBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(learnBg).not.toBe(questBg);
  await T(page, 'nav-quest').click();
  await T(page, 'stage-start-inc-002').click();
  await expect(T(page, 'incident-view')).toHaveAttribute('data-step', 'briefing');
  await T(page, 'incident-back').click();
  await expect(T(page, 'stage-inc-002')).toHaveAttribute('data-status', 'in-progress');
  // old routes and devices are gone
  for (const id of ['inc-001', 'inc-003']) {
    await page.goto(`/#/incident/${id}`);
    await expect(page.getByText('사건을 찾을 수 없습니다')).toBeVisible();
  }
  for (const file of ['/content/incidents/inc-001.json', '/content/incidents/inc-003.json', '/js/grading.js', '/js/boards/terminal.js']) {
    expect((await rawGet(file)).status).toBe(404);
  }
});

test('B. briefing -> metrics: one metric per screen, arrows to move, meaning/normal/abnormal, no choices; business metric shows the gap', async ({ page }) => {
  await fresh(page);
  await T(page, 'stage-start-inc-002').click();
  await expect(T(page, 'sim-badge')).toBeVisible();
  await expect(T(page, 'briefing-view')).toContainText(INC.briefing.message);
  await T(page, 'go-metrics').click();
  await expect(T(page, 'metrics-view')).toBeVisible();
  const items = INC.metrics.items;
  await expect(T(page, 'metric-prev')).toBeDisabled();
  for (const [i, m] of items.entries()) {
    // exactly one metric on screen
    await expect(page.locator('[data-testid^="metric-chart-"][data-testid$="-table"]')).toHaveCount(1);
    await expect(T(page, `metric-${m.id}`)).toBeVisible();
    await expect(T(page, 'metric-pos')).toHaveText(`${i + 1} / ${items.length}`);
    for (const other of items.filter((x) => x.id !== m.id)) await expect(T(page, `metric-${other.id}`)).toHaveCount(0);
    const card = T(page, `metric-${m.id}`);
    await expect(card).toContainText('이 지표가 뜻하는 것');
    await expect(card).toContainText('정상 범위');
    await expect(card).toContainText('벗어나면 의심할 것');
    // every chart overlays usual (baseline) and today
    await expect(T(page, `metric-chart-${m.id}`).locator('.ts-line.role-baseline')).toHaveCount(1);
    await expect(T(page, `metric-chart-${m.id}`).locator('.ts-line.role-current')).toHaveCount(1);
    expect(await visiblePanels(page)).toBeLessThanOrEqual(4);
    if (i < items.length - 1) await T(page, 'metric-next').click();
  }
  await expect(T(page, 'metric-next')).toBeDisabled();
  // keyboard: left/right arrows move between metrics
  await T(page, 'metric-prev').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(T(page, 'metric-pos')).toHaveText(`${items.length - 1} / ${items.length}`);
  await page.keyboard.press('ArrowRight');
  await expect(T(page, 'metric-pos')).toHaveText(`${items.length} / ${items.length}`);
  // no answer inputs anywhere on the metrics step
  await expect(T(page, 'metrics-view').locator('input, select, textarea')).toHaveCount(0);
  // grants vs unique: the table shows 143 more grants than unique ids
  const table = T(page, 'metric-chart-grants-vs-unique-table');
  await T(page, 'metric-chart-grants-vs-unique').locator('summary').click();
  await expect(table).toContainText('2,076');
  await expect(table).toContainText('2,030');
  await expect(T(page, 'metrics-takeaway')).toHaveCount(0);
  await T(page, 'metric-reading-grants-vs-unique').locator('summary').click();
  await T(page, 'metrics-takeaway-toggle').click();
  await expect(T(page, 'metrics-takeaway')).toContainText('업무 지표');
  // shown in place: the opened details and table stay open
  await expect(T(page, 'metric-reading-grants-vs-unique')).toHaveAttribute('open', '');
  await expect(table).toBeVisible();
});

async function pauseIfPlaying(page, prefix) {
  if ((await T(page, `${prefix}-play`).getAttribute('aria-pressed')) === 'true') await T(page, `${prefix}-play`).click();
}

async function stepToEnd(page, prefix, total) {
  await pauseIfPlaying(page, prefix);
  for (let i = 0; i < total + 2; i++) {
    if (await T(page, `${prefix}-next`).isDisabled()) break;
    await T(page, `${prefix}-next`).click();
  }
  await expect(T(page, `${prefix}-count`)).toHaveText(`${total} / ${total}`);
}

test('C. cause: two-lifeline flow plays by itself without branches; takeaway after the last step; concept link returns', async ({ page }) => {
  await fresh(page);
  await T(page, 'stage-start-inc-002').click();
  await T(page, 'go-metrics').click();
  await T(page, 'go-cause').click();
  await expect(T(page, 'cause-view')).toBeVisible();
  const n = INC.cause.sequence.steps.length;
  // starts on its own once the card is on screen
  await expect(T(page, 'cause-seq-step-0')).toBeVisible();
  await pauseIfPlaying(page, 'cause-seq');
  const shown = Number((await T(page, 'cause-seq-count').innerText()).split('/')[0]);
  // keyboard stepping keeps focus on the control (controls are not rebuilt)
  await T(page, 'cause-seq-next').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(T(page, `cause-seq-step-${shown + 1}`)).toBeVisible();
  await expect(T(page, 'cause-seq-next')).toBeFocused();
  await stepToEnd(page, 'cause-seq', n);
  await expect(T(page, `cause-seq-step-${n - 1}`)).toBeAttached();
  await expect(T(page, 'cause-seq').locator('[data-kind="commit"]')).toHaveCount(2);
  await expect(T(page, 'cause-takeaway')).toBeVisible();
  await expect(T(page, 'cause-view').locator('input, select, textarea')).toHaveCount(0);
  await T(page, 'concept-infra-retry-idempotency').click();
  await expect(T(page, 'topic-view')).toBeVisible();
  await T(page, 'topic-return-incident').click();
  await expect(T(page, 'incident-view')).toHaveAttribute('data-step', 'cause');
});

test('D. all 8 branches (2 scenarios x 4 options) render their own outcome; same option differs across scenarios', async ({ browser }) => {
  // reduced motion: charts and flows are complete at once, so this test checks content, not timing
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await fresh(page);
  await toOptions(page);
  for (const o of INC.decision.options) await expect(T(page, `option-${o.id}`)).toBeVisible();
  await T(page, `option-${INC.decision.options[0].id}`).click();
  await expect(T(page, 'outcome-view')).toBeVisible();
  const seen = {};
  for (const scn of INC.scenarios) {
    await T(page, `scenario-tab-${scn.id}`).click();
    for (const opt of INC.decision.options) {
      await T(page, `option-tab-${opt.id}`).click();
      const oc = outcomeOf(scn.id, opt.id);
      const panel = T(page, 'outcome-panel');
      await expect(panel).toHaveAttribute('data-scenario', scn.id);
      await expect(panel).toHaveAttribute('data-option', opt.id);
      await expect(T(page, 'outcome-headline')).toHaveText(oc.headline);
      for (let i = 0; i < oc.stats.length; i++) {
        await expect(T(page, `outcome-stat-${i}`)).toHaveAttribute('data-value', String(oc.stats[i].value));
        await expect(T(page, `outcome-stat-${i}`).locator('.stat-value')).toHaveText(`${fmt(oc.stats[i].value)}${oc.stats[i].unit || ''}`);
      }
      // visual outcome: chart with its annotations + request flow, not text only
      await expect(T(page, 'outcome-chart').locator('.ts-line')).toHaveCount(oc.chart.series.length);
      const marks = oc.chart.story.reduce((k, st) => k + st.marks.length, 0);
      await expect(T(page, 'outcome-chart').locator('.ts-mark')).toHaveCount(marks);
      await expect(T(page, 'outcome-chart-captions')).toContainText(oc.chart.story.at(-1).caption);
      await expect(T(page, 'outcome-seq-count')).toHaveText(`${oc.sequence.steps.length} / ${oc.sequence.steps.length}`);
      await expect(T(page, `outcome-seq-step-${oc.sequence.steps.length - 1}`)).toBeAttached();
      await expect(T(page, 'outcome-gains')).toContainText(oc.gains[0]);
      await expect(T(page, 'outcome-costs')).toContainText(oc.costs[0]);
      expect(await visiblePanels(page)).toBeLessThanOrEqual(4);
      seen[`${scn.id}|${opt.id}`] = await panel.innerText();
    }
  }
  expect(Object.keys(seen)).toHaveLength(8);
  for (const opt of INC.decision.options) {
    expect(seen[`A|${opt.id}`]).not.toBe(seen[`B|${opt.id}`]);
  }
  await expect(T(page, 'explored-count')).toHaveText('8 / 8');
  // no verdict words or score on the outcome screen
  await expect(T(page, 'outcome-view')).not.toContainText('정답');
  await expect(T(page, 'outcome-view')).not.toContainText('점수');
  await ctx.close();
});

test('E. side-by-side compare of one option across both scenarios; record persists; finish -> home shows finished', async ({ page }) => {
  await fresh(page);
  await toOptions(page);
  await T(page, 'option-unique').click();
  await T(page, 'compare-toggle').click();
  await expect(T(page, 'outcome-view')).toHaveAttribute('data-compare', 'true');
  await expect(T(page, 'compare-panel')).toHaveAttribute('data-option', 'unique');
  for (const s of ['A', 'B']) {
    const oc = outcomeOf(s, 'unique');
    await expect(T(page, `compare-col-${s}`)).toContainText(oc.headline);
    await expect(T(page, `compare-${s}-stat-1`)).toHaveAttribute('data-value', String(oc.stats[1].value));
    await expect(T(page, `compare-chart-${s}`)).toBeVisible();
  }
  await T(page, 'option-tab-idem-key').click();
  await expect(T(page, 'compare-panel')).toHaveAttribute('data-option', 'idem-key');
  await expect(T(page, 'explored-cell-A-idem-key')).toHaveAttribute('data-explored', 'true');
  await expect(T(page, 'explored-cell-B-idem-key')).toHaveAttribute('data-explored', 'true');
  await expect(T(page, 'explored-cell-A-reconcile')).toHaveAttribute('data-explored', 'false');
  await expect(T(page, 'explored-count')).toHaveText('4 / 8');
  await page.reload();
  await expect(T(page, 'outcome-view')).toHaveAttribute('data-compare', 'true');
  await expect(T(page, 'explored-count')).toHaveText('4 / 8');
  await T(page, 'explored-cell-A-reconcile').click();
  await expect(T(page, 'outcome-panel')).toHaveAttribute('data-option', 'reconcile');
  await expect(T(page, 'outcome-view')).toHaveAttribute('data-compare', 'false');
  await expect(T(page, 'wrapup')).toHaveCount(0);
  await T(page, 'finish-btn').click();
  await expect(T(page, 'wrapup')).toContainText(INC.wrapup.prompts[0]);
  await expect(T(page, 'wrapup').locator('input, textarea')).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('csq:v2')));
  expect(Object.keys(stored.quest['inc-002']).sort()).toEqual(['compare', 'explored', 'finishedAt', 'option', 'scenario', 'startedAt', 'step']);
  expect(stored.history).toBeUndefined();
  await T(page, 'nav-quest').click();
  await expect(T(page, 'stage-inc-002')).toHaveAttribute('data-status', 'finished');
  // quest progress does not change competency
  for (const d of ['os', 'network', 'infra', 'db', 'ai']) await expect(T(page, `axis-${d}`)).toHaveAttribute('data-points', '0');
});

test('F. learn: category -> topic -> complete changes card color and competency', async ({ page }) => {
  await fresh(page);
  await T(page, 'nav-learn').click();
  for (const d of ['os', 'network', 'infra', 'db', 'ai']) await expect(T(page, `category-${d}`)).toBeVisible();
  await expect(T(page, 'category-progress-network')).toContainText('0/3');
  await T(page, 'category-network').click();
  await expect(T(page, 'category-view')).toBeVisible();
  const card = T(page, 'topic-card-net-timeout');
  await expect(card).toHaveAttribute('data-done', 'false');
  const bgBefore = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  await card.click();
  await expect(T(page, 'topic-view')).toBeVisible();
  for (const s of ['topic-definition', 'topic-why', 'topic-flow', 'topic-misconceptions', 'topic-practice', 'topic-checks', 'topic-meta']) {
    await expect(T(page, s)).toBeVisible();
  }
  await expect(T(page, 'diagram-step-1')).toHaveAttribute('data-active', 'true');
  await T(page, 'diagram-next').click();
  await expect(T(page, 'diagram-step-2')).toHaveAttribute('data-active', 'true');
  await T(page, 'check-q1-a').click();
  await expect(T(page, 'check-result-q1')).toHaveAttribute('data-result', 'incorrect');
  await T(page, 'check-q1-b').click();
  await expect(T(page, 'check-result-q1')).toHaveAttribute('data-result', 'correct');
  await T(page, 'topic-complete').click();
  await expect(T(page, 'topic-complete')).toHaveAttribute('data-done', 'true');
  await T(page, 'topic-back').click();
  await expect(card).toHaveAttribute('data-done', 'true');
  const bgAfter = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bgAfter).not.toBe(bgBefore);
  await T(page, 'side-category-ai').click();
  await expect(T(page, 'category-empty')).toBeVisible();
  await T(page, 'side-category-network').click();
  await expect(T(page, 'review-deck')).toBeVisible();
  const deckCard = T(page, 'review-deck').locator('[data-testid^="deck-card-"]').first();
  await deckCard.click();
  await expect(deckCard).toHaveAttribute('data-flipped', 'true');
  await T(page, 'nav-learn').click();
  await expect(T(page, 'category-progress-network')).toContainText('1/3');
  await T(page, 'nav-quest').click();
  await expect(T(page, 'axis-network')).toHaveAttribute('data-points', '1');
});

test('G. topic prev/next and un-complete', async ({ page }) => {
  await fresh(page);
  await page.goto('/#/learn/topic/net-timeout');
  await expect(T(page, 'topic-view')).toBeVisible();
  await T(page, 'topic-complete').click();
  await T(page, 'topic-complete').click();
  await expect(T(page, 'topic-complete')).toHaveAttribute('data-done', 'false');
  await T(page, 'topic-next').click();
  await expect(page).toHaveURL(/#\/learn\/topic\/net-connection-close$/);
  await T(page, 'topic-prev').click();
  await expect(page).toHaveURL(/#\/learn\/topic\/net-timeout$/);
});

test('H. reset, mobile (no horizontal scroll on every step), dark mode, reduced motion, accessibility', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fresh(page);
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await noHScroll()).toBe(true);
  await T(page, 'stage-start-inc-002').click();
  expect(await noHScroll()).toBe(true);
  await T(page, 'go-metrics').click();
  expect(await noHScroll()).toBe(true);
  // reduced motion: the chart shows every annotation at once with all captions listed
  const p99 = INC.metrics.items[0].chart;
  await expect(T(page, 'metric-chart-p99').locator('.ts-mark')).toHaveCount(p99.story.reduce((k, st) => k + st.marks.length, 0));
  await expect(T(page, 'metric-chart-p99-captions').locator('li')).toHaveCount(p99.story.length);
  for (let i = 1; i < INC.metrics.items.length; i++) {
    await T(page, 'metric-next').click();
    expect(await noHScroll()).toBe(true);
  }
  await T(page, 'go-cause').click();
  // reduced motion: the flow is shown in full immediately, and nothing is animated
  await expect(T(page, 'cause-seq-count')).toHaveText(`${INC.cause.sequence.steps.length} / ${INC.cause.sequence.steps.length}`);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
  expect(await noHScroll()).toBe(true);
  await T(page, 'go-options').click();
  expect(await noHScroll()).toBe(true);
  await T(page, 'option-idem-key').click();
  expect(await noHScroll()).toBe(true);
  await T(page, 'compare-toggle').click();
  expect(await noHScroll()).toBe(true);
  const tags = await page.$$eval('[data-testid^="option-tab-"], [data-testid^="scenario-tab-"], [data-testid^="explored-cell-"], [data-testid$="-play"]', (els) => [...new Set(els.map((e) => e.tagName))]);
  expect(tags).toEqual(['BUTTON']);
  await page.goto('/#/learn/network');
  expect(await noHScroll()).toBe(true);
  await page.goto('/#/');
  await T(page, 'reset-progress').click();
  await T(page, 'reset-confirm').click();
  await expect(T(page, 'stage-inc-002')).toHaveAttribute('data-status', 'new');
  expect(errors).toEqual([]);
  await ctx.close();

  for (const route of ['/#/', '/#/learn', '/#/incident/inc-002']) {
    const bg = async (scheme) => {
      const c = await browser.newContext({ colorScheme: scheme });
      const p = await c.newPage();
      await p.goto(route);
      await p.waitForSelector('[data-testid="quest-home"], [data-testid="learn-home"], [data-testid="incident-view"]');
      const v = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      await c.close();
      return v;
    };
    // 라이트·다크 둘 다(2026-11-24, ui-calm-explanatory-motion): OS 설정을 따라 배경이 달라진다.
    const light = await bg('light');
    const dark = await bg('dark');
    expect(light).not.toBe(dark);
    const lum = (c) => c.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
    expect(lum(light)).toBeGreaterThan(200);
    expect(lum(dark)).toBeLessThan(40);
  }
});

function rawGet(path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: 8791, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('I. static server: content types, 404, traversal blocked, nosniff', async () => {
  const home = await rawGet('/');
  expect(home.status).toBe(200);
  expect(home.headers['content-type']).toMatch(/text\/html/);
  expect(home.headers['x-content-type-options']).toBe('nosniff');
  const cat = await rawGet('/content/catalog.json');
  expect(cat.status).toBe(200);
  expect(cat.headers['content-type']).toMatch(/application\/json/);
  expect((await rawGet('/content/topics/net-timeout.json')).status).toBe(200);
  expect((await rawGet('/no-such-file.js')).status).toBe(404);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/content/../../package.json', '/..%2fserver/server.mjs']) {
    const r = await rawGet(p);
    expect([400, 403, 404]).toContain(r.status);
    expect(r.body).not.toContain('"scripts"');
    expect(r.body).not.toContain('createServer');
  }
});

// ---------- v0.5: explanatory motion (docs/intent/ui-calm-explanatory-motion.md) ----------

async function toCause(page) {
  await T(page, 'stage-start-inc-002').click();
  await T(page, 'go-metrics').click();
  await T(page, 'go-cause').click();
  await expect(T(page, 'cause-view')).toBeVisible();
}

test('J. sequence: two lifelines, a new item every 1.5 s, pause / one step / replay, card scrolls and follows (Success d)', async ({ page }) => {
  test.setTimeout(60_000);
  await fresh(page);
  await toCause(page);
  const seq = INC.cause.sequence;
  const n = seq.steps.length;
  // two lifelines; arrows only between the two sides, notes for work inside one side
  await expect(T(page, 'cause-seq').locator('.seq-lifeline')).toHaveCount(2);
  await expect(T(page, 'cause-seq-step-3')).toBeAttached({ timeout: 8000 });
  const side = (id) => (seq.parties.left.lanes.includes(id) ? 'L' : 'R');
  for (let i = 0; i < 4; i++) {
    const st = seq.steps[i];
    await expect(T(page, `cause-seq-step-${i}`)).toHaveAttribute('data-shape', side(st.from) === side(st.to) ? 'note' : 'arrow');
  }
  // cadence: consecutive items appear 1.5 s apart
  const at = await page.$$eval('[data-testid^="cause-seq-step-"]', (els) => els.map((e) => Number(e.dataset.shownAt)));
  const gaps = at.slice(1, 4).map((t, i) => t - at[i]);
  for (const g of gaps) {
    expect(g).toBeGreaterThan(1400);
    expect(g).toBeLessThan(1700);
  }
  // arrows start and end exactly on the lifelines (within 1px)
  const geo = await T(page, 'cause-seq').evaluate((root) => {
    const [l, r] = [...root.querySelectorAll('.seq-lifeline')].map((e) => e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2);
    return [...root.querySelectorAll('[data-shape="arrow"] .seq-arrow')].map((a) => {
      const b = a.getBoundingClientRect();
      return { l, r, a0: b.left, a1: b.right };
    });
  });
  expect(geo.length).toBeGreaterThan(0);
  for (const g of geo) {
    expect(Math.abs(g.a0 - g.l)).toBeLessThanOrEqual(1);
    expect(Math.abs(g.a1 - g.r)).toBeLessThanOrEqual(1);
  }
  // pause: nothing new appears
  await T(page, 'cause-seq-play').click();
  await expect(T(page, 'cause-seq-play')).toHaveAttribute('aria-pressed', 'false');
  const paused = await T(page, 'cause-seq-count').innerText();
  await page.waitForTimeout(2000);
  await expect(T(page, 'cause-seq-count')).toHaveText(paused);
  // one step
  const k = Number(paused.split('/')[0]);
  await T(page, 'cause-seq-next').click();
  await expect(T(page, 'cause-seq-count')).toHaveText(`${k + 1} / ${n}`);
  // step to the end: the card scrolls inside itself and the newest item is in view
  await stepToEnd(page, 'cause-seq', n);
  const scroll = T(page, 'cause-seq-scroll');
  const inView = (i) => page.evaluate(([sel, item]) => {
    const s = document.querySelector(sel).getBoundingClientRect();
    const b = document.querySelector(item).getBoundingClientRect();
    return b.top >= s.top - 1 && b.bottom <= s.bottom + 1;
  }, ['[data-testid="cause-seq-scroll"]', `[data-testid="cause-seq-step-${i}"]`]);
  expect(await scroll.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  await expect.poll(() => inView(n - 1)).toBe(true);
  expect(await inView(0)).toBe(false);
  // scroll the card up to read the earlier items
  await scroll.evaluate((e) => e.scrollTo({ top: 0 }));
  await expect.poll(() => inView(0)).toBe(true);
  // replay: starts over and plays again
  await T(page, 'cause-seq-replay').click();
  await expect(T(page, 'cause-seq-count')).toHaveText(`1 / ${n}`);
  await expect(T(page, 'cause-seq-count')).toHaveText(`2 / ${n}`, { timeout: 2500 });
});

test('J2. charts: story plays by itself when the card is on screen; pause / one step / replay; caption changes per step (Success d)', async ({ page }) => {
  await fresh(page);
  await T(page, 'stage-start-inc-002').click();
  await T(page, 'go-metrics').click();
  const story = INC.metrics.items[0].chart.story;
  const cap = T(page, 'metric-chart-p99-caption');
  // nothing plays until the chart is on screen
  await page.waitForTimeout(1500);
  await expect(cap).toHaveText('');
  await T(page, 'metric-chart-p99').locator('.ts-canvas').scrollIntoViewIfNeeded();
  await expect(cap).toHaveText(story[0].caption, { timeout: 4000 });
  await expect(cap).toHaveText(story[1].caption, { timeout: 4000 });
  await T(page, 'metric-chart-p99-play').click(); // pause
  await page.waitForTimeout(1800);
  await expect(cap).toHaveText(story[1].caption);
  await T(page, 'metric-chart-p99-next').click();
  await expect(cap).toHaveText(story[2].caption);
  await expect(T(page, 'metric-chart-p99').locator('.ts-mark')).toHaveCount(story.slice(0, 3).reduce((k, s) => k + s.marks.length, 0));
  await T(page, 'metric-chart-p99-replay').click();
  await expect(T(page, 'metric-chart-p99').locator('.ts-mark')).toHaveCount(0);
  await expect(cap).toHaveText(story[0].caption, { timeout: 3000 });
  // a resize while the lines are being drawn must not leave them clipped away
  await T(page, 'metric-chart-p99-replay').click();
  await page.setViewportSize({ width: 900, height: 720 });
  await page.waitForTimeout(1200);
  const [clipW, svgW] = await T(page, 'metric-chart-p99').evaluate((f) => [Number(f.querySelector('.ts-reveal').getAttribute('width')), Number(f.querySelector('.ts-svg').getAttribute('width'))]);
  expect(clipW).toBe(svgW);
  await expect(cap).not.toHaveText('');
});

/** Fast-forward a chart's story to its last step with the "one step" control. */
async function chartToEnd(page, id, steps) {
  if ((await T(page, `${id}-play`).getAttribute('aria-pressed')) === 'true') await T(page, `${id}-play`).click();
  for (let i = 0; i < steps + 1; i++) {
    if (await T(page, `${id}-next`).isDisabled()) break;
    await T(page, `${id}-next`).click();
  }
  await expect(T(page, `${id}-step`)).toHaveText(`${steps} / ${steps}`);
  await page.waitForTimeout(500); // mark entrance (420 ms)
}

/** Check every mark of a chart against the data: screen coordinates within 1px. Returns the number of checks. */
async function checkMarks(page, testId, chart) {
  return T(page, testId).evaluate((fig, spec) => {
    const errs = [];
    let checks = 0;
    const area = fig.querySelector('.ts-plot-area').getBoundingClientRect();
    const n = spec.xLabels.length;
    const yMin = spec.yMin;
    const yMax = spec.yMax;
    // independent expectation from the plot box and the JSON numbers
    const ex = (i) => area.left + (area.width * i) / (n - 1);
    const ey = (v) => area.top + (1 - (v - yMin) / (yMax - yMin)) * area.height;
    const roleVal = (end, i) => (typeof end === 'number' ? end : spec.series.find((s) => s.role === end).values[i]);
    const vertex = (role, i) => {
      const line = fig.querySelector(`.ts-line[data-role="${role}"]`);
      const pt = line.points.getItem(i);
      const m = line.getScreenCTM();
      return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
    };
    const near = (a, b, what) => {
      checks++;
      if (Math.abs(a - b) > 1) errs.push(`${what}: ${a.toFixed(2)} vs ${b.toFixed(2)}`);
    };
    // every line vertex sits where the data says
    for (const s of spec.series) s.values.forEach((v, i) => {
      const p = vertex(s.role, i);
      near(p.x, ex(i), `${s.role}[${i}].x`);
      near(p.y, ey(v), `${s.role}[${i}].y`);
    });
    for (const st of spec.story) for (const mk of st.marks) {
      if (mk.type === 'point') {
        const dot = fig.querySelector(`.ts-mark-dot[data-series="${mk.series}"][data-index="${mk.index}"]`);
        if (!dot) { errs.push(`missing point ${mk.series}[${mk.index}]`); continue; }
        const b = dot.getBoundingClientRect();
        const v = vertex(mk.series, mk.index);
        near(b.left + b.width / 2, v.x, `point ${mk.label} x`);
        near(b.top + b.height / 2, v.y, `point ${mk.label} y`);
        near(b.top + b.height / 2, ey(mk.value), `point ${mk.label} value`);
      } else if (mk.type === 'gap') {
        const line = fig.querySelector(`.ts-mark-gap[data-index="${mk.index}"][data-from="${mk.from}"][data-to="${mk.to}"]`);
        if (!line) { errs.push(`missing gap ${mk.label}`); continue; }
        const b = line.getBoundingClientRect();
        const ys = [ey(roleVal(mk.from, mk.index)), ey(roleVal(mk.to, mk.index))].sort((a, c) => a - c);
        near(b.left + b.width / 2, ex(mk.index), `gap ${mk.label} x`);
        near(b.top, ys[0], `gap ${mk.label} top`);
        near(b.bottom, ys[1], `gap ${mk.label} bottom`);
      } else if (mk.type === 'threshold') {
        const line = fig.querySelector(`.ts-mark-threshold[data-value="${mk.value}"]`);
        if (!line) { errs.push(`missing threshold ${mk.value}`); continue; }
        const b = line.getBoundingClientRect();
        near(b.top + b.height / 2, ey(mk.value), `threshold ${mk.value}`);
        near(b.left, area.left, `threshold ${mk.value} start`);
        near(b.right, area.right, `threshold ${mk.value} end`);
      } else if (mk.type === 'span') {
        const r = fig.querySelector(`.ts-mark-span[data-from="${mk.from}"][data-to="${mk.to}"]`);
        if (!r) { errs.push(`missing span ${mk.label}`); continue; }
        const b = r.getBoundingClientRect();
        near(b.left, ex(mk.from), `span ${mk.label} left`);
        near(b.right, ex(mk.to), `span ${mk.label} right`);
      }
    }
    // labels stay inside the chart
    const svgBox = fig.querySelector('.ts-svg').getBoundingClientRect();
    for (const t of fig.querySelectorAll('.ts-mark-label')) {
      const b = t.getBoundingClientRect();
      checks++;
      if (b.left < svgBox.left - 1 || b.right > svgBox.right + 1) errs.push(`label "${t.textContent}" outside the chart`);
    }
    return { errs, checks };
  }, chart);
}

for (const scheme of ['light', 'dark']) {
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    test(`K. annotations sit on the data within 1px — ${scheme} ${w}px (Success b)`, async ({ browser }) => {
      test.setTimeout(90_000);
      const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      await fresh(page);
      await T(page, 'stage-start-inc-002').click();
      await T(page, 'go-metrics').click();
      let total = 0;
      for (const [i, m] of INC.metrics.items.entries()) {
        await T(page, `metric-chart-${m.id}`).scrollIntoViewIfNeeded();
        await chartToEnd(page, `metric-chart-${m.id}`, m.chart.story.length);
        const { errs, checks } = await checkMarks(page, `metric-chart-${m.id}`, m.chart);
        expect(errs, m.id).toEqual([]);
        total += checks;
        if (i < INC.metrics.items.length - 1) await T(page, 'metric-next').click();
      }
      // outcome charts (single + both columns of compare)
      await page.goto('/#/');
      await T(page, 'stage-start-inc-002').click();
      await T(page, 'step-pill-options').click();
      await T(page, 'option-reconcile').click();
      for (const s of INC.scenarios) {
        await T(page, `scenario-tab-${s.id}`).click();
        const oc = outcomeOf(s.id, 'reconcile');
        await T(page, 'outcome-chart').scrollIntoViewIfNeeded();
        await chartToEnd(page, 'outcome-chart', oc.chart.story.length);
        const { errs, checks } = await checkMarks(page, 'outcome-chart', oc.chart);
        expect(errs, `${s.id}|reconcile`).toEqual([]);
        total += checks;
      }
      // compare mode: two charts side by side
      await T(page, 'compare-toggle').click();
      for (const s of INC.scenarios) {
        const oc = outcomeOf(s.id, 'reconcile');
        await T(page, `compare-chart-${s.id}`).scrollIntoViewIfNeeded();
        await chartToEnd(page, `compare-chart-${s.id}`, oc.chart.story.length);
        const { errs, checks } = await checkMarks(page, `compare-chart-${s.id}`, oc.chart);
        expect(errs, `compare ${s.id}`).toEqual([]);
        total += checks;
      }
      expect(total).toBeGreaterThan(100);
      await ctx.close();
    });
  }
}

/**
 * Per screen: count accent hues (non-gray colors used for text, backgrounds, borders, fills, strokes) and check
 * text contrast against the real composited background (WCAG AA: 4.5, or 3 for large text).
 */
async function auditScreen(page) {
  return page.evaluate(() => {
    const parse = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const over = (top, bot) => ({
      r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1,
    });
    const lum = (c) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const hue = (c) => {
      const r = c.r / 255; const g = c.g / 255; const b = c.b / 255;
      const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min;
      if (d === 0) return 0;
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
      return h < 0 ? h + 360 : h;
    };
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.sr-only, [hidden], details:not([open]) > :not(summary)');
    };
    const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
    const bgOf = (el) => {
      const stack = [];
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0) stack.push(c);
        if (c && c.a === 1) break;
      }
      let bg = { ...bodyBg };
      for (const c of stack.reverse()) bg = over(c, bg);
      return bg;
    };
    const accents = [];
    const addColor = (c, where) => {
      if (!c || c.a < 0.04) return;
      const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
      if (chroma < 28) return; // gray steps
      accents.push({ h: hue(c), where });
    };
    const fails = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const isSvg = el instanceof SVGElement;
      if (isSvg) {
        if (cs.fill !== 'none') addColor(parse(cs.fill), el.className.baseVal);
        if (cs.stroke !== 'none' && el.tagName !== 'text') addColor(parse(cs.stroke), el.className.baseVal);
      } else {
        addColor(parse(cs.backgroundColor), el.className);
        for (const s of ['Top', 'Right', 'Bottom', 'Left']) {
          if (parseFloat(cs[`border${s}Width`]) > 0) addColor(parse(cs[`border${s}Color`]), el.className);
        }
      }
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!hasText) continue;
      addColor(parse(isSvg ? cs.fill : cs.color), el.className?.baseVal ?? el.className);
      if (el.closest('button:disabled')) continue; // WCAG exempts disabled controls
      if (parseFloat(cs.opacity) < 1 || el.closest('[style*="opacity"]')) continue; // mid-animation
      const fg = parse(isSvg ? cs.fill : cs.color);
      const bg = bgOf(isSvg ? el.ownerSVGElement : el);
      const r = ratio(over(fg, bg), bg);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (r < need) fails.push(`${(el.className?.baseVal ?? el.className) || el.tagName} "${el.textContent.trim().slice(0, 30)}" ${r.toFixed(2)} < ${need}`);
    }
    // cluster hues within 20°
    const clusters = [];
    for (const a of accents) {
      const c = clusters.find((k) => Math.min(Math.abs(k.h - a.h), 360 - Math.abs(k.h - a.h)) <= 20);
      if (c) c.where.add(String(a.where).split(' ')[0]); else clusters.push({ h: a.h, where: new Set([String(a.where).split(' ')[0]]) });
    }
    return { hues: clusters.map((c) => `${Math.round(c.h)}°: ${[...c.where].slice(0, 4).join(',')}`), fails };
  });
}

for (const scheme of ['light', 'dark']) {
  test(`L. every screen uses at most 4 accent colors besides gray, text contrast >= WCAG AA — ${scheme} (Success c)`, async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await fresh(page);
    const screens = [];
    const audit = async (name) => {
      await page.waitForTimeout(150);
      const r = await auditScreen(page);
      screens.push(name);
      expect(r.hues.length, `${name}: ${r.hues.join(' | ')}`).toBeLessThanOrEqual(4);
      expect(r.fails, name).toEqual([]);
    };
    await audit('quest home');
    await T(page, 'stage-start-inc-002').click();
    await audit('briefing');
    await T(page, 'go-metrics').click();
    for (const m of INC.metrics.items) {
      await audit(`metric ${m.id}`);
      if (m !== INC.metrics.items.at(-1)) await T(page, 'metric-next').click();
    }
    await T(page, 'go-cause').click();
    await audit('cause');
    await T(page, 'go-options').click();
    await audit('options');
    await T(page, 'option-unique').click();
    await audit('outcome');
    await T(page, 'compare-toggle').click();
    await audit('compare');
    await page.goto('/#/learn');
    await audit('learn home');
    await page.goto('/#/learn/network');
    await audit('learn category');
    await page.goto('/#/learn/topic/net-timeout');
    await T(page, 'check-q1-a').click();
    await T(page, 'check-q2-a').click().catch(() => {});
    await audit('learn topic');
    expect(screens.length).toBe(13);
    await ctx.close();
  });
}
