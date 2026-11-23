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
