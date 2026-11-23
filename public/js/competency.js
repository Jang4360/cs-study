/**
 * Pure competency computation (no DOM dependencies).
 * Temporary rule (catalog.json `competency`): each completed learn topic adds learnPoints to its domain,
 * capped at maxPerDomain. Quest progress is not counted (decisions.md 2026-11-23).
 */

const DOMAINS = ['os', 'network', 'infra', 'db', 'ai'];

/**
 * @param {{ learnDone?: string[] }} progress
 * @param {{ topics?: Array<{ id: string, domain: string }>, rule?: { learnPoints?: number, maxPerDomain?: number } }} meta
 * @returns {{ os: number, network: number, infra: number, db: number, ai: number }}
 */
export function computeCompetency(progress = {}, meta = {}) {
  const scores = { os: 0, network: 0, infra: 0, db: 0, ai: 0 };
  const learnPoints = Number.isFinite(meta.rule?.learnPoints) ? meta.rule.learnPoints : 1;
  const cap = Number.isFinite(meta.rule?.maxPerDomain) ? meta.rule.maxPerDomain : 10;

  const topicMap = new Map();
  for (const t of meta.topics || []) {
    if (t && t.id && DOMAINS.includes(t.domain)) topicMap.set(t.id, t.domain);
  }

  for (const tid of new Set(progress.learnDone || [])) {
    const domain = topicMap.get(tid);
    if (domain) scores[domain] += learnPoints;
  }

  for (const d of DOMAINS) {
    scores[d] = Math.min(cap, Math.round(scores[d]));
  }
  return scores;
}
