import type {
  TestRun,
  Parameter,
  ParameterDiff,
  ComparisonResult,
  DiffStatus,
  OutcomeStatus,
  SubScoreDiff,
} from '../types/experiment';

const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

const UNIT_ALIASES: Record<string, string> = {
  c: '°C',
  '°c': '°C',
  degc: '°C',
  'deg c': '°C',
  celsius: '°C',
  f: '°F',
  '°f': '°F',
  degf: '°F',
  'deg f': '°F',
  fahrenheit: '°F',
  k: 'K',
  kelvin: 'K',
  'mm/s': 'mm/s',
  'mm / s': 'mm/s',
  mms: 'mm/s',
  'ml/min': 'mL/min',
  'ml / min': 'mL/min',
  ml: 'mL',
  milliliter: 'mL',
  milliliters: 'mL',
  l: 'L',
  liter: 'L',
  liters: 'L',
  g: 'g',
  gm: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  mg: 'mg',
  '%': '%',
  pct: '%',
  percent: '%',
  'w/w%': '% w/w',
  '% w/w': '% w/w',
  '%w/w': '% w/w',
  mm: 'mm',
  cm: 'cm',
  um: 'µm',
  'µm': 'µm',
  s: 's',
  sec: 's',
  secs: 's',
  second: 's',
  seconds: 's',
  min: 'min',
  mins: 'min',
  minute: 'min',
  minutes: 'min',
  h: 'h',
  hr: 'h',
  hrs: 'h',
  hour: 'h',
  hours: 'h',
  rpm: 'rpm',
  psi: 'psi',
  bar: 'bar',
  kpa: 'kPa',
  mpa: 'MPa',
  pa: 'Pa',
  v: 'V',
  volt: 'V',
  volts: 'V',
  w: 'W',
  watt: 'W',
  watts: 'W',
};

export function normalizeParamKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeUnit(unit: string): string {
  const cleaned = unit.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const alias = UNIT_ALIASES[cleaned.toLowerCase()];
  return alias ?? cleaned;
}

function unitsMatch(unitA: string, unitB: string): boolean {
  const normA = normalizeUnit(unitA).toLowerCase();
  const normB = normalizeUnit(unitB).toLowerCase();
  return normA === normB;
}

function isNumericValue(val: string): boolean {
  return STRICT_NUMBER_RE.test(val.trim());
}

/**
 * Deterministic comparison between two Test Runs — no AI involved.
 * Normalizes parameter names (case/whitespace) and unit aliases, and handles
 * both numeric deltas and categorical string transitions cleanly.
 */
