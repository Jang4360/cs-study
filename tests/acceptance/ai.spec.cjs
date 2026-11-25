// Acceptance tests owned by Claude. NEON must not edit this file.
// AI tab — insights (docs/intent/ai-insights.md). Success (b) (c) (d) (e) + light/dark, mobile, contrast.
// Article types (docs/intent/ai-insights-sources-formats.md): AI-F (Success b: type dropdown), AI-G / AI-H (Success c: formats).
// Admin tests run a throwaway admin server (helpers/admin-fixture.cjs): fake generator, temp data dir, file-only publish.
// Run: timeout 600 npx playwright test -c tests/acceptance/playwright.config.cjs --reporter=line
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { startAdmin, article, notification } = require('./helpers/admin-fixture.cjs');
const { auditScreen } = require('./helpers/audit.cjs');
const { samples, ORDER } = require('./helpers/insight-types.cjs');

const T = (page, id) => page.getByTestId(id);
const ROOT = path.resolve(__dirname, '../..');
const CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/catalog.json'), 'utf8'));
let port = 8795;
let admin = null;
test.afterEach(async () => {
  if (admin) await admin.stop();
  admin = null;
});

const IDS = ['ins-20261120-aaaa01', 'ins-20261120-bbbb02', 'ins-20261120-cccc03', 'ins-20261120-dddd04'];

test('AI-A. public AI tab next to quest/learn; sub tabs insights + guides (준비 중); empty state; mode tone', async ({ page }) => {
  await page.goto('/#/');
  await expect(T(page, 'nav-ai')).toBeVisible();
  const navOrder = await page.$$eval('.global-nav a', (as) => as.map((a) => a.dataset.testid));
  expect(navOrder).toEqual(['nav-quest', 'nav-learn', 'nav-ai']);
  await T(page, 'nav-ai').click();
  await expect(T(page, 'ai-home')).toHaveAttribute('data-tab', 'insights');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'ai');
  await expect(T(page, 'nav-ai')).toHaveAttribute('aria-current', 'page');
  await expect(T(page, 'ai-tab-insights')).toHaveText(CATALOG.ai.tabs[0].label);
  // repository content/ has no published insight yet -> calm empty state
  const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/insights/index.json'), 'utf8'));
  if (idx.items.length === 0) await expect(T(page, 'insight-empty')).toHaveText(CATALOG.ai.labels.empty);
  await T(page, 'ai-tab-guides').click();
  await expect(T(page, 'ai-home')).toHaveAttribute('data-tab', 'guides');
  await expect(T(page, 'guides-upcoming')).toContainText('준비 중');
  await page.goto('/#/ai/insights/ins-20991231-nope00');
  await expect(T(page, 'insight-not-found')).toBeVisible();
});

