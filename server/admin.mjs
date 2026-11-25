// Admin server for AI insights (docs/intent/ai-insights.md "관리자 화면"). OCI-1 only, bound to the Tailscale
// address via HOST/PORT (never 0.0.0.0). No login: access is limited by the network (out of scope: accounts).
// Serves the admin page (admin/), the public screens (public/ + content/ for preview and shared modules) and a JSON API.
//
//   HOST=100.111.173.69 PORT=8792 node server/admin.mjs
// env: AI_DATA_DIR (private store, default ~/.local/share/cs-study/ai-insights), AI_CONTENT_DIR (default content/),
//      AI_GENERATOR=claude|fake, AI_PUBLISH=git|files (files = write content/ only; used by tests),
//      AI_FETCH=off (tests: never fetch the original page while generating)
import http from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, kstDate, newArticleId, assertSafeId } from './ai/store.mjs';
import { createGenerator, assembleArticle } from './ai/generator.mjs';
import { publish, importFromContent } from './ai/publish.mjs';
import { pageText } from './ai/feeds.mjs';
import { safeFetchText } from './ai/net.mjs';
import { validateInsight, ARTICLE_TYPES, ALL_TYPE_FIELDS, TYPE_FIELDS, typeOf } from '../scripts/lib/insight-schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ADMIN_DIR = path.join(ROOT, 'admin');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Cache-Control': 'no-store',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': buf.length, ...SECURITY_HEADERS });
  res.end(buf);
}

async function readBody(req, limit = 1024 * 1024) {
  const type = req.headers['content-type'] || '';
  if (!type.startsWith('application/json')) throw new HttpError(415, 'Content-Type must be application/json');
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

async function serveFile(res, baseDir, rel, method) {
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    throw new HttpError(400, 'Bad Request');
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.startsWith('/') || decoded.split('/').includes('..')) throw new HttpError(400, 'Bad Request');
  const file = path.resolve(baseDir, decoded || 'index.html');
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) throw new HttpError(400, 'Bad Request');
  try {
    const [realBase, realFile] = await Promise.all([realpath(baseDir), realpath(file)]);
    if (!realFile.startsWith(realBase + path.sep)) throw new HttpError(403, 'Forbidden');
    const st = await stat(realFile);
    if (!st.isFile()) throw new HttpError(404, 'Not Found');
    const type = MIME[path.extname(realFile).toLowerCase()] || 'application/octet-stream';
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, ...SECURITY_HEADERS });
      res.end();
      return;
    }
    send(res, 200, await readFile(realFile), type);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') throw new HttpError(404, 'Not Found');
    throw err;
  }
}

/** Old notifications (before types) have no `sources`/`type`: read them as one source, 'insight'. */
export function candidateSources(c) {
  return Array.isArray(c.sources) && c.sources.length ? c.sources : [c.source];
}

/**
 * Generate articles for the checked candidates; unchecked ones are dropped. Failed ones stay on the notification.
 * `types` = the type chosen in the dialog per candidate id (falls back to the AI's type, then 'insight').
 */
export async function completeNotification({ store, notificationId, selected, types = {}, generator, fetchText, catalog, today = kstDate() }) {
  const n = await store.getNotification(notificationId);
  if (!n) throw new HttpError(404, 'notification not found');
  const chosen = n.candidates.filter((c) => selected.includes(c.id));
  const created = [];
  const failed = [];
  for (const raw of chosen) {
    const type = ARTICLE_TYPES.includes(types[raw.id]) ? types[raw.id] : ARTICLE_TYPES.includes(raw.type) ? raw.type : 'insight';
    const cand = { ...raw, sources: candidateSources(raw), notification: n.id };
    try {
      // Read the originals once more for the full text. A URL with #anchor is one dated section of a long changelog
      // page: fetching it would bring the whole page, so its text stays the section extracted by the batch (content).
      const parts = [];
      for (const src of cand.sources.slice(0, 8)) {
        if (src.url.includes('#')) continue;
        let text = '';
        try {
          const res = await fetchText(src.url, { userAgent: 'cs-study-insights-batch/1.0' });
          text = res.status === 200 ? pageText(res.body, { keepLinks: true }) : '';
        } catch {
          // keep the feed excerpt
        }
        parts.push({ src, text });
      }
      const excerpt = cand.content || '';
      let sourceText;
      if (cand.sources.length === 1) {
        const page = parts[0]?.text || '';
        sourceText = page.length > Math.max(600, excerpt.length) ? page : excerpt;
      } else {
        // bundle / comparison: the per-source excerpts first, then the full pages that could be read
        const read = parts.filter((p) => p.text.length > 600);
        const per = Math.floor(Math.max(0, 40000 - excerpt.length) / Math.max(1, read.length));
        sourceText = [excerpt, ...read.map((p) => `### ${p.src.title}\n${p.src.url}\n${p.text.slice(0, per)}`)].filter(Boolean).join('\n\n');
      }
      const { draft } = await generator.article(cand, sourceText, { tags: catalog.ai.tags, type });
      const art = assembleArticle(draft, cand, { id: newArticleId(today), today, tags: catalog.ai.tags, sourceText, type });
      const errs = validateInsight(art, { tags: new Set(catalog.ai.tags) });
      if (errs.length) throw new Error(errs.join('; '));
      await store.saveArticle(art);
      created.push(art.id);
    } catch (err) {
      failed.push({ id: raw.id, title: raw.title, type, error: err.message.slice(0, 300) });
    }
  }
  if (failed.length === 0) await store.removeNotification(n.id);
  else {
    const failedById = new Map(failed.map((f) => [f.id, f]));
    await store.saveNotification({
      ...n,
      candidates: n.candidates.filter((c) => failedById.has(c.id)).map((c) => ({ ...c, type: failedById.get(c.id).type, lastError: failedById.get(c.id).error })),
    });
  }
  return { created, failed };
}