export function compareTestRuns(
  runA: TestRun,
  runB: TestRun,
  subScoreLabels: string[] = []
): ComparisonResult {
  const mapA = new Map<string, Parameter>();
  for (const p of runA.parameters) {
    const key = normalizeParamKey(p.name);
    if (key && !mapA.has(key)) mapA.set(key, p);
  }

  const mapB = new Map<string, Parameter>();
  for (const p of runB.parameters) {
    const key = normalizeParamKey(p.name);
    if (key && !mapB.has(key)) mapB.set(key, p);
  }

  const allKeys = new Set<string>([...mapA.keys(), ...mapB.keys()]);
  const parameterDiffs: ParameterDiff[] = [];

  for (const key of allKeys) {
    const paramA = mapA.get(key) ?? null;
    const paramB = mapB.get(key) ?? null;
    const displayName = (paramB?.name || paramA?.name || key).trim().replace(/\s+/g, ' ');
    const group = paramB?.group || paramA?.group;

    let status: DiffStatus;
    let numericDifference: number | null = null;
    let isCategorical = false;
    let categoricalTransition: string | null = null;

    if (!paramA || !paramB) {
      status = 'missing';
    } else if (!unitsMatch(paramA.unit, paramB.unit)) {
      status = 'unit-mismatch';
    } else {
      const valA = paramA.value.trim();
      const valB = paramB.value.trim();

      if (isNumericValue(valA) && isNumericValue(valB)) {
        const numA = parseFloat(valA);
        const numB = parseFloat(valB);
        const diff = Math.round((numB - numA) * 10000) / 10000;
        numericDifference = diff;
        status = diff === 0 ? 'unchanged' : 'changed';
      } else {
        // Categorical / text value comparison
        isCategorical = true;
        if (valA.toLowerCase() === valB.toLowerCase()) {
          status = 'unchanged';
        } else {
          status = 'changed';
          categoricalTransition = `${valA || '—'} → ${valB || '—'}`;
        }
      }
    }

    parameterDiffs.push({
      name: displayName,
      group,
      status,
      runA: paramA ? { value: paramA.value.trim(), unit: normalizeUnit(paramA.unit) } : null,
      runB: paramB ? { value: paramB.value.trim(), unit: normalizeUnit(paramB.unit) } : null,
      numericDifference,
      isCategorical,
      categoricalTransition,
    });
  }

  const sortOrder: Record<DiffStatus, number> = {
    changed: 0,
    'unit-mismatch': 1,
    missing: 2,
    unchanged: 3,
  };
  parameterDiffs.sort((a, b) => sortOrder[a.status] - sortOrder[b.status]);

  const changedCount = parameterDiffs.filter((d) => d.status !== 'unchanged').length;
  const isLowIsolation = changedCount >= 3;

  const rawQualityDiff =
    runA.overallScore !== null && runB.overallScore !== null
      ? runB.overallScore - runA.overallScore
      : null;

  const subScoreDiffs: SubScoreDiff[] = subScoreLabels
    .filter((l) => l.trim().length > 0)
    .map((label) => {
      const aVal = runA.subScores?.[label] ?? null;
      const bVal = runB.subScores?.[label] ?? null;
      const diff =
        aVal !== null && bVal !== null ? Math.round((bVal - aVal) * 100) / 100 : null;
      return { label, runA: aVal, runB: bVal, difference: diff };
    });

  return {
    runA,
    runB,
    parameterDiffs,
    changedCount,
    isLowIsolation,
    outcomeDiff: {
      runA: runA.outcome,
      runB: runB.outcome,
      changed: runA.outcome !== runB.outcome,
    },
    qualityDiff: {
      runA: runA.overallScore,
      runB: runB.overallScore,
      difference: rawQualityDiff !== null ? Math.round(rawQualityDiff * 100) / 100 : null,
    },
    subScoreDiffs,
  };
}

export function formatDiff(val: number): string {
  const rounded = Math.round(val * 10000) / 10000;
  if (rounded > 0) return `+${rounded}`;
  if (rounded === 0) return '0';
  return `${rounded}`;
}

const OUTCOME_RANK: Record<OutcomeStatus, number> = {
  Success: 3,
  Partial: 2,
  Uncertain: 1,
  Failed: 0,
};

/**
 * Picks the winning trial deterministically:
 * 1. Explicit winnerRunId if present in runs.
 * 2. Highest overallScore among Success runs (tie-break: newest).
 * 3. Highest overallScore among all runs (tie-break: outcome rank, then newest).
 * 4. First Success run if no scores exist.
 */
export function pickBestTrial(runs: TestRun[], explicitWinnerId?: string): TestRun | null {
  if (runs.length === 0) return null;

  if (explicitWinnerId) {
    const pinned = runs.find((r) => r.id === explicitWinnerId);
    if (pinned) return pinned;
  }

  const scoredRuns = runs.filter((r) => r.overallScore !== null);
  if (scoredRuns.length > 0) {
    const successfulScored = scoredRuns.filter((r) => r.outcome === 'Success');
    const pool = successfulScored.length > 0 ? successfulScored : scoredRuns;
    return [...pool].sort((a, b) => {
      const scoreDiff = (b.overallScore ?? -Infinity) - (a.overallScore ?? -Infinity);
      if (scoreDiff !== 0) return scoreDiff;
      const outcomeDiff = OUTCOME_RANK[b.outcome] - OUTCOME_RANK[a.outcome];
      if (outcomeDiff !== 0) return outcomeDiff;
      return b.createdAt - a.createdAt;
    })[0];
  }

  const firstSuccess = runs.find((r) => r.outcome === 'Success');
  return firstSuccess ?? runs[0];
}

/**
 * Resolves the baseline (control) run: explicit baselineRunId if valid, else oldest logged trial.
 */
export function pickBaselineTrial(runs: TestRun[], explicitBaselineId?: string): TestRun | null {
  if (runs.length === 0) return null;
  if (explicitBaselineId) {
    const pinned = runs.find((r) => r.id === explicitBaselineId);
    if (pinned) return pinned;
  }
  return [...runs].sort((a, b) => a.createdAt - b.createdAt)[0];
}