test('AI-B. 🔔 -> notification card -> centered dialog (제목–요약–출처 + checkbox); close keeps the card; [완료] makes only checked ones as inactive drafts (Success b, e)', async ({ page }) => {
  admin = await startAdmin({ port: port++, notifications: [notification('2026-11-25', 5)] });
  await page.goto(`${admin.url}/admin/`);
  await expect(T(page, 'admin-empty')).toBeVisible();
  await expect(T(page, 'bell-count')).toHaveText('1');
  await T(page, 'bell').click();
  await expect(T(page, 'notif-card-2026-11-25')).toHaveText('2026-11-25 · 인사이트 5개');
  await T(page, 'notif-card-2026-11-25').click();
  const modal = T(page, 'candidate-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('[data-testid^="candidate-check-"]')).toHaveCount(5);
  // each candidate: title, then summary, then source — in that order
  const order = await T(page, 'candidate-c1').evaluate((li) => [...li.querySelectorAll('.cand-title, .cand-summary, .cand-source')].map((n) => n.className));
  expect(order).toEqual(['cand-title', 'cand-summary', 'cand-source']);
  await expect(T(page, 'candidate-c1').locator('.cand-source a')).toHaveAttribute('href', 'https://github.com/openai/codex/releases/tag/v0.1');
  // the dialog sits in the middle of the screen and is large
  const vp = page.viewportSize();
  const box = await modal.boundingBox();
  expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(4);
  expect(box.width).toBeGreaterThan(600);

  // just closing keeps the notification (button, then Escape)
  await T(page, 'candidate-check-c2').check();
  await T(page, 'candidate-close').click();
  await expect(modal).toHaveCount(0);
  await T(page, 'bell').click();
  await expect(T(page, 'notif-card-2026-11-25')).toBeVisible();
  await T(page, 'notif-card-2026-11-25').click();
  await page.keyboard.press('Escape');
  await expect(T(page, 'candidate-modal')).toHaveCount(0);
  await expect(T(page, 'bell-count')).toHaveText('1');
  expect(fs.existsSync(path.join(admin.data, 'notifications', '2026-11-25.json'))).toBe(true);
  expect(admin.listArticles()).toEqual([]);

  // check two, [완료]
  await T(page, 'bell').click();
  await T(page, 'notif-card-2026-11-25').click();
  await T(page, 'candidate-check-c1').check();
  await T(page, 'candidate-check-c3').check();
  await T(page, 'candidate-done').click();
  await expect(T(page, 'candidate-modal')).toHaveCount(0);
  await expect(T(page, 'admin-notice')).toContainText('2편');
  await expect(T(page, 'bell-count')).toBeHidden();
  await T(page, 'bell').click();
  await expect(T(page, 'notif-empty')).toBeVisible();
  expect(fs.existsSync(path.join(admin.data, 'notifications', '2026-11-25.json'))).toBe(false);

  const created = admin.listArticles();
  expect(created).toHaveLength(2);
  const arts = created.map((id) => admin.readArticle(id));
  expect(arts.map((a) => a.candidate.id).sort()).toEqual(['c1', 'c3']);
  for (const a of arts) {
    expect(a.status).toBe('inactive');
    expect(a.review).toBe('pending');
    await expect(T(page, `admin-status-${a.id}`)).toHaveText('비활성');
    await expect(T(page, `admin-card-${a.id}`)).toContainText('검토 대기');
  }
  // (e) inactive / pending drafts are nowhere in the published content
  expect(admin.index().items).toEqual([]);
  for (const a of arts) {
    expect(admin.contentFiles()).not.toContain(`${a.id}.json`);
    expect((await page.request.get(`${admin.url}/content/insights/${a.id}.json`)).status()).toBe(404);
  }
  await page.goto(`${admin.url}/index.html#/ai`);
  await expect(T(page, 'insight-empty')).toBeVisible();
});

test('AI-B2. a failed generation keeps only the failed candidate on the notification', async ({ page }) => {
  const n = notification('2026-11-26', 2);
  n.candidates[1].source.title = '__FAIL__ release';
  admin = await startAdmin({ port: port++, notifications: [n] });
  await page.goto(`${admin.url}/admin/`);
  await T(page, 'bell').click();
  await T(page, 'notif-card-2026-11-26').click();
  await T(page, 'candidate-check-c1').check();
  await T(page, 'candidate-check-c2').check();
  await T(page, 'candidate-done').click();
  await expect(T(page, 'admin-notice')).toContainText('1편 실패');
  await T(page, 'bell').click();
  await expect(T(page, 'notif-card-2026-11-26')).toHaveText('2026-11-26 · 인사이트 1개');
  expect(admin.listArticles()).toHaveLength(1);
});

test('AI-C. [수정]: multi-select with border change, reorder (buttons + drag), delete / activate / deactivate, [완료] publishes to the public list (Success c, e)', async ({ page }) => {
  const [a, b, c, d] = IDS;
  admin = await startAdmin({
    port: port++,
    articles: [
      article(a, { title: '알파', tags: ['Claude', '에이전트'] }),
      article(b, { title: '베타', tags: ['Codex'] }),
      article(c, { title: '감마', tags: ['Claude'] }),
      article(d, { title: '델타', tags: ['Gemini'], status: 'inactive', review: 'pending' }),
    ],
    order: [a, b, c, d],
  });
  await page.goto(`${admin.url}/admin/`);
  const cardIds = () => page.$$eval('[data-testid="admin-grid"] [data-id]', (els) => els.map((e) => e.dataset.id));
  expect(await cardIds()).toEqual([a, b, c, d]);
  await expect(T(page, `admin-status-${d}`)).toHaveText('비활성');

  await T(page, 'edit-toggle').click();
  await expect(T(page, 'edit-actions')).toBeVisible();
  // the action tags sit at the bottom right of the screen
  const vp = page.viewportSize();
  const bar = await T(page, 'edit-actions').boundingBox();
  expect(vp.width - (bar.x + bar.width)).toBeLessThan(48);
  expect(vp.height - (bar.y + bar.height)).toBeLessThan(48);
  expect(await T(page, 'edit-actions').locator('button').allTextContents()).toEqual(['삭제', '활성화', '비활성화', '완료']);

  // measure with the pointer away from the cards (hover also darkens the border)
  const borderOf = async (id) => {
    await page.mouse.move(2, 2);
    return T(page, `admin-card-${id}`).evaluate((n) => getComputedStyle(n).borderTopColor);
  };
  const before = await borderOf(b);
  await T(page, `admin-card-${b}`).click();
  await T(page, `admin-card-${d}`).click();
  await expect(T(page, `admin-card-${b}`)).toHaveAttribute('data-selected', 'true');
  await expect(T(page, `admin-card-${d}`)).toHaveAttribute('data-selected', 'true');
  await expect(T(page, `admin-card-${a}`)).toHaveAttribute('data-selected', 'false');
  await expect(T(page, 'edit-sel-count')).toHaveText('2개 선택');
  await expect.poll(() => borderOf(b)).not.toBe(before);
  const selectedBorder = await borderOf(b);
  const dataBlue = await page.evaluate(() => { const x = document.createElement('i'); x.style.color = 'var(--data)'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c; });
  expect(selectedBorder).toBe(dataBlue);
  // selection toggles off again
  await T(page, `admin-card-${b}`).click();
  await expect(T(page, `admin-card-${b}`)).toHaveAttribute('data-selected', 'false');
  await expect.poll(() => borderOf(b)).toBe(before);

  // activate d (inactive -> active)
  await T(page, 'act-activate').click();
  await expect(T(page, `admin-status-${d}`)).toHaveText('활성');
  await T(page, `admin-card-${d}`).click(); // deselect
  // deactivate a
  await T(page, `admin-card-${a}`).click();
  await T(page, 'act-deactivate').click();
  await expect(T(page, `admin-status-${a}`)).toHaveText('비활성');
  await T(page, `admin-card-${a}`).click();
  // delete b
  await T(page, `admin-card-${b}`).click();
  await T(page, 'act-delete').click();
  await expect(T(page, `admin-card-${b}`)).toHaveCount(0);
  // reorder: d to the front with buttons, then drag c before a
  await T(page, `move-up-${d}`).click();
  await T(page, `move-up-${d}`).click();
  expect(await cardIds()).toEqual([d, a, c]);
  await T(page, `admin-card-${c}`).dragTo(T(page, `admin-card-${a}`));
  expect(await cardIds()).toEqual([d, c, a]);

  await T(page, 'act-done').click();
  await expect(T(page, 'admin-notice')).toContainText('2편');
  await expect(T(page, 'admin-home')).toHaveAttribute('data-editing', 'false');
  expect(await cardIds()).toEqual([d, c, a]);

  // store: b in trash, a inactive, d active
  expect(admin.articleExists(b)).toBe(false);
  expect(admin.readArticle(a).status).toBe('inactive');
  expect(admin.readArticle(d).status).toBe('active');
  // published content: only active, in the admin order (e)
  expect(admin.index().items.map((i) => i.id)).toEqual([d, c]);
  expect(admin.contentFiles().sort()).toEqual(['index.json', `${c}.json`, `${d}.json`].sort());
  for (const gone of [a, b]) expect((await page.request.get(`${admin.url}/content/insights/${gone}.json`)).status()).toBe(404);
  const pub = JSON.parse(fs.readFileSync(path.join(admin.content, 'insights', `${d}.json`), 'utf8'));
  for (const k of ['status', 'review', 'candidate']) expect(pub[k]).toBeUndefined();

  // public list reflects it
  await page.goto(`${admin.url}/index.html#/ai`);
  await expect(T(page, 'insight-list')).toBeVisible();
  expect(await page.$$eval('[data-testid="insight-list"] .insight-card', (els) => els.map((e) => e.dataset.testid))).toEqual([`insight-card-${d}`, `insight-card-${c}`]);
  await page.goto(`${admin.url}/index.html#/ai/insights/${a}`);
  await expect(T(page, 'insight-not-found')).toBeVisible();
});

test('AI-C2. article ✎ edit: change text, save, publish shows the new text publicly', async ({ page }) => {
  const [a] = IDS;
  admin = await startAdmin({ port: port++, articles: [article(a, { status: 'inactive', review: 'pending' })] });
  await page.goto(`${admin.url}/admin/`);
  await T(page, `admin-open-${a}`).click();
  await expect(T(page, 'insight-article')).toBeVisible();
  await T(page, 'article-edit').click();
  await expect(T(page, 'article-form')).toBeVisible();
  await T(page, 'form-title').fill('고친 제목');
  await T(page, 'form-summary-0').fill('고친 첫째 줄');
  // invalid source URL is refused with a message, nothing saved
  const src = await T(page, 'form-sources').inputValue();
  await T(page, 'form-sources').fill('잘못된 출처 | http://insecure.example');
  await T(page, 'article-save').click();
  await expect(T(page, 'form-error')).toContainText('https');
  expect(admin.readArticle(a).title).not.toBe('고친 제목');
  await T(page, 'form-sources').fill(src);
  await T(page, 'article-save').click();
  await expect(page.locator('.insight-title')).toHaveText('고친 제목');
  await expect(T(page, 'admin-notice')).toContainText('저장했습니다');
  const saved = admin.readArticle(a);
  expect(saved.title).toBe('고친 제목');
  expect(saved.summary3[0]).toBe('고친 첫째 줄');
  expect(saved.review).toBe('done');
  expect(saved.status).toBe('inactive');
  await T(page, 'admin-back').click();
  await T(page, 'edit-toggle').click();
  await T(page, `admin-card-${a}`).click();
  await T(page, 'act-activate').click();
  await T(page, 'act-done').click();
  await expect(T(page, 'admin-notice')).toContainText('1편');
  await page.goto(`${admin.url}/index.html#/ai`);
  await expect(T(page, `insight-card-${a}`)).toContainText('고친 제목');
  await expect(T(page, `insight-card-${a}`)).toContainText('고친 첫째 줄');
});

test('AI-D. article page: 8 parts in order, TOC fixed on the right while scrolling, live source links on the card and in 출처 (Success d)', async ({ page }) => {
  const [a, b, c] = IDS;
  admin = await startAdmin({
    port: port++,
    articles: [
      article(a, { title: '알파', tags: ['Claude', '에이전트'] }),
      article(b, { title: '베타', tags: ['에이전트'] }),
      article(c, { title: '감마(판단·함정 없음)', tags: ['Gemini'], judgment: undefined, pitfalls: undefined }),
    ],
    order: [a, b, c],
  });
  // publish once so content/insights is written (related computed at publish)
  const r = await page.request.post(`${admin.url}/api/admin/publish`, { data: { order: [a, b, c] }, headers: { 'Content-Type': 'application/json' } });
  expect(r.status()).toBe(200);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${admin.url}/index.html#/ai`);
  // card bottom: original source link, opens in a new tab, equals sources[0]
  const card = T(page, `insight-card-${a}`);
  const srcLink = T(page, `insight-source-${a}`);
  await expect(srcLink).toHaveAttribute('href', 'https://github.com/anthropics/claude-code/releases');
  await expect(srcLink).toHaveAttribute('target', '_blank');
  await expect(srcLink).toHaveAttribute('rel', /noopener/);
  const cb = await card.boundingBox();
  const lb = await srcLink.boundingBox();
  expect(cb.y + cb.height - (lb.y + lb.height)).toBeLessThan(30); // at the very bottom of the card
  // clicking the source link goes to the original (new tab), not to the article
  await page.context().route('https://github.com/**', (rt) => rt.fulfill({ status: 200, contentType: 'text/html', body: '<p>original</p>' }));
  const [popup] = await Promise.all([page.waitForEvent('popup'), srcLink.click()]);
  await popup.waitForLoadState();
  expect(popup.url()).toBe('https://github.com/anthropics/claude-code/releases');
  await popup.close();
  await expect(T(page, 'ai-home')).toBeVisible();

  await T(page, `insight-open-${a}`).click();
  await expect(T(page, 'insight-article')).toBeVisible();
  await expect(T(page, 'insight-source-date')).toHaveText('2026-11-20');
  await expect(T(page, 'insight-created-at')).toHaveText('2026-11-21');
  await expect(page.locator('.insight-hero .insight-tag')).toHaveText(['Claude', '에이전트']);
  const order = await page.$$eval('.insight-main [data-section]', (els) => els.map((e) => e.dataset.section));
  expect(order).toEqual(['summary', 'what-why', 'core', 'judgment', 'pitfalls', 'sources', 'related']);
  await expect(T(page, 'insight-summary3').locator('li')).toHaveCount(3);
  const S = CATALOG.ai.sections;
  expect(await page.$$eval('.insight-main .insight-section-title', (els) => els.map((e) => e.textContent)))
    .toEqual([S.summary, S.whatWhy, S.core, S.judgment, S.pitfalls, S.sources, S.related]);
  // TOC lists the sections in the same order and sits to the right of the body
  const tocTop = await page.$$eval('.insight-toc-link.level-1', (els) => els.map((e) => e.textContent));
  expect(tocTop).toEqual([S.summary, S.whatWhy, S.core, S.judgment, S.pitfalls, S.sources, S.related]);
  const main = await page.locator('.insight-main').boundingBox();
  const toc0 = await T(page, 'insight-toc').boundingBox();
  expect(toc0.x).toBeGreaterThan(main.x + main.width - 1);
  // scroll down: TOC stays fixed inside the viewport on the right
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.6));
  await page.waitForTimeout(100);
  const tocAfter = await T(page, 'insight-toc').boundingBox();
  expect(tocAfter.y).toBeGreaterThanOrEqual(0);
  expect(tocAfter.y).toBeLessThan(120);
  expect(Math.abs(tocAfter.x - toc0.x)).toBeLessThan(1);
  // TOC link jumps to the section and highlights it
  await page.locator('.insight-toc-link[data-target="ins-sec-sources"]').click();
  await expect(page.locator('#ins-sec-sources')).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`#/ai/insights/${a}$`));
  // 출처: every source, https, new tab
  const links = T(page, 'insight-sources').locator('a');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('href', 'https://github.com/anthropics/claude-code/releases');
  await expect(links.nth(1)).toHaveAttribute('href', 'https://code.claude.com/docs');
  for (const h of await links.evaluateAll((as) => as.map((x) => [x.href, x.target]))) {
    expect(h[0]).toMatch(/^https:\/\//);
    expect(h[1]).toBe('_blank');
  }
  // related: b shares a tag, c does not
  await expect(T(page, 'insight-related').locator('a')).toHaveText(['베타']);
  await T(page, 'insight-related').locator('a').click();
  await expect(T(page, 'insight-article')).toHaveAttribute('data-id', b);

  // judgment / pitfalls are omitted when the source gives no basis
  await page.goto(`${admin.url}/index.html#/ai/insights/${c}`);
  await expect(T(page, 'insight-article')).toHaveAttribute('data-id', c);
  expect(await page.$$eval('.insight-main [data-section]', (els) => els.map((e) => e.dataset.section)))
    .toEqual(['summary', 'what-why', 'core', 'sources', 'related']);
});

