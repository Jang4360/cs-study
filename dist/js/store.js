/**
 * Client-side state store backed by localStorage (key: csq:v2).
 * Quest keeps only a progress record per incident (no score, no verdict):
 *   quest[incidentId] = { step, scenario, option, compare, explored[], startedAt, finishedAt }
 * Old v0.3 fields (attempts, history) are dropped on load; learn progress is kept.
 * Falls back to in-memory storage when localStorage is unavailable.
 */

export const STORAGE_KEY = 'csq:v2';

export const QUEST_STEPS = ['briefing', 'metrics', 'cause', 'options', 'outcome'];

let memoryFallback = null;

function createEmptyState() {
  return {
    version: 2,
    quest: {},
    learn: {
      done: {},
    },
  };
}

export function createProgress() {
  return {
    step: 'briefing',
    scenario: null,
    option: null,
    compare: false,
    explored: [],
    startedAt: null,
    finishedAt: null,
  };
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);
const isSafeId = (id) => typeof id === 'string' && ID_RE.test(id) && !RESERVED.has(id);

function normalizeProgress(raw) {
  const base = createProgress();
  if (!raw || typeof raw !== 'object') return base;
  const explored = Array.isArray(raw.explored)
    ? [...new Set(raw.explored.filter((k) => typeof k === 'string' && /^[A-Za-z0-9_-]{1,40}\|[A-Za-z0-9_-]{1,40}$/.test(k)))]
    : [];
  return {
    step: QUEST_STEPS.includes(raw.step) ? raw.step : 'briefing',
    scenario: typeof raw.scenario === 'string' && ID_RE.test(raw.scenario) ? raw.scenario : null,
    option: typeof raw.option === 'string' && ID_RE.test(raw.option) ? raw.option : null,
    compare: raw.compare === true,
    explored,
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : null,
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 2) {
    return createEmptyState();
  }
  const quest = {};
  if (raw.quest && typeof raw.quest === 'object') {
    for (const [id, prog] of Object.entries(raw.quest)) {
      if (isSafeId(id)) quest[id] = normalizeProgress(prog);
    }
  }
  const done = {};
  if (raw.learn?.done && typeof raw.learn.done === 'object') {
    for (const [tid, iso] of Object.entries(raw.learn.done)) {
      if (typeof iso === 'string') done[tid] = iso;
    }
  }
  return {
    version: 2,
    quest,
    learn: { done },
  };
}

export function loadState() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const raw = globalThis.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = normalizeState(JSON.parse(raw));
        memoryFallback = parsed;
        return parsed;
      }
      memoryFallback = createEmptyState();
      return memoryFallback;
    }
  } catch {
    // Fall back to memory store
  }
  if (!memoryFallback) {
    memoryFallback = createEmptyState();
  }
  return memoryFallback;
}

export function saveState(state) {
  const normalized = normalizeState(state);
  memoryFallback = normalized;
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // In-memory state already updated
  }
  return normalized;
}

export function resetState() {
  const empty = createEmptyState();
  memoryFallback = empty;
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage removal errors
  }
  return empty;
}

export function getProgress(state, incidentId) {
  return isSafeId(incidentId) && state?.quest && Object.hasOwn(state.quest, incidentId)
    ? normalizeProgress(state.quest[incidentId])
    : createProgress();
}

/**
 * Merge a patch into one incident's progress record and persist it.
 * `explore: "<scenario>|<option>"` appends to the explored list (deduplicated).
 */
export function updateProgress(incidentId, patch = {}) {
  if (!isSafeId(incidentId)) return createProgress();
  const state = loadState();
  const prev = getProgress(state, incidentId);
  const { explore, ...rest } = patch;
  const next = { ...prev, ...rest };
  if (!next.startedAt) next.startedAt = new Date().toISOString();
  if (explore && !next.explored.includes(explore)) {
    next.explored = [...next.explored, explore];
  }
  state.quest = { ...state.quest, [incidentId]: next };
  return getProgress(saveState(state), incidentId);
}

/**
 * Progress status shown on the quest home: 'new' | 'in-progress' | 'finished'.
 */
export function getQuestStatus(state, incidentId) {
  if (!isSafeId(incidentId) || !state?.quest || !Object.hasOwn(state.quest, incidentId)) return 'new';
  const p = state.quest[incidentId];
  if (typeof p.finishedAt === 'string') return 'finished';
  return 'in-progress';
}

export function toggleTopicDone(state, topicId) {
  const next = normalizeState(state);
  if (next.learn.done[topicId]) {
    delete next.learn.done[topicId];
  } else {
    next.learn.done[topicId] = new Date().toISOString();
  }
  return saveState(next);
}

export function isTopicDone(state, topicId) {
  return Boolean(state?.learn?.done?.[topicId]);
}

export function getLearnDoneIds(state) {
  return Object.keys(state?.learn?.done || {});
}
