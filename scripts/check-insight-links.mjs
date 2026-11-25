#!/usr/bin/env node
// Link check for published insights (docs/intent/ai-insights.md Success d): every source URL in content/insights
// (or a given content dir) must answer 2xx/3xx. Runs on OCI-1 only, never in the public site.
//   node scripts/check-insight-links.mjs [contentDir]
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = path.resolve(process.argv[2] || path.join(root, 'content'));
const index = JSON.parse(await readFile(path.join(contentDir, 'insights', 'index.json'), 'utf8'));
const urls = new Map();
for (const item of index.items) {
  const a = JSON.parse(await readFile(path.join(contentDir, 'insights', `${item.id}.json`), 'utf8'));
  for (const s of a.sources) urls.set(s.url, [...(urls.get(s.url) || []), a.id]);
}
let bad = 0;
for (const [url, ids] of urls) {
  let status = 0;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    // GET (not HEAD): several sites answer HEAD with 403/405 although the page is fine.
    const res = await fetch(url, { redirect: 'follow', signal: ctl.signal, headers: { 'User-Agent': 'cs-study-link-check/1.0' } });
    status = res.status;
    await res.body?.cancel();
  } catch (err) {
    status = `ERR ${err.cause?.code || err.name}`;
  } finally {
    clearTimeout(t);
  }
  const ok = typeof status === 'number' && status < 400;
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${status} ${url} (${ids.join(', ')})`);
}
console.log(`${urls.size} links, ${bad} bad`);
process.exit(bad ? 1 : 0);
