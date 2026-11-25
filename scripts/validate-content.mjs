import { readFile, access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateExperience } from './lib/experience-schema.mjs';
import { validateInsight, validateTypeCatalog, toIndexItem } from './lib/insight-schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// optional argument: another content dir with the same layout (tests check a copy with sample insights)
const CONTENT_DIR = path.resolve(process.argv[2] || path.resolve(__dirname, '../content'));

const errors = [];

function fail(msg) {
  errors.push(msg);
}

async function fileExists(absPath) {
  try {
    await access(absPath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(relPath) {
  const absPath = path.resolve(CONTENT_DIR, relPath);
  if (!absPath.startsWith(CONTENT_DIR + path.sep)) {
    fail(`Path escapes content/: ${relPath}`);
    return null;
  }
  if (!(await fileExists(absPath))) {
    fail(`Missing file referenced in catalog: content/${relPath}`);
    return null;
  }
  try {
    const raw = await readFile(absPath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    fail(`Invalid JSON in content/${relPath}: ${err.message}`);
    return null;
  }
}

const REQUIRED_TOPIC_FIELDS = [
  'id', 'domain', 'order', 'title', 'summary', 'minutes', 'keyword',
  'prerequisites', 'definition', 'why', 'flow', 'misconceptions',
  'inPractice', 'checks', 'terms', 'relatedIncidents', 'sources',
];

async function validateTopics(catalog, validDomains) {
  const catalogTopics = Array.isArray(catalog.learn?.topics) ? catalog.learn.topics : [];
  const catalogTopicSet = new Set(catalogTopics);
  if (catalogTopicSet.size !== catalogTopics.length) {
    fail('catalog.json: duplicate topic ids in learn.topics');
  }

  // Verify 1:1 with content/topics/*.json
  const topicsDir = path.resolve(CONTENT_DIR, 'topics');
  let diskFiles = [];
  try {
    diskFiles = (await readdir(topicsDir)).filter((f) => f.endsWith('.json')).sort();
  } catch (err) {
    fail(`Cannot read content/topics directory: ${err.message}`);
    return catalogTopicSet;
  }

  const diskIds = new Set(diskFiles.map((f) => f.slice(0, -'.json'.length)));
  for (const id of catalogTopics) {
    if (!diskIds.has(id)) {
      fail(`catalog.learn.topics references "${id}" but content/topics/${id}.json does not exist`);
    }
  }
  for (const id of diskIds) {
    if (!catalogTopicSet.has(id)) {
      fail(`content/topics/${id}.json exists on disk but is missing from catalog.learn.topics`);
    }
  }

  for (const id of catalogTopics) {
    const topic = await readJson(`topics/${id}.json`);
    if (!topic) continue;
    const ctx = `topic(${id})`;

    for (const field of REQUIRED_TOPIC_FIELDS) {
      if (topic[field] === undefined || topic[field] === null) {
        fail(`${ctx}: missing required field "${field}"`);
      }
    }
    if (topic.id !== id) {
      fail(`${ctx}: topic.id "${topic.id}" does not match filename "${id}"`);
    }
    if (!validDomains.has(topic.domain)) {
      fail(`${ctx}: domain "${topic.domain}" is not one of the 5 valid domains`);
    }
    if (typeof topic.order !== 'number' || !Number.isFinite(topic.order)) {
      fail(`${ctx}: order must be a finite number`);
    }
    if (typeof topic.minutes !== 'number' || topic.minutes <= 0) {
      fail(`${ctx}: minutes must be a positive number`);
    }
    if (!Array.isArray(topic.prerequisites)) {
      fail(`${ctx}: prerequisites must be an array`);
    } else {
      for (const pre of topic.prerequisites) {
        if (!catalogTopicSet.has(pre)) {
          fail(`${ctx}: prerequisite "${pre}" not in catalog.learn.topics`);
        }
      }
    }
    if (!topic.flow || typeof topic.flow !== 'object' || !Array.isArray(topic.flow.steps) || topic.flow.steps.length === 0) {
      fail(`${ctx}: flow must have a non-empty steps array`);
    }
    if (!Array.isArray(topic.checks)) {
      fail(`${ctx}: checks must be an array`);
    } else {
      const checkIds = new Set();
      for (const chk of topic.checks) {
        const chkCtx = `${ctx}.check(${chk.id || '?'})`;
        if (!chk.id) fail(`${chkCtx}: missing id`);
        else if (checkIds.has(chk.id)) fail(`${chkCtx}: duplicate check id`);
        else checkIds.add(chk.id);

        const optIds = new Set((chk.options || []).map((o) => o.id));
        if (!optIds.has(chk.answer)) {
          fail(`${chkCtx}: answer "${chk.answer}" not in options`);
        }
      }
    }
  }

  return catalogTopicSet;
}

async function main() {
  // Paper check mode: validate one experience-v1 draft outside content/ (e.g. docs/incidents-wip/<id>/experience.json)
  const expIdx = process.argv.indexOf('--experience');
  if (expIdx !== -1) {
    const file = process.argv[expIdx + 1];
    if (!file) {
      fail('--experience needs a file path');
      reportAndExit();
      return;
    }
    const catalog = await readJson('catalog.json');
    const domains = new Set((catalog?.domains || []).map((d) => d.id));
    let inc = null;
    try {
      inc = JSON.parse(await readFile(path.resolve(file), 'utf-8'));
    } catch (err) {
      fail(`Cannot read ${file}: ${err.message}`);
    }
    if (inc) {
      for (const e of validateExperience(inc, { domains, topics: null, ctx: `experience(${file})` })) fail(e);
    }
    reportAndExit();
    return;
  }

  const catalog = await readJson('catalog.json');
  if (!catalog) {
    reportAndExit();
    return;
  }

  if (!Array.isArray(catalog.domains) || catalog.domains.length !== 5) {
    fail('catalog.json: domains must have 5 entries');
  }
  const validDomains = new Set((catalog.domains || []).map((d) => d.id));
  if (validDomains.size !== (catalog.domains || []).length) {
    fail('catalog.json: duplicate domain ids');
  }

  const catalogTopicSet = await validateTopics(catalog, validDomains);

  const comp = catalog.competency;
  if (!comp || !Number.isFinite(comp.learnPoints) || !Number.isFinite(comp.maxPerDomain) || typeof comp.rule !== 'string') {
    fail('catalog.json: competency needs rule (string), learnPoints, maxPerDomain');
  }

  // Quest stages: every stage is a published experience-v1 incident file
  const stages = Array.isArray(catalog.quest?.stages) ? catalog.quest.stages : [];
  if (stages.length === 0) {
    fail('catalog.json: quest.stages must be a non-empty array');
  }

  const seenStageIds = new Set();
  const publishedIncidents = new Set();
  for (const stage of stages) {
    const stageCtx = `catalog.quest.stage(${stage.id || '?'})`;
    if (!stage.id) {
      fail(`${stageCtx}: missing id`);
      continue;
    }
    if (seenStageIds.has(stage.id)) fail(`${stageCtx}: duplicate stage id`);
    seenStageIds.add(stage.id);
    if (!stage.file) {
      fail(`${stageCtx}: file is required (unpublished stages are not listed)`);
      continue;
    }
    const inc = await readJson(stage.file);
    if (!inc) continue;
    if (inc.id !== stage.id) fail(`${stageCtx}: file id "${inc.id}" does not match stage id`);
    publishedIncidents.add(stage.id);
    for (const e of validateExperience(inc, { domains: validDomains, topics: catalogTopicSet, ctx: `incident(${stage.file})`, requireMotion: true })) {
      fail(e);
    }
  }

  // Incident files on disk must all be listed in the catalog (no stray drafts in content/)
  try {
    const files = await readdir(path.join(CONTENT_DIR, 'incidents'));
    for (const f of files) {
      const listed = stages.some((s) => s.file === `incidents/${f}`);
      if (!listed) fail(`content/incidents/${f} is not listed in catalog.quest.stages (drafts belong in docs/incidents-wip/)`);
    }
  } catch {
    // no incidents dir
  }

  // Topic relatedIncidents must point at published incidents
  for (const tid of catalogTopicSet) {
    const topic = await readJson(`topics/${tid}.json`);
    for (const src of topic?.sources || []) {
      if (typeof src?.url !== 'string' || !src.url.startsWith('https://')) fail(`topic(${tid}).sources: url "${src?.url}" must start with https://`);
    }
    for (const incId of topic?.relatedIncidents || []) {
      if (!publishedIncidents.has(incId)) fail(`topic(${tid}).relatedIncidents: "${incId}" is not a published incident`);
    }
  }

  await validateInsights(catalog);

  reportAndExit();
}

// AI insights (docs/intent/ai-insights.md): content/insights/ holds only active, published articles.
// Each article is checked against its type's format (sections required / optional, no other type's fields).
// index.json lists them in display order; every file must be listed (inactive or pending drafts stay outside content/).
async function validateInsights(catalog) {
  const ai = catalog.ai;
  if (!ai || !Array.isArray(ai.tabs) || !Array.isArray(ai.tags) || !ai.sections || !ai.labels) {
    fail('catalog.json: ai needs tabs, tags, sections, labels');
    return;
  }
  // article types: catalog order must be the format order of docs/intent/ai-insights-sources-formats.md (TYPE_FORMATS)
  for (const e of validateTypeCatalog(ai)) fail(e);
  const tags = new Set(ai.tags);
  const index = await readJson('insights/index.json');
  if (!index) return;
  if (!Array.isArray(index.items)) {
    fail('content/insights/index.json: items must be an array');
    return;
  }
  const ids = index.items.map((it) => it?.id);
  if (new Set(ids).size !== ids.length) fail('content/insights/index.json: duplicate ids');
  const listed = new Set(ids);
  let files = [];
  try {
    files = (await readdir(path.join(CONTENT_DIR, 'insights'))).filter((f) => f !== 'index.json');
  } catch {
    files = [];
  }
  for (const f of files) {
    if (!f.endsWith('.json') || !listed.has(f.slice(0, -5))) {
      fail(`content/insights/${f} is not listed in index.json (inactive or draft articles must stay outside content/)`);
    }
  }
  for (const item of index.items) {
    const ctx = `insight(${item?.id || '?'})`;
    const art = await readJson(`insights/${item.id}.json`);
    if (!art) continue;
    if (art.id !== item.id) fail(`${ctx}: file id "${art.id}" does not match index`);
    for (const e of validateInsight(art, { tags, published: true, ctx })) fail(e);
    for (const r of art.related || []) if (!listed.has(r)) fail(`${ctx}: related "${r}" is not a published insight`);
    try {
      if (JSON.stringify(toIndexItem(art)) !== JSON.stringify(item)) fail(`${ctx}: index.json card is out of date with the article file`);
    } catch {
      // already reported by validateInsight
    }
  }
}

function reportAndExit() {
  if (errors.length > 0) {
    console.error(`Content validation failed (${errors.length} error${errors.length === 1 ? '' : 's'}):`);
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }
  console.log('Content validation passed.');
  process.exit(0);
}

main();
