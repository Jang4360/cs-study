// Starts a throwaway admin server (server/admin.mjs) on a temp data dir + temp copy of content/,
// with the fake generator, no network fetch and file-only publish (no git). Owned by Claude.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');

function article(id, over = {}) {
  return {
    id,
    title: `인사이트 ${id}`,
    tags: ['Claude'],
    sourceDate: '2026-11-20',
    createdAt: '2026-11-21',
    summary3: [`${id} 첫째 줄`, `${id} 둘째 줄`, `${id} 셋째 줄`],
    what: ['무엇이 나왔는지 정리한 문단입니다.'],
    why: ['왜 중요한지 정리한 문단입니다.'],
    core: [
      { heading: '첫 번째 핵심', paragraphs: ['핵심 문단 하나. '.repeat(30)], bullets: ['항목 가', '항목 나'] },
      { heading: '두 번째 핵심', paragraphs: ['핵심 문단 둘. '.repeat(30)], bullets: [] },
    ],
    judgment: { use: ['이럴 때 씁니다.'], avoid: ['이럴 때는 쓰지 않습니다.'] },
    pitfalls: ['원문이 밝힌 주의점입니다.'],
    sources: [
      { title: 'Claude Code 릴리스', url: 'https://github.com/anthropics/claude-code/releases' },
      { title: 'Claude Code 문서', url: 'https://code.claude.com/docs' },
    ],
    status: 'active',
    review: 'done',
    ...over,
  };
}

function notification(date, n = 5) {
  return {
    id: date,
    date,
    createdAt: `${date}T07:00:00.000Z`,
    candidates: Array.from({ length: n }, (_, i) => ({
      id: `c${i + 1}`,
      title: `후보 제목 ${i + 1}`,
      summary: `후보 ${i + 1}의 요약입니다.`,
      tags: ['Codex'],
      score: 5 - i,
      publishedAt: '2026-11-24',
      source: { id: 'codex-releases', name: 'OpenAI Codex 릴리스', role: 'tool', url: `https://github.com/openai/codex/releases/tag/v0.${i + 1}`, title: `Codex CLI 0.${i + 1}` },
      content: `원문 발췌 ${i + 1}`,
    })),
  };
}

/**
 * @param {{ port: number, articles?: object[], order?: string[], notifications?: object[], published?: boolean }} opts
 */
async function startAdmin({ port, articles = [], order = null, notifications = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-study-admin-'));
  const data = path.join(dir, 'data');
  const content = path.join(dir, 'content');
  fs.cpSync(path.join(ROOT, 'content'), content, { recursive: true });
  for (const sub of ['articles', 'notifications']) fs.mkdirSync(path.join(data, sub), { recursive: true });
  for (const a of articles) fs.writeFileSync(path.join(data, 'articles', `${a.id}.json`), JSON.stringify(a));
  if (order) fs.writeFileSync(path.join(data, 'order.json'), JSON.stringify({ ids: order }));
  for (const n of notifications) fs.writeFileSync(path.join(data, 'notifications', `${n.id}.json`), JSON.stringify(n));

  const child = spawn(process.execPath, ['server/admin.mjs'], {
    cwd: ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), AI_DATA_DIR: data, AI_CONTENT_DIR: content, AI_GENERATOR: 'fake', AI_PUBLISH: 'files', AI_FETCH: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`admin did not start: ${log}`)), 10000);
    const on = (d) => {
      log += d;
      if (log.includes('AI insights admin on')) {
        clearTimeout(t);
        resolve();
      }
    };
    child.stdout.on('data', on);
    child.stderr.on('data', on);
    child.on('exit', (code) => reject(new Error(`admin exited ${code}: ${log}`)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    dir, data, content,
    readArticle: (id) => JSON.parse(fs.readFileSync(path.join(data, 'articles', `${id}.json`), 'utf8')),
    articleExists: (id) => fs.existsSync(path.join(data, 'articles', `${id}.json`)),
    listArticles: () => fs.readdirSync(path.join(data, 'articles')).map((f) => f.replace(/\.json$/, '')),
    index: () => JSON.parse(fs.readFileSync(path.join(content, 'insights', 'index.json'), 'utf8')),
    contentFiles: () => fs.readdirSync(path.join(content, 'insights')),
    async stop() {
      child.kill('SIGTERM');
      await new Promise((r) => (child.exitCode !== null ? r() : child.on('exit', r)));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

module.exports = { startAdmin, article, notification };
