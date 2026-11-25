#!/usr/bin/env node
// Daily AI insight batch (docs/intent/ai-insights.md): runs on OCI-1 at 07:00 KST (deploy/ai-insights/).
// Collects new items (sources: docs/intent/ai-insights-sources-formats.md), scores them, summarizes a pool with Claude
// Code (Sonnet 5.5), which also picks each candidate's article type and may group tools into a comparison, keeps the
// top 5 and leaves one notification card ("날짜 · 인사이트 N개") for the admin page. Writes only to the private data dir (AI_DATA_DIR).
//   node scripts/ai-batch.mjs            # real run
//   AI_GENERATOR=fake node scripts/ai-batch.mjs
import { readFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, kstDate } from '../server/ai/store.mjs';
import { collect } from '../server/ai/collect.mjs';
import { createGenerator, MODEL } from '../server/ai/generator.mjs';
import { ARTICLE_TYPES } from './lib/insight-schema.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function runBatch({ store, config, catalog, generator, fetchText, now = new Date(), print = console.log }) {
  await store.init();
  const today = kstDate(now);
  const logFile = path.join(store.paths.logs, `batch-${today}.log`);
  const log = (msg) => {
    const line = `${new Date().toISOString()} ${msg}`;
    print(line);
    return appendFile(logFile, `${line}\n`).catch(() => {});
  };
  const pending = [];
  const plog = (m) => pending.push(log(m));

  await log(`batch start (KST ${today}, generator=${generator.kind}${generator.kind === 'claude' ? `/${MODEL}` : ''})`);
  const { pool, newItems, finalize } = await collect({ config, store, fetchText, now, log: plog });
  await Promise.all(pending);
  await log(`collected ${newItems} new items -> pool ${pool.length}`);

  let notification = null;
  let chosen = [];
  if (pool.length > 0) {
    const tags = catalog.ai.tags;
    let summary = null;
    try {
      summary = await generator.summarize(pool, { tags });
      await log(`summarized ${summary.items.length} candidates, ${summary.groups?.length || 0} comparison group(s)${summary.costUsd != null ? ` (cost ~$${summary.costUsd.toFixed(4)})` : ''}`);
    } catch (err) {
      await log(`summarize failed, using original titles and default types: ${err.message}`);
    }
    chosen = pickCandidates(pool, summary, { tags, topN: config.topN ?? 5 });
    notification = await store.saveNotification({ date: today, createdAt: now.toISOString(), candidates: chosen.map(({ members, ...c }) => c) });
    const byType = chosen.reduce((m, c) => ((m[c.type] = (m[c.type] || 0) + 1), m), {});
    await log(`notification ${notification.id}: ${today} · 인사이트 ${chosen.length}개 (${Object.entries(byType).map(([t, n]) => `${t} ${n}`).join(', ')})`);
    for (const c of notification.candidates) await log(`  ${c.id} [${c.type}] ${c.title} <- ${c.sources.map((x) => x.name).join(' + ')}`);
  } else {
    await log('no new candidates today, no notification');
  }

  // Record what was seen only after the notification is safely written.
  const { seenKeys, snapshots } = finalize(chosen.flatMap((c) => c.members));
  const seen = await store.loadSeen();
  const cutoff = now.getTime() - 120 * 24 * 60 * 60 * 1000;
  for (const [k, v] of Object.entries(seen)) if (Date.parse(v) < cutoff) delete seen[k];
  for (const k of seenKeys) seen[k] = seen[k] || now.toISOString();
  await store.saveSeen(seen);
  for (const [id, snap] of snapshots) await store.saveSnapshot(id, snap);
  await log('batch done');
  return { notification, candidates: notification?.candidates || [], logFile };
}

/**
 * Pool + summary -> the day's candidates (at most topN). Valid comparison groups (2–4 single, non-bundle pool items,
 * each used once) replace their members as one 'compare' candidate. Every candidate gets a type (AI's choice,
 * else the source default) and `members` = the pool ids it came from (only those are recorded as seen).
 */
export function pickCandidates(pool, summary, { tags, topN = 5 }) {
  const allowed = new Set(tags);
  const byId = new Map(pool.map((p) => [p.id, p]));
  const sums = new Map((summary?.items || []).map((s) => [s.id, s]));
  const pickTags = (xs) => (xs || []).filter((t) => allowed.has(t)).slice(0, 3);
  const used = new Set();
  const units = [];
  for (const g of summary?.groups || []) {
    // only single tools / products: never a release-note bundle or a release item (features), never one used twice
    const ids = [...new Set((g.ids || []).filter((id) => byId.has(id) && !used.has(id) && !byId.get(id).bundle && byId.get(id).sources.length === 1 && byId.get(id).type !== 'features'))];
    if (ids.length < 2 || ids.length > 4 || !String(g.title || '').trim()) continue;
    ids.forEach((id) => used.add(id));
    const members = ids.map((id) => byId.get(id));
    units.push({
      score: Math.round((Math.max(...members.map((m) => m.score)) + 0.5) * 100) / 100,
      type: 'compare',
      title: String(g.title).trim(),
      summary: String(g.summary || '').trim() || members.map((m) => m.source.title).join(', '),
      tags: pickTags(g.tags),
      publishedAt: members.map((m) => m.publishedAt).filter(Boolean).sort().at(-1) || null,
      source: members[0].source,
      sources: members.map((m) => m.source),
      mentions: [...new Set(members.flatMap((m) => m.mentions))],
      content: members.map((m, k) => `### [${k + 1}] ${m.source.title}\n${m.source.url}\n${m.content.slice(0, 4000)}`).join('\n\n'),
      summaryFallback: false,
      members: ids,
    });
  }
  for (const p of pool) {
    if (used.has(p.id)) continue;
    const s = sums.get(p.id);
    units.push({
      score: p.score,
      type: ARTICLE_TYPES.includes(s?.type) ? s.type : p.type,
      title: s?.title?.trim() || (p.bundle ? `${p.bundle.label} 새 소식 ${p.sources.length}건` : p.source.title),
      summary: s?.summary?.trim() || p.content.slice(0, 240),
      tags: pickTags(s?.tags),
      publishedAt: p.publishedAt,
      source: p.source,
      sources: p.sources,
      mentions: p.mentions,
      content: p.content,
      summaryFallback: !s,
      members: [p.id],
    });
  }
  // The summarizer's type wins (intent: "AI가 후보를 만들 때 정해"), also for a bundle (default 'features');
  // the user can still change it in the dialog.
  return units
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((u, i) => ({ id: `c${i + 1}`, ...u }));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const config = JSON.parse(await readFile(path.join(root, 'server/ai/sources.json'), 'utf8'));
  const catalog = JSON.parse(await readFile(path.join(root, 'content/catalog.json'), 'utf8'));
  try {
    const r = await runBatch({ store: createStore(), config, catalog, generator: createGenerator() });
    console.log(`log: ${r.logFile}`);
  } catch (err) {
    console.error(`batch failed: ${err.stack || err.message}`);
    process.exit(1);
  }
}
