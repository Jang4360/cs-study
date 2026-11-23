import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  loadState,
  saveState,
  resetState,
  updateProgress,
  getProgress,
  getQuestStatus,
  toggleTopicDone,
  isTopicDone,
  getLearnDoneIds,
  STORAGE_KEY,
} from '../../public/js/store.js';
import { resolveRequestPath, createAppServer } from '../../server/server.mjs';

test('store: uses csq:v2, keeps only a progress record, works in memory without localStorage', () => {
  assert.equal(STORAGE_KEY, 'csq:v2');
  resetState();
  const s0 = loadState();
  assert.deepEqual(s0.quest, {});
  assert.equal(getQuestStatus(s0, 'inc-002'), 'new');

  let p = updateProgress('inc-002', { step: 'outcome', scenario: 'A', option: 'unique', explore: 'A|unique' });
  assert.equal(p.step, 'outcome');
  assert.ok(p.startedAt);
  p = updateProgress('inc-002', { explore: 'A|unique' });
  p = updateProgress('inc-002', { explore: 'B|unique', compare: true });
  assert.deepEqual(p.explored, ['A|unique', 'B|unique']);
  assert.equal(getQuestStatus(loadState(), 'inc-002'), 'in-progress');
  updateProgress('inc-002', { finishedAt: '2026-11-23T10:00:00.000Z' });
  assert.equal(getQuestStatus(loadState(), 'inc-002'), 'finished');

  // no score/verdict fields survive normalization
  const keys = Object.keys(getProgress(loadState(), 'inc-002')).sort();
  assert.deepEqual(keys, ['compare', 'explored', 'finishedAt', 'option', 'scenario', 'startedAt', 'step']);

  const learned = toggleTopicDone(loadState(), 'net-timeout');
  assert.equal(isTopicDone(learned, 'net-timeout'), true);
  resetState();
  assert.deepEqual(loadState().quest, {});
  assert.deepEqual(getLearnDoneIds(loadState()), []);
});

test('store: old v0.3 data (attempts/history) is dropped, learn progress kept; bad values sanitized', () => {
  const old = {
    version: 2,
    attempts: { 'inc-001': { step: 'result', hintLevel: 2 } },
    history: [{ incidentId: 'inc-001', outcome: 'independent' }],
    learn: { done: { 'net-timeout': '2026-11-20T00:00:00.000Z' } },
    quest: { 'inc-002': { step: 'nope', explored: ['A|unique', 'bad key', 42], score: 9 } },
  };
  const s = saveState(old);
  assert.equal(s.attempts, undefined);
  assert.equal(s.history, undefined);
  assert.deepEqual(getLearnDoneIds(s), ['net-timeout']);
  assert.equal(s.quest['inc-002'].step, 'briefing');
  assert.deepEqual(s.quest['inc-002'].explored, ['A|unique']);
  assert.equal(s.quest['inc-002'].score, undefined);
  resetState();
});

test('server: resolveRequestPath blocks traversal and bad encoding', () => {
  assert.equal(resolveRequestPath('/').status, 200);
  assert.equal(resolveRequestPath('/content/catalog.json').status, 200);
  assert.equal(resolveRequestPath('/content/topics/net-timeout.json').status, 200);
  assert.equal(resolveRequestPath('/../package.json').status, 400);
  assert.equal(resolveRequestPath('/%2e%2e/package.json').status, 400);
  assert.equal(resolveRequestPath('/content/../../package.json').status, 400);
  assert.equal(resolveRequestPath('/..%2fserver/server.mjs').status, 400);
  assert.equal(resolveRequestPath('/%E0%A4%A').status, 400);
});

test('server: supports GET and HEAD, rejects POST with 405, sets HTML no-cache', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const req = (method, urlPath) =>
    new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path: urlPath, method }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      r.on('error', reject);
      r.end();
    });

  try {
    const getHome = await req('GET', '/');
    assert.equal(getHome.status, 200);
    assert.equal(getHome.headers['cache-control'], 'no-cache');
    assert.equal(getHome.headers['x-content-type-options'], 'nosniff');

    const headHome = await req('HEAD', '/');
    assert.equal(headHome.status, 200);
    assert.equal(headHome.body, '');

    const postHome = await req('POST', '/');
    assert.equal(postHome.status, 405);
    assert.equal(postHome.headers['x-content-type-options'], 'nosniff');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
