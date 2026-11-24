// Acceptance tests owned by Claude. NEON must not edit this file.
// Numeric cross-check for inc-002 (the fictional numbers must agree with each other) and the
// experience-v1 validator, including the paper check of inc-003 written in the same format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateExperience } from '../../scripts/lib/experience-schema.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const inc = readJson('content/incidents/inc-002.json');
const catalog = readJson('content/catalog.json');
const domains = new Set(catalog.domains.map((d) => d.id));
const topics = new Set(catalog.learn.topics);
const metric = (id) => inc.metrics.items.find((m) => m.id === id).chart;
const series = (chart, role) => chart.series.find((s) => s.role === role).values;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const outcome = (s, o) => inc.outcomes.find((x) => x.scenario === s && x.option === o);
const PARTNER_TIMEOUT_MS = 3000;
const RETRY_DELAY_MS = 5000;

test('metrics: grants = unique transactions + retries in every bucket; 143 in total', () => {
  const g = metric('grants-vs-unique');
  const grants = series(g, 'current');
  const unique = series(g, 'alt');
  const retries = series(metric('retries'), 'current');
  grants.forEach((v, i) => assert.equal(v, unique[i] + retries[i], `bucket ${g.xLabels[i]}`));
  assert.equal(sum(retries), 143);
  // yesterday: no retries, so grants == unique (one baseline line stands for both)
  assert.ok(series(metric('retries'), 'baseline').every((v) => v === 0));
});

test('metrics: p99 is above the 3s partner timeout exactly where more than 1% of requests timed out', () => {
  const p99 = series(metric('p99'), 'current');
  const unique = series(metric('grants-vs-unique'), 'alt');
  const retries = series(metric('retries'), 'current');
  p99.forEach((v, i) => {
    const share = retries[i] / unique[i];
    assert.equal(v > PARTNER_TIMEOUT_MS, share > 0.01, `bucket ${i}: p99=${v}, timeout share=${(share * 100).toFixed(2)}%`);
  });
  // server metrics stay under the team alarms (that is why nobody was paged)
  assert.ok(Math.max(...p99) < 5000);
  assert.ok(Math.max(...series(metric('error-rate'), 'current')) < 1);
});

test('cause flow: commit before timeout, retry 5s after the timeout, two commits for one ptx, time order', () => {
  const steps = inc.cause.sequence.steps;
  const timeout = steps.find((s) => s.kind === 'timeout');
  assert.equal(timeout.t, PARTNER_TIMEOUT_MS);
  const commits = steps.filter((s) => s.kind === 'commit');
  assert.equal(commits.length, 2);
  assert.ok(commits[0].t < timeout.t, 'first commit happens before the partner gives up');
  const retry = steps.find((s) => s.from === 'partner' && s.kind === 'request' && s.t > timeout.t);
  assert.equal(retry.t, timeout.t + RETRY_DELAY_MS);
  const lastResponse = steps.at(-1);
  assert.ok(lastResponse.t - retry.t < PARTNER_TIMEOUT_MS, 'the retry itself succeeds within 3s');
});

test('scenario A reuses today\'s 143 timeouts; B is 2,400 with at most 4.5% of 20,000 per bucket', () => {
  const retries = series(metric('retries'), 'current').filter((v) => v > 0);
  let acc = 0;
  const cumA = retries.map((v) => (acc += v));
  const cumB = series(outcome('B', 'reconcile').chart, 'baseline');
  for (const o of inc.decision.options) {
    assert.deepEqual(series(outcome('A', o.id).chart, 'baseline'), cumA, `A|${o.id} baseline`);
    assert.deepEqual(series(outcome('B', o.id).chart, 'baseline'), cumB, `B|${o.id} baseline`);
  }
  assert.equal(cumB.at(-1), 2400);
  const perBucketB = cumB.map((v, i) => v - (cumB[i - 1] || 0));
  assert.ok(perBucketB.every((v) => v > 0 && v / 20000 <= 0.045), `B per bucket ${perBucketB}`);
});

test('every outcome: duplicate stat == last value of its chart; reconcile losses match the alt series', () => {
  for (const oc of inc.outcomes) {
    const key = `${oc.scenario}|${oc.option}`;
    assert.equal(oc.stats[0].value, series(oc.chart, 'current').at(-1), `${key} duplicates`);
    const alt = oc.chart.series.find((s) => s.role === 'alt');
    if (oc.option === 'reconcile') {
      assert.ok(oc.headline.includes(`${alt.values.at(-1)}건`), `${key} headline names unrecovered count`);
    }
    if (oc.option === 'unique' || oc.option === 'retry-off') {
      assert.equal(oc.stats[1].value === 0 ? 0 : alt.values.at(-1), oc.stats[1].value, `${key} partner failures`);
    }
    // each cumulative series never decreases
    for (const s of oc.chart.series) s.values.forEach((v, i) => i && assert.ok(v >= s.values[i - 1], `${key} ${s.label}`));
  }
});

test('validator: published inc-002 passes', () => {
  assert.deepEqual(validateExperience(inc, { domains, topics, ctx: 'inc-002' }), []);
});

