/**
 * Structural + consistency checks for the experiential quest format "experience-v1".
 * Format description: docs/spec/experience-format.md
 *
 * validateExperience(inc, { domains: Set<string>, topics: Set<string>|null, ctx }) -> string[] (errors)
 * `topics: null` skips the learn-topic reference check (used for WIP drafts outside content/).
 */

const STEP_KINDS = new Set(['request', 'response', 'commit', 'error', 'timeout']);
const SERIES_ROLES = new Set(['baseline', 'current', 'alt']);
const STAT_TONES = new Set(['ok', 'warn', 'neutral']);
const MARK_TYPES = new Set(['point', 'gap', 'threshold', 'span']);
const MARK_TONES = new Set(['data', 'ok', 'problem']);
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Report non-object entries of an array and return only the object ones (so checks below never crash on null). */
function objects(arr, ctx, errors) {
  if (!Array.isArray(arr)) return [];
  return arr.filter((x, i) => {
    if (isObj(x)) return true;
    errors.push(`${ctx}[${i}]: must be an object`);
    return false;
  });
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isStringArray(v, { min = 1 } = {}) {
  return Array.isArray(v) && v.length >= min && v.every(isNonEmptyString);
}

export function validateTimeseries(chart, ctx, errors) {
  if (!isObj(chart)) {
    errors.push(`${ctx}: chart must be an object`);
    return;
  }
  const n = Array.isArray(chart.xLabels) ? chart.xLabels.length : 0;
  if (n < 2) errors.push(`${ctx}: xLabels needs at least 2 labels`);
  if (!isNonEmptyString(chart.unit)) errors.push(`${ctx}: unit is required`);
  if (!Array.isArray(chart.series) || chart.series.length === 0) {
    errors.push(`${ctx}: series must be a non-empty array`);
    return;
  }
  let hasCurrent = false;
  const series = objects(chart.series, `${ctx}.series`, errors);
  series.forEach((s, i) => {
    const sctx = `${ctx}.series[${i}]`;
    if (!isNonEmptyString(s.label)) errors.push(`${sctx}: label is required`);
    if (!SERIES_ROLES.has(s.role)) errors.push(`${sctx}: role must be one of ${[...SERIES_ROLES].join('/')}`);
    if (s.role === 'current') hasCurrent = true;
    if (!Array.isArray(s.values) || s.values.length !== n) {
      errors.push(`${sctx}: values length ${s.values?.length} must equal xLabels length ${n}`);
    } else if (!s.values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      errors.push(`${sctx}: values must be finite numbers`);
    }
  });
  if (!hasCurrent) errors.push(`${ctx}: needs one series with role "current"`);
  const lo = chart.yMin;
  const hi = chart.yMax;
  if (lo !== undefined && typeof lo !== 'number') errors.push(`${ctx}: yMin must be a number`);
  if (hi !== undefined && typeof hi !== 'number') errors.push(`${ctx}: yMax must be a number`);
  if (typeof lo === 'number' && typeof hi === 'number') {
    if (hi <= lo) errors.push(`${ctx}: yMax must be greater than yMin`);
    for (const s of series) {
      for (const v of s.values || []) {
        if (typeof v === 'number' && (v < lo || v > hi)) {
          errors.push(`${ctx}: value ${v} of "${s.label}" is outside yMin..yMax (${lo}..${hi})`);
        }
      }
    }
  }
  if (chart.thresholds !== undefined) {
    if (!Array.isArray(chart.thresholds)) errors.push(`${ctx}: thresholds must be an array`);
    else objects(chart.thresholds, `${ctx}.thresholds`, errors).forEach((t, i) => {
      if (typeof t.value !== 'number') errors.push(`${ctx}.thresholds[${i}]: value must be a number`);
      if (!isNonEmptyString(t.label)) errors.push(`${ctx}.thresholds[${i}]: label is required`);
      if (typeof lo === 'number' && typeof hi === 'number' && typeof t.value === 'number' && (t.value < lo || t.value > hi)) {
        errors.push(`${ctx}.thresholds[${i}]: value ${t.value} is outside yMin..yMax`);
      }
    });
  }
  if (chart.story !== undefined) validateStory(chart, series, n, `${ctx}.story`, errors);
}

/**
 * chart.story = [{ caption, marks: [mark] }], shown one step at a time (1.5 s apart) after the lines are drawn.
 * Every mark must point at real data: a point's value equals the series value at that index, a gap's value equals
 * to - from at that index, a threshold mark names an existing threshold. Every threshold must appear in some step.
 */
function validateStory(chart, series, n, ctx, errors) {
  if (!Array.isArray(chart.story) || chart.story.length < 2 || chart.story.length > 6) {
    errors.push(`${ctx}: story must have 2..6 steps`);
    return;
  }
  const byRole = new Map();
  for (const s of series) {
    if (byRole.has(s.role)) byRole.set(s.role, null); // ambiguous role
    else byRole.set(s.role, s);
  }
  const thresholdValues = (chart.thresholds || []).filter(isObj).map((t) => t.value);
  const used = new Set();
  const idxOk = (i) => Number.isInteger(i) && i >= 0 && i < n;
  // a gap end is a series role (value at the index) or a number that must be a threshold value
  const endValue = (end, i, mctx) => {
    if (typeof end === 'number') {
      if (!thresholdValues.some((v) => near(v, end))) errors.push(`${mctx}: ${end} is not a threshold value`);
      return end;
    }
    const s = byRole.get(end);
    if (!s) {
      errors.push(`${mctx}: series role "${end}" not found (or used by more than one series)`);
      return null;
    }
    return s.values?.[i];
  };
  objects(chart.story, ctx, errors).forEach((st, si) => {
    const sctx = `${ctx}[${si}]`;
    if (!isNonEmptyString(st.caption)) errors.push(`${sctx}: caption is required`);
    if (!Array.isArray(st.marks)) {
      errors.push(`${sctx}: marks must be an array (may be empty)`);
      return;
    }
    objects(st.marks, `${sctx}.marks`, errors).forEach((mk, mi) => {
      const mctx = `${sctx}.marks[${mi}]`;
      if (!MARK_TYPES.has(mk.type)) {
        errors.push(`${mctx}: type must be one of ${[...MARK_TYPES].join('/')}`);
        return;
      }
      if (mk.tone !== undefined && !MARK_TONES.has(mk.tone)) errors.push(`${mctx}: tone must be data/ok/problem`);
      if (mk.type !== 'threshold' && !isNonEmptyString(mk.label)) errors.push(`${mctx}: label is required`);
      if ((mk.type === 'point' || mk.type === 'gap') && typeof mk.value === 'number' && isNonEmptyString(mk.label)) {
        const shown = [Math.abs(mk.value).toLocaleString('ko-KR', { maximumFractionDigits: 2 }), String(Math.abs(mk.value))];
        if (!shown.some((t) => mk.label.includes(t))) errors.push(`${mctx}: label "${mk.label}" must show the value ${mk.value}`);
      }
      if (mk.type === 'point') {
        if (!idxOk(mk.index)) return errors.push(`${mctx}: index ${mk.index} out of range`);
        const s = byRole.get(mk.series);
        if (!s) return errors.push(`${mctx}: series role "${mk.series}" not found (or used by more than one series)`);
        if (typeof mk.value !== 'number' || !near(mk.value, s.values?.[mk.index])) {
          errors.push(`${mctx}: value ${mk.value} does not match ${mk.series}[${mk.index}] = ${s.values?.[mk.index]}`);
        }
      } else if (mk.type === 'gap') {
        if (!idxOk(mk.index)) return errors.push(`${mctx}: index ${mk.index} out of range`);
        const a = endValue(mk.from, mk.index, mctx);
        const b = endValue(mk.to, mk.index, mctx);
        if (typeof a === 'number' && typeof b === 'number' && (typeof mk.value !== 'number' || !near(mk.value, b - a))) {
          errors.push(`${mctx}: value ${mk.value} does not match to - from = ${b - a}`);
        }
      } else if (mk.type === 'threshold') {
        if (!thresholdValues.some((v) => near(v, mk.value))) errors.push(`${mctx}: ${mk.value} is not one of the chart thresholds`);
        used.add(mk.value);
      } else if (mk.type === 'span') {
        if (!idxOk(mk.from) || !idxOk(mk.to) || mk.from > mk.to) errors.push(`${mctx}: span from/to must be indexes with from <= to`);
      }
    });
  });
  for (const v of thresholdValues) {
    if (![...used].some((u) => near(u, v))) errors.push(`${ctx}: threshold ${v} is never shown by a story step`);
  }
}

export function validateSequence(seq, ctx, errors) {
  if (!isObj(seq)) {
    errors.push(`${ctx}: sequence must be an object`);
    return;
  }
  if (seq.t0 !== undefined && !/^\d{2}:\d{2}:\d{2}(\.\d{3})?$/.test(String(seq.t0))) {
    errors.push(`${ctx}: t0 must look like HH:MM:SS(.mmm)`);
  }
  const laneIds = new Set();
  if (!Array.isArray(seq.lanes) || seq.lanes.length < 2 || seq.lanes.length > 6) {
    errors.push(`${ctx}: lanes must have 2..6 entries (phone width)`);
  }
  for (const l of objects(seq.lanes, `${ctx}.lanes`, errors)) {
    if (!ID_RE.test(l.id || '')) errors.push(`${ctx}: lane id "${l.id}" invalid`);
    else if (laneIds.has(l.id)) errors.push(`${ctx}: duplicate lane id "${l.id}"`);
    laneIds.add(l.id);
    if (!isNonEmptyString(l.label)) errors.push(`${ctx}: lane "${l.id}" needs a label`);
  }
  if (!Array.isArray(seq.steps) || seq.steps.length === 0) {
    errors.push(`${ctx}: steps must be a non-empty array`);
    return;
  }
  let prevT = -Infinity;
  objects(seq.steps, `${ctx}.steps`, errors).forEach((s, i) => {
    const sctx = `${ctx}.steps[${i}]`;
    if (typeof s.t !== 'number' || !Number.isFinite(s.t) || s.t < 0) errors.push(`${sctx}: t must be a non-negative number (ms)`);
    else if (s.t < prevT) errors.push(`${sctx}: t ${s.t} is earlier than the previous step (${prevT}) — steps must be in time order`);
    else prevT = s.t;
    if (!laneIds.has(s.from)) errors.push(`${sctx}: from "${s.from}" is not a lane`);
    if (!laneIds.has(s.to)) errors.push(`${sctx}: to "${s.to}" is not a lane`);
    if (!STEP_KINDS.has(s.kind)) errors.push(`${sctx}: kind "${s.kind}" must be one of ${[...STEP_KINDS].join('/')}`);
    if (!isNonEmptyString(s.label)) errors.push(`${sctx}: label is required`);
  });
  if (seq.parties !== undefined) {
    // two lifelines: left = the side that sends the request, right = the side that answers.
    // Steps between lanes of the same side are drawn as notes next to that side's lifeline.
    const p = seq.parties;
    const seen = new Map();
    for (const side of ['left', 'right']) {
      const ps = isObj(p) ? p[side] : null;
      if (!isObj(ps) || !isNonEmptyString(ps.label) || !Array.isArray(ps.lanes) || ps.lanes.length === 0) {
        errors.push(`${ctx}.parties.${side}: needs label and non-empty lanes`);
        continue;
      }
      for (const id of ps.lanes) {
        if (!laneIds.has(id)) errors.push(`${ctx}.parties.${side}: "${id}" is not a lane`);
        else if (seen.has(id)) errors.push(`${ctx}.parties: lane "${id}" is on both sides`);
        seen.set(id, side);
      }
    }
    for (const id of laneIds) if (!seen.has(id)) errors.push(`${ctx}.parties: lane "${id}" is on neither side`);
  }
}

export function validateExperience(inc, { domains, topics = null, ctx = 'incident', requireMotion = false } = {}) {
  const errors = [];
  if (!isObj(inc)) return [`${ctx}: not an object`];

  if (inc.format !== 'experience-v1') errors.push(`${ctx}: format must be "experience-v1"`);
  for (const k of ['id', 'title', 'summary']) {
    if (!isNonEmptyString(inc[k])) errors.push(`${ctx}: ${k} is required`);
  }
  if (typeof inc.simulated !== 'boolean') errors.push(`${ctx}: simulated must be true/false`);

  // domains
  const d = inc.domains;
  if (!isObj(d)) errors.push(`${ctx}: domains is required`);
  else {
    if (domains && !domains.has(d.primary)) errors.push(`${ctx}: domains.primary "${d.primary}" not in catalog.domains`);
    if (!Array.isArray(d.secondary)) errors.push(`${ctx}: domains.secondary must be an array`);
    else for (const s of d.secondary) if (domains && !domains.has(s)) errors.push(`${ctx}: domains.secondary "${s}" not in catalog.domains`);
  }

  // concepts
  if (!Array.isArray(inc.concepts)) errors.push(`${ctx}: concepts must be an array of learn topic ids`);
  else if (topics) for (const t of inc.concepts) if (!topics.has(t)) errors.push(`${ctx}: concept "${t}" not in catalog.learn.topics`);

  // briefing
  const b = inc.briefing;
  if (!isObj(b)) errors.push(`${ctx}: briefing is required`);
  else {
    if (!isNonEmptyString(b.from)) errors.push(`${ctx}.briefing: from is required`);
    if (!isNonEmptyString(b.message)) errors.push(`${ctx}.briefing: message is required`);
    if (!Array.isArray(b.facts)) errors.push(`${ctx}.briefing: facts must be an array`);
    else objects(b.facts, `${ctx}.briefing.facts`, errors).forEach((f, i) => {
      if (!isNonEmptyString(f.label) || !isNonEmptyString(f.value)) errors.push(`${ctx}.briefing.facts[${i}]: label and value are required`);
    });
    const sys = b.system;
    if (!isObj(sys) || !Array.isArray(sys.nodes) || objects(sys.nodes, `${ctx}.briefing.system.nodes`, errors).length < 2) errors.push(`${ctx}.briefing.system: nodes needs at least 2 entries`);
    else {
      const nodes = sys.nodes.filter(isObj);
      const nodeIds = new Set(nodes.map((n) => n.id));
      nodes.forEach((n, i) => {
        if (!ID_RE.test(n.id || '') || !isNonEmptyString(n.label)) errors.push(`${ctx}.briefing.system.nodes[${i}]: id and label are required`);
      });
      if (sys.branch !== undefined && !isObj(sys.branch)) errors.push(`${ctx}.briefing.system.branch: must be an object (omit it when there is no branch)`);
      else if (sys.branch !== undefined) {
        if (!nodeIds.has(sys.branch.from)) errors.push(`${ctx}.briefing.system.branch: from "${sys.branch.from}" is not a node`);
        if (!isNonEmptyString(sys.branch.label)) errors.push(`${ctx}.briefing.system.branch: label is required`);
      }
      if (sys.notes !== undefined && !isStringArray(sys.notes, { min: 0 })) errors.push(`${ctx}.briefing.system: notes must be strings`);
    }
  }

  // metrics
  const m = inc.metrics;
  if (!isObj(m)) errors.push(`${ctx}: metrics is required`);
  else {
    if (!isNonEmptyString(m.intro)) errors.push(`${ctx}.metrics: intro is required`);
    if (!isNonEmptyString(m.window)) errors.push(`${ctx}.metrics: window is required`);
    if (!Array.isArray(m.items) || m.items.length < 3 || m.items.length > 4) {
      errors.push(`${ctx}.metrics: items must have 3..4 entries`);
    }
    const metricIds = new Set();
    for (const [i, item] of objects(m.items, `${ctx}.metrics.items`, errors).entries()) {
      const ictx = `${ctx}.metrics.items[${i}]`;
      if (!ID_RE.test(item.id || '')) errors.push(`${ictx}: id invalid`);
      else if (metricIds.has(item.id)) errors.push(`${ictx}: duplicate id "${item.id}"`);
      metricIds.add(item.id);
      for (const k of ['group', 'label', 'meaning', 'normal', 'ifAbnormal', 'reading']) {
        if (!isNonEmptyString(item[k])) errors.push(`${ictx}: ${k} is required`);
      }
      validateTimeseries(item.chart, `${ictx}.chart`, errors);
      if (item.chart && !(item.chart.series || []).some((s) => s?.role === 'baseline')) {
        errors.push(`${ictx}.chart: metrics compare against usual — needs a "baseline" series`);
      }
    }
    if (!isStringArray(m.takeaway)) errors.push(`${ctx}.metrics: takeaway must be a non-empty array of strings`);
  }

  // cause
  const c = inc.cause;
  if (!isObj(c)) errors.push(`${ctx}: cause is required`);
  else {
    if (!isNonEmptyString(c.intro)) errors.push(`${ctx}.cause: intro is required`);
    validateSequence(c.sequence, `${ctx}.cause.sequence`, errors);
    if (!isStringArray(c.takeaway)) errors.push(`${ctx}.cause: takeaway must be a non-empty array of strings`);
    for (const k of ['choices', 'answer', 'options']) {
      if (c[k] !== undefined) errors.push(`${ctx}.cause: "${k}" is not allowed (no multiple choice in the cause step)`);
    }
  }

  // decision
  const optionIds = [];
  const dec = inc.decision;
  if (!isObj(dec)) errors.push(`${ctx}: decision is required`);
  else {
    if (!isNonEmptyString(dec.question)) errors.push(`${ctx}.decision: question is required`);
    if (!Array.isArray(dec.options) || dec.options.length < 2 || dec.options.length > 4) {
      errors.push(`${ctx}.decision: options must have 2..4 entries`);
    }
    for (const [i, o] of objects(dec.options, `${ctx}.decision.options`, errors).entries()) {
      const octx = `${ctx}.decision.options[${i}]`;
      if (!ID_RE.test(o.id || '')) errors.push(`${octx}: id invalid`);
      else if (optionIds.includes(o.id)) errors.push(`${octx}: duplicate id "${o.id}"`);
      optionIds.push(o.id);
      for (const k of ['label', 'summary', 'whoChanges']) if (!isNonEmptyString(o[k])) errors.push(`${octx}: ${k} is required`);
      if (o.correct !== undefined || o.score !== undefined) errors.push(`${octx}: correct/score are not allowed (no verdicts)`);
    }
  }

  // scenarios: exactly 2 fixed scenarios
  const scenarioIds = [];
  if (!Array.isArray(inc.scenarios) || inc.scenarios.length !== 2) {
    errors.push(`${ctx}: scenarios must have exactly 2 entries`);
  }
  for (const [i, s] of objects(inc.scenarios, `${ctx}.scenarios`, errors).entries()) {
    const sctx = `${ctx}.scenarios[${i}]`;
    if (!ID_RE.test(s.id || '')) errors.push(`${sctx}: id invalid`);
    else if (scenarioIds.includes(s.id)) errors.push(`${sctx}: duplicate id "${s.id}"`);
    scenarioIds.push(s.id);
    if (!isNonEmptyString(s.label)) errors.push(`${sctx}: label is required`);
    if (!Array.isArray(s.conditions) || s.conditions.length === 0) errors.push(`${sctx}: conditions must be a non-empty array`);
    else objects(s.conditions, `${sctx}.conditions`, errors).forEach((cd, j) => {
      if (!isNonEmptyString(cd.label) || !isNonEmptyString(cd.value)) errors.push(`${sctx}.conditions[${j}]: label and value are required`);
    });
  }

  // stat labels
  if (!isStringArray(inc.statLabels) || inc.statLabels.length > 4) {
    errors.push(`${ctx}: statLabels must be 1..4 strings`);
  }
  const statCount = Array.isArray(inc.statLabels) ? inc.statLabels.length : 0;

  // outcomes: exactly one per scenario × option
  const seen = new Set();
  const outcomes = objects(inc.outcomes, `${ctx}.outcomes`, errors);
  for (const [i, o] of outcomes.entries()) {
    const octx = `${ctx}.outcomes[${i}](${o.scenario}|${o.option})`;
    if (!scenarioIds.includes(o.scenario)) errors.push(`${octx}: scenario "${o.scenario}" unknown`);
    if (!optionIds.includes(o.option)) errors.push(`${octx}: option "${o.option}" unknown`);
    const key = `${o.scenario}|${o.option}`;
    if (seen.has(key)) errors.push(`${octx}: duplicate outcome for ${key}`);
    seen.add(key);
    for (const k of ['headline', 'short', 'fitsWhen']) if (!isNonEmptyString(o[k])) errors.push(`${octx}: ${k} is required`);
    if (!Array.isArray(o.stats) || o.stats.length !== statCount) {
      errors.push(`${octx}: stats must have ${statCount} entries (one per statLabels)`);
    } else objects(o.stats, `${octx}.stats`, errors).forEach((st, j) => {
      if (!(typeof st.value === 'number' || isNonEmptyString(st.value))) errors.push(`${octx}.stats[${j}]: value must be a number or text`);
      if (st.tone !== undefined && !STAT_TONES.has(st.tone)) errors.push(`${octx}.stats[${j}]: tone must be ok/warn/neutral`);
    });
    validateTimeseries(o.chart, `${octx}.chart`, errors);
    if (o.chart && !isNonEmptyString(o.chart.title)) errors.push(`${octx}.chart: title is required`);
    validateSequence(o.sequence, `${octx}.sequence`, errors);
    if (!isStringArray(o.gains)) errors.push(`${octx}: gains must be a non-empty array of strings`);
    if (!isStringArray(o.costs)) errors.push(`${octx}: costs must be a non-empty array of strings`);
    for (const k of ['verdict', 'score', 'correct', 'best']) {
      if (o[k] !== undefined) errors.push(`${octx}: "${k}" is not allowed (no verdicts)`);
    }
  }
  for (const s of scenarioIds) for (const op of optionIds) {
    if (!seen.has(`${s}|${op}`)) errors.push(`${ctx}: missing outcome for ${s}|${op}`);
  }

  // Same option must read differently under the two scenarios (that is the point of switching).
  if (scenarioIds.length === 2) {
    for (const op of optionIds) {
      const a = outcomes.find((o) => o.scenario === scenarioIds[0] && o.option === op);
      const z = outcomes.find((o) => o.scenario === scenarioIds[1] && o.option === op);
      if (a && z && a.headline === z.headline) errors.push(`${ctx}: option "${op}" has the same headline in both scenarios`);
    }
  }

  // Published incidents use the explanatory motion (docs/intent/ui-calm-explanatory-motion.md):
  // every chart has a story and every sequence has two lifelines. Drafts may omit them.
  if (requireMotion) {
    for (const [i, item] of (Array.isArray(m?.items) ? m.items : []).entries()) {
      if (isObj(item?.chart) && item.chart.story === undefined) errors.push(`${ctx}.metrics.items[${i}].chart: story is required`);
    }
    if (isObj(c?.sequence) && c.sequence.parties === undefined) errors.push(`${ctx}.cause.sequence: parties is required`);
    for (const [i, o] of outcomes.entries()) {
      if (isObj(o.chart) && o.chart.story === undefined) errors.push(`${ctx}.outcomes[${i}].chart: story is required`);
      if (isObj(o.sequence) && o.sequence.parties === undefined) errors.push(`${ctx}.outcomes[${i}].sequence: parties is required`);
    }
  }

  // wrapup
  const w = inc.wrapup;
  if (!isObj(w) || !isStringArray(w.prompts) || !isStringArray(w.notes, { min: 0 })) {
    errors.push(`${ctx}: wrapup needs prompts (non-empty) and notes (strings)`);
  }

  return errors;
}