test('AI-E. light & dark, phone width without horizontal scroll, contrast and accent audit on AI screens', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = IDS;
  admin = await startAdmin({ port: port++, articles: [article(a, { title: '아주 긴 제목이 들어가도 휴대폰 화면에서 가로로 넘치지 않아야 합니다 '.repeat(2) }), article(b)], notifications: [notification('2026-11-25', 5)] });
  const pr = await fetch(`${admin.url}/api/admin/publish`, { method: 'POST', body: JSON.stringify({}), headers: { 'Content-Type': 'application/json' } });
  expect(pr.status).toBe(200);
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const noH = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lum = (c) => c.match(/\d+/g).slice(0, 3).map(Number).reduce((x, y) => x + y, 0) / 3;
    for (const route of ['/#/ai', '/#/ai/guides']) {
      await page.goto(route); // repository public site
      await expect(T(page, 'ai-home')).toBeVisible();
      expect(await noH()).toBe(true);
      expect(scheme === 'light' ? lum(await bg()) > 200 : lum(await bg()) < 40).toBe(true);
    }
    for (const route of ['/index.html#/ai', `/index.html#/ai/insights/${a}`]) {
      await page.goto(admin.url + route);
      await page.waitForSelector('[data-testid="insight-list"], [data-testid="insight-article"]');
      expect(await noH(), route).toBe(true);
    }
    await page.goto(`${admin.url}/admin/`);
    await expect(T(page, 'admin-grid')).toBeVisible();
    expect(await noH()).toBe(true);
    await T(page, 'edit-toggle').click();
    expect(await noH()).toBe(true);
    await T(page, 'bell').click();
    await T(page, 'notif-card-2026-11-25').click();
    await expect(T(page, 'candidate-modal')).toBeVisible();
    expect(await noH()).toBe(true);
    expect(errors).toEqual([]);
    await ctx.close();

    // desktop audit: <= 4 accent hues, WCAG AA text contrast
    const dctx = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const dp = await dctx.newPage();
    const audit = async (name) => {
      await dp.waitForTimeout(150);
      const r = await auditScreen(dp);
      expect(r.hues.length, `${scheme} ${name}: ${r.hues.join(' | ')}`).toBeLessThanOrEqual(4);
      expect(r.fails, `${scheme} ${name}`).toEqual([]);
    };
    await dp.goto(`${admin.url}/index.html#/ai`);
    await expect(T(dp, 'insight-list')).toBeVisible();
    await audit('ai list');
    await dp.goto(`${admin.url}/index.html#/ai/insights/${a}`);
    await expect(T(dp, 'insight-article')).toBeVisible();
    await audit('ai article');
    await dp.goto(`${admin.url}/admin/`);
    await T(dp, 'edit-toggle').click();
    await T(dp, `admin-card-${a}`).click();
    await audit('admin edit');
    await dctx.close();
  }
});

