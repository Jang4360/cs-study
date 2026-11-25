// Private data store for AI insights (docs/intent/ai-insights.md).
// Lives OUTSIDE the repository (the GitHub repo is public): candidates, notifications, inactive / pending articles,
// seen-item records and page snapshots. Only active articles are copied into content/insights/ by publish.mjs.
import { mkdir, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export function defaultDataDir() {
  return process.env.AI_DATA_DIR || path.join(os.homedir(), '.local', 'share', 'cs-study', 'ai-insights');
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/;
export function assertSafeId(id) {
  if (typeof id !== 'string' || !SAFE_ID.test(id) || id.includes('..')) throw Object.assign(new Error(`bad id: ${id}`), { status: 400 });
  return id;
}

/** KST calendar date (YYYY-MM-DD) for a Date. */
export function kstDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

// Atomic write: write a temp file then rename, so a crash never leaves half a JSON file.
async function writeJson(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await rename(tmp, file);
}

export function createStore(dataDir = defaultDataDir()) {
  const p = {
    articles: path.join(dataDir, 'articles'),
    trash: path.join(dataDir, 'trash'),
    notifications: path.join(dataDir, 'notifications'),
    snapshots: path.join(dataDir, 'snapshots'),
    logs: path.join(dataDir, 'logs'),
    order: path.join(dataDir, 'order.json'),
    seen: path.join(dataDir, 'seen.json'),
    publish: path.join(dataDir, 'publish.json'),
  };

  async function init() {
    for (const d of [p.articles, p.trash, p.notifications, p.snapshots, p.logs]) await mkdir(d, { recursive: true, mode: 0o700 });
  }

  async function listJson(dir) {
    try {
      return (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  // ----- articles -----
  async function listArticles() {
    const files = await listJson(p.articles);
    return Promise.all(files.map((f) => readJson(path.join(p.articles, f), null))).then((xs) => xs.filter(Boolean));
  }
  const getArticle = (id) => readJson(path.join(p.articles, `${assertSafeId(id)}.json`), null);
  const saveArticle = (a) => writeJson(path.join(p.articles, `${assertSafeId(a.id)}.json`), a);
  async function trashArticle(id) {
    assertSafeId(id);
    await mkdir(p.trash, { recursive: true });
    try {
      await rename(path.join(p.articles, `${id}.json`), path.join(p.trash, `${id}.${Date.now()}.json`));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  /** Was this id deleted in the admin? (so an old copy in content/ is never brought back) */
  async function isTrashed(id) {
    try {
      return (await readdir(p.trash)).some((f) => f.startsWith(`${id}.`));
    } catch {
      return false;
    }
  }

  /** Order = saved order filtered to existing articles; unknown (new) articles go first so they are noticed. */
  async function getOrder() {
    const saved = (await readJson(p.order, { ids: [] })).ids || [];
    const arts = await listArticles();
    const ids = new Set(arts.map((a) => a.id));
    const kept = saved.filter((id) => ids.has(id));
    const keptSet = new Set(kept);
    const fresh = arts.filter((a) => !keptSet.has(a.id)).sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || '')).map((a) => a.id);
    return [...fresh, ...kept];
  }
  const saveOrder = (ids) => writeJson(p.order, { ids });

  // ----- notifications (one per batch run; "날짜 · 인사이트 N개") -----
  async function listNotifications() {
    const files = await listJson(p.notifications);
    const all = await Promise.all(files.map((f) => readJson(path.join(p.notifications, f), null)));
    return all.filter(Boolean).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  const getNotification = (id) => readJson(path.join(p.notifications, `${assertSafeId(id)}.json`), null);
  async function saveNotification(n) {
    let id = n.id || n.date;
    if (!n.id) {
      const existing = new Set((await listJson(p.notifications)).map((f) => f.slice(0, -5)));
      for (let k = 2; existing.has(id); k++) id = `${n.date}-${k}`;
    }
    const out = { ...n, id: assertSafeId(id) };
    await writeJson(path.join(p.notifications, `${out.id}.json`), out);
    return out;
  }
  const removeNotification = (id) => rm(path.join(p.notifications, `${assertSafeId(id)}.json`), { force: true });

  // ----- batch state -----
  const loadSeen = () => readJson(p.seen, {});
  const saveSeen = (seen) => writeJson(p.seen, seen);
  const loadSnapshot = (sourceId) => readJson(path.join(p.snapshots, `${assertSafeId(sourceId)}.json`), null);
  const saveSnapshot = (sourceId, snap) => writeJson(path.join(p.snapshots, `${assertSafeId(sourceId)}.json`), snap);
  const loadPublishState = () => readJson(p.publish, null);
  const savePublishState = (s) => writeJson(p.publish, s);

  return {
    dataDir, paths: p, init,
    listArticles, getArticle, saveArticle, trashArticle, isTrashed, getOrder, saveOrder,
    listNotifications, getNotification, saveNotification, removeNotification,
    loadSeen, saveSeen, loadSnapshot, saveSnapshot, loadPublishState, savePublishState,
  };
}

export function newArticleId(date = kstDate()) {
  return `ins-${date.replaceAll('-', '')}-${randomBytes(3).toString('hex')}`;
}
