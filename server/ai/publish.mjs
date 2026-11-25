// Publish AI insights: active articles (private store) -> content/insights/ -> npm run build (dist/) -> commit -> push main.
// OCI-2 pulls main every 2 minutes (deploy/README.md). Inactive / pending articles never enter content/ or dist/.
import { readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { validateInsight, toPublished, toIndexItem, computeRelated } from '../../scripts/lib/insight-schema.mjs';

const run = promisify(execFile);
export const PUBLISH_TRAILER = 'AI-Insights-Publish: 1';

async function readCatalog(contentDir) {
  return JSON.parse(await readFile(path.join(contentDir, 'catalog.json'), 'utf8'));
}

/** Copy articles that were published before into the store (keeps them active) — e.g. on a fresh data dir. */
export async function importFromContent(store, contentDir) {
  let index;
  try {
    index = JSON.parse(await readFile(path.join(contentDir, 'insights', 'index.json'), 'utf8'));
  } catch {
    return [];
  }
  const imported = [];
  const order = await store.getOrder();
  for (const item of index.items || []) {
    if (await store.getArticle(item.id)) continue;
    if (await store.isTrashed(item.id)) continue; // deleted in the admin, publish not done yet
    const art = JSON.parse(await readFile(path.join(contentDir, 'insights', `${item.id}.json`), 'utf8'));
    delete art.related;
    await store.saveArticle({ ...art, status: 'active', review: 'done' });
    imported.push(item.id);
  }
  if (imported.length) {
    const ids = (index.items || []).map((i) => i.id);
    await store.saveOrder([...order.filter((id) => !ids.includes(id)), ...ids]);
  }
  return imported;
}

/** Write content/insights/ from the store: only status === 'active', in admin order. */
export async function writeInsightContent(store, contentDir) {
  const catalog = await readCatalog(contentDir);
  const tags = new Set(catalog.ai?.tags || []);
  const order = await store.getOrder();
  const byId = new Map((await store.listArticles()).map((a) => [a.id, a]));
  const active = order.map((id) => byId.get(id)).filter((a) => a && a.status === 'active');

  const out = active.map((a) => toPublished(a, computeRelated(a, active)));
  const errors = out.flatMap((a) => validateInsight(a, { tags, published: true, ctx: `insight(${a.id})` }));
  if (errors.length) throw Object.assign(new Error(`공개할 글에 형식 오류가 있습니다:\n${errors.join('\n')}`), { status: 422 });

  const dir = path.join(contentDir, 'insights');
  await mkdir(dir, { recursive: true });
  const keep = new Set(out.map((a) => `${a.id}.json`));
  for (const f of await readdir(dir)) {
    if (f !== 'index.json' && !keep.has(f)) await rm(path.join(dir, f), { force: true });
  }
  for (const a of out) await writeFile(path.join(dir, `${a.id}.json`), JSON.stringify(a, null, 2) + '\n');
  await writeFile(path.join(dir, 'index.json'), JSON.stringify({ items: out.map(toIndexItem) }, null, 2) + '\n');
  return out.map((a) => a.id);
}

const gitRaw = (repoDir, ...args) => run('git', args, { cwd: repoDir, maxBuffer: 8 * 1024 * 1024 }).then((r) => r.stdout);
const git = (repoDir, ...args) => gitRaw(repoDir, ...args).then((s) => s.trim());

/**
 * Refuse to publish when the push would also ship something the user did not approve here:
 *  - not on main
 *  - commits waiting on main that this publisher did not make (e.g. features awaiting a playtest)
 *  - uncommitted changes in public/, content/ (outside insights), scripts/ that the build would copy into dist/
 */
export async function gitPrecheck(repoDir) {
  const branch = await git(repoDir, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') return `현재 브랜치가 main이 아닙니다(${branch}).`;
  // exact trailer value, not a substring of the message (a normal commit may mention the trailer in prose)
  const log = await git(repoDir, 'log', 'origin/main..HEAD', '--format=%h%x00%(trailers:key=AI-Insights-Publish,valueonly,separator=%x2C)%x1e');
  const foreign = log.split('\x1e').map((x) => x.trim()).filter(Boolean)
    .filter((entry) => entry.split('\0')[1]?.trim() !== '1')
    .map((entry) => entry.split('\0')[0]);
  if (foreign.length) {
    return `아직 push되지 않은 다른 커밋 ${foreign.length}개(${foreign.join(', ')})가 있어 함께 배포될 수 있습니다. 먼저 그 커밋을 확인하고 push한 뒤 다시 [완료]를 누르세요.`;
  }
  // porcelain lines are "XY path": never trim them, the leading status column may be a space
  const dirty = (await gitRaw(repoDir, 'status', '--porcelain', '--', 'public', 'content', 'scripts'))
    .split('\n').filter(Boolean)
    .filter((l) => !l.slice(3).startsWith('content/insights/'));
  if (dirty.length) return `public/·content/·scripts/ 에 커밋되지 않은 변경이 있어 dist/ 에 섞일 수 있습니다: ${dirty.map((l) => l.slice(3)).join(', ')}`;
  return null;
}

/**
 * @param {{ store, repoDir: string, contentDir: string, mode: 'git'|'files', summary?: string }} opts
 * @returns {Promise<{ ok: boolean, published: string[], message: string, commit?: string, pushed?: boolean }>}
 */
export async function publish({ store, repoDir, contentDir, mode = 'git', summary = '' }) {
  if (mode === 'files') {
    const published = await writeInsightContent(store, contentDir);
    const res = { ok: true, published, message: `공개 목록에 ${published.length}편을 반영했습니다(파일만, git 생략).`, at: new Date().toISOString() };
    await store.savePublishState(res);
    return res;
  }

  const blocked = await gitPrecheck(repoDir);
  if (blocked) {
    const res = { ok: false, published: [], message: `변경은 저장했지만 공개 반영은 멈췄습니다. ${blocked}`, at: new Date().toISOString() };
    await store.savePublishState(res);
    return res;
  }

  const published = await writeInsightContent(store, contentDir);
  try {
    await run(process.execPath, ['scripts/validate-content.mjs'], { cwd: repoDir });
    await run(process.execPath, ['scripts/build-dist.mjs'], { cwd: repoDir });
  } catch (err) {
    // Put content/insights back to the last commit so a broken state is never left behind.
    await git(repoDir, 'checkout', '--', 'content/insights', 'dist').catch(() => {});
    await git(repoDir, 'clean', '-fdq', '--', 'content/insights', 'dist').catch(() => {});
    const res = { ok: false, published: [], message: `콘텐츠 검사 또는 빌드가 실패해 content/insights·dist/ 를 되돌렸습니다: ${(err.stderr || err.message).slice(0, 800)}`, at: new Date().toISOString() };
    await store.savePublishState(res);
    return res;
  }

  await git(repoDir, 'add', '--all', '--', 'content/insights', 'dist');
  const staged = await git(repoDir, 'diff', '--cached', '--name-only', '--', 'content/insights', 'dist');
  let commit = null;
  if (staged) {
    const msg = `AI 인사이트 반영: 공개 ${published.length}편${summary ? ` (${summary})` : ''}\n\n관리자 화면 [완료]로 자동 커밋.\n\n${PUBLISH_TRAILER}\n`;
    await git(repoDir, 'commit', '-q', '-m', msg, '--', 'content/insights', 'dist');
    commit = await git(repoDir, 'rev-parse', '--short', 'HEAD');
  }
  const ahead = Number(await git(repoDir, 'rev-list', '--count', 'origin/main..HEAD'));
  if (ahead === 0) {
    const res = { ok: true, published, commit, pushed: false, message: `바뀐 공개 내용이 없습니다(공개 ${published.length}편).`, at: new Date().toISOString() };
    await store.savePublishState(res);
    return res;
  }
  try {
    await git(repoDir, 'push', '-q', 'origin', 'HEAD:main');
  } catch (err) {
    const res = { ok: false, published, commit, pushed: false, message: `커밋(${commit})은 만들었지만 push가 실패했습니다. 다음 [완료] 때 다시 push합니다: ${(err.stderr || err.message).slice(0, 500)}`, at: new Date().toISOString() };
    await store.savePublishState(res);
    return res;
  }
  const res = { ok: true, published, commit, pushed: true, message: `공개 ${published.length}편을 push했습니다. OCI-2가 2분 안에 반영합니다.`, at: new Date().toISOString() };
  await store.savePublishState(res);
  return res;
}