const TYPES = CATALOG.ai.types;
const typeLabel = (id) => TYPES.find((t) => t.id === id).label;

test('AI-F. candidate dialog: AI type shown as a tag, dropdown changes it, [완료] generates in the chosen format; bundles list every source (Success b)', async ({ page }) => {
  const n = notification('2026-11-27', 3);
  const src = (i) => ({ id: 'claude-help-release-notes', name: 'Claude 도움말 센터 릴리스 노트', role: 'feature', url: `https://support.claude.com/en/articles/12138966-release-notes#2026-11-2${i}`, title: `Claude 릴리스 노트 — November 2${i}, 2026` });
  n.candidates[0] = { ...n.candidates[0], type: 'features', title: 'Claude 신기능 3가지', source: src(4), sources: [src(4), src(2), src(0)], content: 'Monthly recap\n/usage\nInstall as app' };
  n.candidates[1] = { ...n.candidates[1], type: 'guide', title: '새 MCP 도구', content: 'Install it:\nnpx demo-mcp init\nThen run it.' };
  n.candidates[2] = { ...n.candidates[2], type: 'insight', title: '에이전트 설계 개념' };
  admin = await startAdmin({ port: port++, notifications: [n] });
  await page.goto(`${admin.url}/admin/`);
  await T(page, 'bell').click();
  await T(page, 'notif-card-2026-11-27').click();
  await expect(T(page, 'candidate-modal')).toBeVisible();
  // AI's type as a tag, with the dropdown set to the same type
  await expect(T(page, 'candidate-type-tag-c1')).toHaveText(typeLabel('features'));
  await expect(T(page, 'candidate-type-tag-c2')).toHaveText(typeLabel('guide'));
  await expect(T(page, 'candidate-type-tag-c3')).toHaveText(typeLabel('insight'));
  await expect(T(page, 'candidate-type-c2')).toHaveValue('guide');
  expect(await T(page, 'candidate-type-c1').locator('option').allTextContents()).toEqual(TYPES.map((t) => t.label));
  // a bundle lists all of its originals
  await expect(T(page, 'candidate-c1').locator('.cand-source a')).toHaveCount(3);
  await expect(T(page, 'candidate-c1').locator('.cand-source')).toContainText('출처 3개');
  // change c3 insight -> compare, c2 stays guide; the tag follows the dropdown
  await T(page, 'candidate-type-c3').selectOption('compare');
  await expect(T(page, 'candidate-type-tag-c3')).toHaveText(typeLabel('compare'));
  for (const id of ['c1', 'c2', 'c3']) await T(page, `candidate-check-${id}`).check();
  await T(page, 'candidate-done').click();
  await expect(T(page, 'admin-notice')).toContainText('3편');
  const arts = Object.fromEntries(admin.listArticles().map((id) => admin.readArticle(id)).map((a) => [a.candidate.id, a]));
  expect(arts.c1.type).toBe('features');
  expect(arts.c1.sources.map((x) => x.url)).toEqual([src(4).url, src(2).url, src(0).url]);
  expect(arts.c1.features.length).toBe(3);
  expect(arts.c2.type).toBe('guide');
  expect(arts.c2.setup[0].code).toBe('npx demo-mcp init');
  expect(arts.c2.setup[1].code).toBeUndefined(); // the fake's invented command is dropped
  expect(arts.c3.type).toBe('compare');
  expect(arts.c3.table.tools.length).toBeGreaterThan(1);
  expect(arts.c3.core).toBeUndefined();
  // the admin cards show the type tag; the generated guide opens in its own format
  await expect(T(page, `admin-card-${arts.c3.id}`).getByTestId('insight-type')).toHaveText(new RegExp(typeLabel('compare')));
  await T(page, `admin-open-${arts.c2.id}`).click();
  await expect(T(page, 'insight-article')).toHaveAttribute('data-type', 'guide');
  expect(await page.$$eval('.insight-main [data-section]', (els) => els.map((e) => e.dataset.section)))
    .toEqual(['summary', 'audience', 'intro', 'setup', 'prompts', 'pricing', 'cautions', 'sources', 'related']);
});

