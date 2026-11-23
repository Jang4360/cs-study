// Acceptance tests owned by Claude. NEON must not edit this file.
// v0.4 contract — experiential quest (docs/intent/quest-experiential-format.md, docs/spec/experience-format.md)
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

test('B. briefing -> metrics: 4 metrics vs usual with meaning/normal/abnormal, no choices; business metric shows the gap', async ({ page }) => {
  await fresh(page);
  await T(page, 'stage-start-inc-002').click();
  await expect(T(page, 'sim-badge')).toBeVisible();
  await expect(T(page, 'briefing-view')).toContainText(INC.briefing.message);
  await T(page, 'go-metrics').click();
  await expect(T(page, 'metrics-view')).toBeVisible();
  for (const m of INC.metrics.items) {
    const card = T(page, `metric-${m.id}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText('이 지표가 뜻하는 것');
    await expect(card).toContainText('정상 범위');
    await expect(card).toContainText('벗어나면 의심할 것');
    // every chart overlays usual (baseline) and today
    await expect(T(page, `metric-chart-${m.id}`).locator('.ts-line.role-baseline')).toHaveCount(1);
    await expect(T(page, `metric-chart-${m.id}`).locator('.ts-line.role-current')).toHaveCount(1);
  }
  expect(await visiblePanels(page)).toBeLessThanOrEqual(4);
  // no answer inputs anywhere on the metrics step
  await expect(T(page, 'metrics-view').locator('input, select, textarea')).toHaveCount(0);
  // grants vs unique: the table shows 143 more grants than unique ids
  const table = T(page, 'metric-chart-grants-vs-unique-table');
  await T(page, 'metric-chart-grants-vs-unique').locator('summary').click();
  await expect(table).toContainText('2,076');
  await expect(table).toContainText('2,030');
  await expect(T(page, 'metrics-takeaway')).toHaveCount(0);
  await T(page, 'metric-reading-p99').locator('summary').click();
  await T(page, 'metrics-takeaway-toggle').click();
  await expect(T(page, 'metrics-takeaway')).toContainText('업무 지표');
  // shown in place: the opened details and table stay open
  await expect(T(page, 'metric-reading-p99')).toHaveAttribute('open', '');
  await expect(table).toBeVisible();
});

test('C. cause: request flow plays without branches; takeaway after the last step; concept link returns', async ({ page }) => {
  await fresh(page);
  await T(page, 'stage-start-inc-002').click();
  await T(page, 'go-metrics').click();
  await T(page, 'go-cause').click();
  await expect(T(page, 'cause-view')).toBeVisible();
  await T(page, 'cause-seq-reset').click();
  await expect(T(page, 'cause-seq-count')).toHaveText(`0 / ${INC.cause.sequence.steps.length}`);
  await T(page, 'cause-seq-next').click();
  await expect(T(page, 'cause-seq-step-0')).toBeVisible();
  await expect(T(page, 'cause-seq-step-1')).toHaveCount(0);
  // keyboard stepping keeps focus on the control (controls are not rebuilt)
  await T(page, 'cause-seq-next').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(T(page, 'cause-seq-step-2')).toBeVisible();
  await expect(T(page, 'cause-seq-next')).toBeFocused();
  await T(page, 'cause-seq-all').click();
  const n = INC.cause.sequence.steps.length;
  await expect(T(page, `cause-seq-step-${n - 1}`)).toBeVisible();
  await expect(T(page, 'cause-seq').locator('[data-kind="commit"]')).toHaveCount(2);
  await expect(T(page, 'cause-takeaway')).toBeVisible();
  await expect(T(page, 'cause-view').locator('input, select, textarea')).toHaveCount(0);
  await T(page, 'concept-infra-retry-idempotency').click();
  await expect(T(page, 'topic-view')).toBeVisible();
  await T(page, 'topic-return-incident').click();
  await expect(T(page, 'incident-view')).toHaveAttribute('data-step', 'cause');
});

test('D. all 8 branches (2 scenarios x 4 options) render their own outcome; same option differs across scenarios', async ({ page }) => {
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
      // visual outcome: chart + animated request flow, not text only
      await expect(T(page, 'outcome-chart').locator('.ts-line')).toHaveCount(oc.chart.series.length);
      // current/alt lines sit in the animated overlay (an HTML box), so a flat 0 line is never clipped away
      await expect(T(page, 'outcome-chart').locator('.ts-overlay .ts-line.role-current')).toHaveCount(1);
      await T(page, 'outcome-seq-all').click();
      await expect(T(page, `outcome-seq-step-${oc.sequence.steps.length - 1}`)).toBeVisible();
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
  await T(page, 'go-cause').click();
  // reduced motion: the flow is shown in full immediately
  await expect(T(page, 'cause-seq-count')).toHaveText(`${INC.cause.sequence.steps.length} / ${INC.cause.sequence.steps.length}`);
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
    expect(await bg('dark')).not.toBe(await bg('light'));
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