// Common fields + every type's own fields; validateInsight refuses fields that do not belong to the article's type.
const EDITABLE = ['title', 'tags', 'sourceDate', 'summary3', 'sources', ...ALL_TYPE_FIELDS];

export function createAdminServer({
  store = createStore(),
  contentDir = process.env.AI_CONTENT_DIR || path.join(ROOT, 'content'),
  repoDir = ROOT,
  generator = createGenerator(),
  publishMode = process.env.AI_PUBLISH || 'git',
  fetchText = process.env.AI_FETCH === 'off' ? async () => ({ status: 0, body: '' }) : safeFetchText,
  allowedHosts = null,
} = {}) {
  let chain = Promise.resolve();
  const exclusive = (fn) => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  };
  const catalog = () => readFile(path.join(contentDir, 'catalog.json'), 'utf8').then(JSON.parse);
  const ready = store.init().then(() => importFromContent(store, contentDir));

  async function state() {
    const [arts, order, notes, pub] = await Promise.all([store.listArticles(), store.getOrder(), store.listNotifications(), store.loadPublishState()]);
    const byId = new Map(arts.map((a) => [a.id, a]));
    return {
      articles: order.map((id) => byId.get(id)).filter(Boolean).map((a) => ({
        id: a.id, type: typeOf(a), title: a.title, tags: a.tags, sourceDate: a.sourceDate, createdAt: a.createdAt,
        summary: a.summary3?.[0] || '', source: a.sources?.[0] || null, status: a.status, review: a.review,
      })),
      notifications: notes.map((n) => ({ id: n.id, date: n.date, count: n.candidates.length })),
      publish: pub,
      publishMode,
      typeFields: TYPE_FIELDS,
    };
  }

  async function api(req, res, parts) {
    const m = req.method;
    if (m === 'GET' && parts[0] === 'state') return send(res, 200, await state());
    if (parts[0] === 'notifications' && parts[1]) {
      const id = assertSafeId(parts[1]);
      if (m === 'GET' && parts.length === 2) {
        const n = await store.getNotification(id);
        if (!n) throw new HttpError(404, 'notification not found');
        return send(res, 200, { ...n, candidates: n.candidates.map(({ content, ...c }) => ({ ...c, type: ARTICLE_TYPES.includes(c.type) ? c.type : 'insight', sources: candidateSources(c) })) });
      }
      if (m === 'POST' && parts[2] === 'complete') {
        const body = await readBody(req);
        if (!Array.isArray(body.selected) || !body.selected.every((s) => typeof s === 'string')) throw new HttpError(400, 'selected must be a string array');
        const types = body.types ?? {};
        if (typeof types !== 'object' || Array.isArray(types) || !Object.values(types).every((t) => ARTICLE_TYPES.includes(t))) {
          throw new HttpError(400, `types must map candidate ids to one of ${ARTICLE_TYPES.join(', ')}`);
        }
        const cat = await catalog();
        const r = await exclusive(() => completeNotification({ store, notificationId: id, selected: body.selected, types, generator, fetchText, catalog: cat }));
        return send(res, 200, r);
      }
    }
    if (parts[0] === 'articles' && parts[1]) {
      const id = assertSafeId(parts[1]);
      if (m === 'GET') {
        const a = await store.getArticle(id);
        if (!a) throw new HttpError(404, 'article not found');
        return send(res, 200, a);
      }
      if (m === 'PUT') {
        const body = await readBody(req);
        const cat = await catalog();
        const r = await exclusive(async () => {
          const a = await store.getArticle(id);
          if (!a) throw new HttpError(404, 'article not found');
          const next = { ...a };
          for (const k of EDITABLE) if (body[k] !== undefined) next[k] = body[k];
          for (const k of ALL_TYPE_FIELDS) if (body[k] === null) delete next[k];
          next.review = 'done';
          next.updatedAt = new Date().toISOString();
          const errs = validateInsight(next, { tags: new Set(cat.ai.tags) });
          if (errs.length) throw new HttpError(422, errs.join('\n'));
          await store.saveArticle(next);
          return next;
        });
        return send(res, 200, r);
      }
    }
    if (m === 'POST' && parts[0] === 'publish') {
      const body = await readBody(req);
      const r = await exclusive(async () => {
        const arts = await store.listArticles();
        const ids = new Set(arts.map((a) => a.id));
        const del = new Set((body.delete || []).filter((x) => ids.has(x)));
        const status = body.status && typeof body.status === 'object' ? body.status : {};
        for (const a of arts) {
          if (del.has(a.id)) {
            await store.trashArticle(a.id);
            continue;
          }
          const s = status[a.id];
          if ((s === 'active' || s === 'inactive') && s !== a.status) {
            await store.saveArticle({ ...a, status: s, review: s === 'active' ? 'done' : a.review });
          }
        }
        if (Array.isArray(body.order)) {
          const order = [...new Set(body.order.filter((x) => typeof x === 'string' && ids.has(x) && !del.has(x)))];
          const rest = (await store.getOrder()).filter((x) => !order.includes(x));
          await store.saveOrder([...order, ...rest]);
        }
        return publish({ store, repoDir, contentDir, mode: publishMode, summary: del.size ? `삭제 ${del.size}` : '' });
      });
      return send(res, r.ok ? 200 : 409, { ...r, state: await state() });
    }
    throw new HttpError(404, 'Not Found');
  }

  const server = http.createServer(async (req, res) => {
    try {
      await ready;
      // DNS-rebinding / cross-site guard: Host must be ours; writes must come from our own origin.
      const host = req.headers.host || '';
      if (allowedHosts && !allowedHosts.includes(host)) throw new HttpError(421, 'Misdirected Request');
      const url = new URL(req.url || '/', 'http://x');
      const parts = url.pathname.split('/').filter(Boolean);
      const isWrite = !['GET', 'HEAD'].includes(req.method);
      if (isWrite) {
        const origin = req.headers.origin;
        if (origin && origin !== `http://${host}`) throw new HttpError(403, 'cross-origin write refused');
        if (parts[0] !== 'api') throw new HttpError(405, 'Method Not Allowed');
      }
      if (parts[0] === 'api' && parts[1] === 'admin') return await api(req, res, parts.slice(2));
      if (url.pathname === '/') {
        res.writeHead(302, { Location: '/admin/', ...SECURITY_HEADERS });
        res.end();
        return;
      }
      if (parts[0] === 'admin') {
        if (url.pathname === '/admin') {
          res.writeHead(302, { Location: '/admin/', ...SECURITY_HEADERS });
          res.end();
          return;
        }
        return await serveFile(res, ADMIN_DIR, parts.slice(1).join('/'), req.method);
      }
      if (parts[0] === 'content') return await serveFile(res, contentDir, parts.slice(1).join('/'), req.method);
      return await serveFile(res, PUBLIC_DIR, parts.join('/'), req.method);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal Server Error' : err.message });
    }
  });
  server.requestTimeout = 0; // article generation can take minutes
  server.ready = ready;
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8792);
  if (host === '0.0.0.0' || host === '::' || host === '') {
    console.error(`Refusing to bind to wildcard address (${host}). Set HOST to the Tailscale IP or 127.0.0.1.`);
    process.exit(1);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`Invalid PORT: ${process.env.PORT}`);
    process.exit(1);
  }
  const allowed = [`${host}:${port}`];
  if (host === '127.0.0.1') allowed.push(`localhost:${port}`);
  const server = createAdminServer({ allowedHosts: allowed });
  server.listen(port, host, () => {
    console.log(`AI insights admin on http://${host}:${port}/admin/ (data: ${process.env.AI_DATA_DIR || '~/.local/share/cs-study/ai-insights'}, publish: ${process.env.AI_PUBLISH || 'git'})`);
  });
}