test('validator: rejects verdicts, multiple choice in the cause step, a 3rd scenario and missing branches', () => {
  const bad = structuredClone(inc);
  bad.decision.options[0].correct = true;
  bad.cause.choices = ['H1', 'H2'];
  bad.scenarios.push({ id: 'C', label: 'x', conditions: [{ label: 'a', value: 'b' }] });
  bad.outcomes = bad.outcomes.filter((o) => !(o.scenario === 'B' && o.option === 'unique'));
  bad.outcomes[0].score = 3;
  const errs = validateExperience(bad, { domains, topics, ctx: 'bad' }).join('\n');
  assert.match(errs, /correct\/score are not allowed/);
  assert.match(errs, /no multiple choice/);
  assert.match(errs, /exactly 2 entries/);
  assert.match(errs, /missing outcome for B\|unique/);
  assert.match(errs, /"score" is not allowed/);
});

test('validator: rejects out-of-order flow steps, unknown lanes and mismatched series length', () => {
  const bad = structuredClone(inc);
  bad.cause.sequence.steps[4].t = 1;
  bad.cause.sequence.steps[0].to = 'nowhere';
  bad.metrics.items[0].chart.series[0].values.pop();
  const errs = validateExperience(bad, { domains, topics, ctx: 'bad' }).join('\n');
  assert.match(errs, /time order/);
  assert.match(errs, /"nowhere" is not a lane/);
  assert.match(errs, /must equal xLabels length/);
});

test('paper check: inc-003 (OS) written in experience-v1 passes the same validator unchanged', () => {
  const draft = readJson('docs/incidents-wip/inc-003/experience.json');
  assert.equal(draft.domains.primary, 'os');
  assert.deepEqual(validateExperience(draft, { domains, topics: null, ctx: 'inc-003 draft' }), []);
});

test('validator: null entries are reported, not thrown', () => {
  const bad = structuredClone(inc);
  bad.briefing.system.branch = null;
  bad.cause.sequence.lanes.push(null);
  bad.cause.sequence.steps.push(null);
  bad.outcomes.push(null);
  bad.metrics.items[0].chart.series.push(null);
  let errs;
  assert.doesNotThrow(() => { errs = validateExperience(bad, { domains, topics, ctx: 'bad' }); });
  assert.match(errs.join('\n'), /branch: must be an object/);
  assert.match(errs.join('\n'), /outcomes\[\d+\]: must be an object/);
});

test('explanatory motion: published inc-002 has a story on every chart and two lifelines on every flow', () => {
  assert.deepEqual(validateExperience(inc, { domains, topics, ctx: 'inc-002', requireMotion: true }), []);
  for (const m of inc.metrics.items) assert.ok(m.chart.story.length >= 2, m.id);
  for (const o of inc.outcomes) assert.ok(o.chart.story && o.sequence.parties, `${o.scenario}|${o.option}`);
  assert.deepEqual(inc.cause.sequence.parties.left.lanes, ['partner']);
});

test('explanatory motion: annotation numbers equal the data they point at (validator rejects drift)', () => {
  const bad = structuredClone(inc);
  const p99 = bad.metrics.items.find((m) => m.id === 'p99').chart.story;
  p99[1].marks.find((k) => k.type === 'point').value = 3700; // data says 3800
  p99[3].marks.find((k) => k.type === 'gap').value = 1100; // 5000 - 3800 = 1200
  bad.outcomes[0].chart.story[1].marks[0].index = 9; // out of range
  delete bad.outcomes[1].sequence.parties;
  bad.cause.sequence.parties.right.lanes.pop(); // a lane on neither side
  const errs = validateExperience(bad, { domains, topics, ctx: 'bad', requireMotion: true }).join('\n');
  assert.match(errs, /value 3700 does not match current\[3\] = 3800/);
  assert.match(errs, /value 1100 does not match to - from = 1200/);
  assert.match(errs, /index 9 out of range/);
  assert.match(errs, /sequence: parties is required/);
  assert.match(errs, /is on neither side/);
  // drafts may omit the motion fields
  const draft = structuredClone(inc);
  delete draft.metrics.items[0].chart.story;
  assert.deepEqual(validateExperience(draft, { domains, topics, ctx: 'draft' }), []);
});

test('explanatory motion: the summed differences named in the grants caption are the real per-bucket gaps', () => {
  const g = metric('grants-vs-unique');
  const gaps = g.story.flatMap((s) => s.marks).filter((k) => k.type === 'gap').map((k) => k.value).sort((a, b) => a - b);
  const real = series(g, 'current').map((v, i) => v - series(g, 'alt')[i]).filter((v) => v > 0).sort((a, b) => a - b);
  assert.deepEqual(gaps, real);
  assert.equal(sum(gaps), 143);
  assert.match(g.story.at(-1).caption, /143건/);
});

test('explanatory motion: a label must show the number it points at; a gap to a threshold does not count as showing that threshold', () => {
  const bad = structuredClone(inc);
  const p99 = bad.metrics.items.find((m) => m.id === 'p99').chart.story;
  p99[1].marks.find((k) => k.type === 'point').label = '가장 높음';
  p99[2].marks = p99[2].marks.filter((k) => !(k.type === 'threshold' && k.value === 3000));
  const errs = validateExperience(bad, { domains, topics, ctx: 'bad', requireMotion: true }).join('\n');
  assert.match(errs, /label "가장 높음" must show the value 3800/);
  assert.match(errs, /threshold 3000 is never shown/);
  const bad2 = structuredClone(inc);
  bad2.metrics.items.find((m) => m.id === 'p99').chart.story[3].marks = [{ type: 'gap', index: 3, from: 'current', to: 5000, value: 1200, label: '1,200' }];
  assert.match(validateExperience(bad2, { domains, topics, ctx: 'bad2' }).join('\n'), /threshold 5000 is never shown/);
});