test('AI-G. each of the four types renders its sections in the fixed order; type tag on cards and article top; official-docs note on guide/features (Success c)', async ({ page }) => {
  const ids = { guide: 'ins-20261120-aaaa01', features: 'ins-20261120-bbbb02', compare: 'ins-20261120-cccc03', insight: 'ins-20261120-dddd04' };
  const legacy = article('ins-20261120-eeee05', { title: '유형 없는 옛 글' }); // made before types: counts as insight
  admin = await startAdmin({
    port: port++,
    articles: [...Object.entries(ids).map(([t, id]) => ({ ...samples[t](id), status: 'active', review: 'done' })), legacy],
    order: [...Object.values(ids), legacy.id],
  });
  const r = await page.request.post(`${admin.url}/api/admin/publish`, { data: {}, headers: { 'Content-Type': 'application/json' } });
  expect(r.status()).toBe(200);
  // published files pass the same format check as validate-content
  for (const [t, id] of Object.entries(ids)) expect(JSON.parse(fs.readFileSync(path.join(admin.content, 'insights', `${id}.json`), 'utf8')).type).toBe(t);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${admin.url}/index.html#/ai`);
  for (const [t, id] of Object.entries(ids)) {
    const tag = T(page, `insight-card-${id}`).getByTestId('insight-type');
    await expect(tag).toHaveAttribute('data-type', t);
    await expect(tag).toContainText(typeLabel(t));
  }
  await expect(T(page, `insight-card-${legacy.id}`).getByTestId('insight-type')).toHaveAttribute('data-type', 'insight');
  const S = CATALOG.ai.sections;
  for (const [t, id] of Object.entries(ids)) {
    await page.goto(`${admin.url}/index.html#/ai/insights/${id}`);
    await expect(T(page, 'insight-article')).toHaveAttribute('data-type', t);
    await expect(page.locator('.insight-hero').getByTestId('insight-type')).toContainText(typeLabel(t));
    const order = await page.$$eval('.insight-main [data-section]', (els) => els.map((e) => e.dataset.section));
    expect(order, t).toEqual(ORDER[t]);
    expect(order, t).toEqual(TYPES.find((x) => x.id === t).sections);
    expect(await page.$$eval('.insight-main .insight-section-title', (els) => els.map((e) => e.textContent)), t).toEqual(ORDER[t].map((k) => S[k]));
    expect(await page.$$eval('.insight-toc-link.level-1', (els) => els.map((e) => e.textContent)), t).toEqual(ORDER[t].map((k) => S[k]));
    await expect(T(page, 'insight-summary3').locator('li')).toHaveCount(3);
    if (t === 'guide' || t === 'features') await expect(T(page, 'insight-official-note')).toHaveText(CATALOG.ai.labels.officialNote);
    else await expect(T(page, 'insight-official-note')).toHaveCount(0);
  }
  // guide: commands as code blocks, in step order
  await page.goto(`${admin.url}/index.html#/ai/insights/${ids.guide}`);
  await expect(T(page, 'insight-setup').locator('li')).toHaveCount(3);
  await expect(T(page, 'insight-setup').locator('code')).toHaveText(['/plugin marketplace add anthropics/claude-code', '/plugin install code-review']);
  // features: per feature what -> who -> how -> caution (missing parts left out)
  await page.goto(`${admin.url}/index.html#/ai/insights/${ids.features}`);
  expect(await T(page, 'insight-feature-1').evaluate((n) => [...n.querySelectorAll('[data-part]')].map((x) => x.dataset.part))).toEqual(['what', 'who', 'how', 'caution']);
  expect(await T(page, 'insight-feature-2').evaluate((n) => [...n.querySelectorAll('[data-part]')].map((x) => x.dataset.part))).toEqual(['what', 'how']);
  expect(await page.$$eval('.insight-toc-link.level-2', (els) => els.map((e) => e.textContent))).toEqual(['구독자 API 크레딧', '/usage 명령']);
  // compare: table header = item + tools, one row per label
  await page.goto(`${admin.url}/index.html#/ai/insights/${ids.compare}`);
  const table = T(page, 'insight-compare-table');
  expect(await table.locator('thead th').allTextContents()).toEqual([S.tableItem, 'Basic Memory', 'SilverBullet', 'Docmost']);
  expect(await table.locator('tbody th').allTextContents()).toEqual(['설치', '라이선스', 'AI 연동']);
  await expect(T(page, 'insight-recommend').locator('li')).toHaveCount(2);
  // an insight without judgment / pitfalls still drops them (unchanged rule)
  await page.goto(`${admin.url}/index.html#/ai/insights/${legacy.id}`);
  await expect(T(page, 'insight-article')).toHaveAttribute('data-type', 'insight');
});

