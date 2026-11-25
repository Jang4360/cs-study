#!/usr/bin/env node
// Daily AI insight batch (docs/intent/ai-insights.md): runs on OCI-1 at 07:00 KST (deploy/ai-insights/).
// Collects new items, scores them, keeps the top 5, summarizes them with Claude Code (Sonnet 5.5) and leaves one
// notification card ("날짜 · 인사이트 N개") for the admin page. Writes only to the private data dir (AI_DATA_DIR).
//   node scripts/ai-batch.mjs            # real run
//   AI_GENERATOR=fake node scripts/ai-batch.mjs
import { readFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, kstDate } from '../server/ai/store.mjs';
import { collect } from '../server/ai/collect.mjs';
import { createGenerator, MODEL } from '../server/ai/generator.mjs';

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
  const { candidates, newItems, seenKeys, snapshots } = await collect({ config, store, fetchText, now, log: plog });
  await Promise.all(pending);
  await log(`collected ${newItems} new items -> top ${candidates.length}`);

  let notification = null;
  if (candidates.length > 0) {
    const tags = catalog.ai.tags;
    let summaries = new Map();
    try {
      const { items, costUsd } = await generator.summarize(candidates, { tags });
      summaries = new Map(items.map((s) => [s.id, s]));
      await log(`summarized ${items.length} candidates${costUsd != null ? ` (cost ~$${costUsd.toFixed(4)})` : ''}`);
    } catch (err) {
      await log(`summarize failed, using original titles: ${err.message}`);
    }
    const allowed = new Set(tags);
    const out = candidates.map((c) => {
      const s = summaries.get(c.id);
      return {
        ...c,
        title: s?.title?.trim() || c.source.title,
        summary: s?.summary?.trim() || c.content.slice(0, 240),
        tags: (s?.tags || []).filter((t) => allowed.has(t)).slice(0, 3),
        summaryFallback: !s,
      };
    });
    notification = await store.saveNotification({ date: today, createdAt: now.toISOString(), candidates: out });
    await log(`notification ${notification.id}: ${today} · 인사이트 ${out.length}개`);
  } else {
    await log('no new candidates today, no notification');
  }

  // Record what was seen only after the notification is safely written.
  const seen = await store.loadSeen();
  const cutoff = now.getTime() - 120 * 24 * 60 * 60 * 1000;
  for (const [k, v] of Object.entries(seen)) if (Date.parse(v) < cutoff) delete seen[k];
  for (const k of seenKeys) seen[k] = seen[k] || now.toISOString();
  await store.saveSeen(seen);
  for (const [id, snap] of snapshots) await store.saveSnapshot(id, snap);
  await log('batch done');
  return { notification, candidates: notification?.candidates || [], logFile };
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
