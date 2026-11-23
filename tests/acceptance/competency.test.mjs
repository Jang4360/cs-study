// Acceptance tests owned by Claude. NEON must not edit this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCompetency } from '../../public/js/competency.js';

const rule = { learnPoints: 1, maxPerDomain: 10 };
const meta = {
  topics: [
    { id: 'net-timeout', domain: 'network' },
    { id: 'db-commit', domain: 'db' },
    { id: 'os-process-fd', domain: 'os' },
  ],
  rule,
};

test('empty progress -> all zero', () => {
  assert.deepEqual(computeCompetency({ learnDone: [] }, meta), { os: 0, network: 0, infra: 0, db: 0, ai: 0 });
});

test('learn completion adds 1 to its domain; duplicates count once', () => {
  const c = computeCompetency({ learnDone: ['net-timeout', 'db-commit', 'net-timeout'] }, meta);
  assert.equal(c.network, 1);
  assert.equal(c.db, 1);
  assert.equal(c.os, 0);
});

test('quest progress is not counted (2026-11-23)', () => {
  const c = computeCompetency({ learnDone: [], history: [{ incidentId: 'inc-002', outcome: 'independent' }] }, meta);
  assert.deepEqual(c, { os: 0, network: 0, infra: 0, db: 0, ai: 0 });
});

test('cap at maxPerDomain; unknown ids ignored', () => {
  const many = { topics: Array.from({ length: 15 }, (_, i) => ({ id: `t${i}`, domain: 'os' })), rule };
  const c = computeCompetency({ learnDone: [...many.topics.map((t) => t.id), 'nope'] }, many);
  assert.equal(c.os, 10);
});