test('AI-H. phone width: compare table and code blocks scroll inside, never the page; light/dark contrast on new parts; admin edits a guide as JSON', async ({ browser }) => {
  test.setTimeout(120_000);
  const ids = { guide: 'ins-20261120-aaaa01', compare: 'ins-20261120-cccc03' };
  const longCode = samples.guide(ids.guide);
  longCode.setup[0].code = '/plugin marketplace add anthropics/claude-code --with-a-very-long-flag-that-does-not-fit-on-a-phone-screen-at-all';
  admin = await startAdmin({ port: port++, articles: [{ ...longCode, status: 'active', review: 'done' }, { ...samples.compare(ids.compare), status: 'active', review: 'done' }] });
  const pr = await fetch(`${admin.url}/api/admin/publish`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  expect(pr.status).toBe(200);
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const id of Object.values(ids)) {
      await page.goto(`${admin.url}/index.html#/ai/insights/${id}`);
      await expect(T(page, 'insight-article')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${scheme} ${id}`).toBe(true);
    }
    expect(errors).toEqual([]);
    await ctx.close();
    const dctx = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const dp = await dctx.newPage();
    for (const id of Object.values(ids)) {
      await dp.goto(`${admin.url}/index.html#/ai/insights/${id}`);
      await expect(T(dp, 'insight-article')).toBeVisible();
      await dp.waitForTimeout(150);
      const res = await auditScreen(dp);
      expect(res.hues.length, `${scheme} ${id}: ${res.hues.join(' | ')}`).toBeLessThanOrEqual(4);
      expect(res.fails, `${scheme} ${id}`).toEqual([]);
    }
    await dctx.close();
  }
  // admin ✎ on a guide: type sections as JSON; a broken JSON is refused with a message; a valid change is saved
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${admin.url}/admin/#/article/${ids.guide}/edit`);
  const box = T(page, 'form-type-json');
  await expect(box).toBeVisible();
  const body = JSON.parse(await box.inputValue());
  expect(Object.keys(body)).toEqual(['audience', 'intro', 'setup', 'prompts', 'pricing', 'alternatives', 'cautions']);
  await box.fill('{ not json');
  await T(page, 'article-save').click();
  await expect(T(page, 'form-error')).toContainText('JSON');
  // a misspelled section name is refused (it would otherwise silently delete "cautions")
  await box.fill(JSON.stringify({ ...body, cauitons: body.cautions }, null, 2));
  await T(page, 'article-save').click();
  await expect(T(page, 'form-error')).toContainText('"cauitons"');
  expect(admin.readArticle(ids.guide).cautions).toEqual(body.cautions);
  body.audience = ['바뀐 대상 독자'];
  delete body.pricing;
  await box.fill(JSON.stringify(body, null, 2));
  await T(page, 'article-save').click();
  await expect(T(page, 'admin-notice')).toContainText('저장했습니다');
  const saved = admin.readArticle(ids.guide);
  expect(saved.audience).toEqual(['바뀐 대상 독자']);
  expect(saved.pricing).toBeUndefined();
  expect(saved.setup.length).toBe(3);
  await ctx.close();
});
