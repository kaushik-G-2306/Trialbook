import type { Experiment, Ingredient, Parameter, TestRun } from '../types/experiment';
import {
  compareTestRuns,
  formatDiff,
  normalizeParamKey,
  normalizeUnit,
  pickBaselineTrial,
  pickBestTrial,
} from './comparison';
import { generateId, normalizeExperiment } from './experiments';
import { getMediaByIds, putStudy } from './storage';

export interface PortableTrialExport {
  trialNumber: number;
  title: string;
  role?: string;
  clonedFrom?: string;
  outcome: TestRun['outcome'];
  overallScore: number | null;
  subScores?: Record<string, number>;
  parameters: Array<{
    name: string;
    value: string;
    unit?: string;
    group?: Parameter['group'];
  }>;
  changesVsBaseline?: string;
  notes?: string;
  photos?: string[];
  loggedAt: string;
}

export interface PortableStudyExport {
  schemaVersion: 2;
  title: string;
  material?: string;
  objective?: string;
  template?: Experiment['templateId'];
  subScoreLabels?: string[];
  baseSetup?: Ingredient[];
  baselineTrial?: string;
  winnerTrial?: string;
  exportedAt: string;
  trials: PortableTrialExport[];
}

function getRunRoleLabel(
  runId: string,
  winnerId?: string,
  baselineId?: string
): string | undefined {
  const roles: string[] = [];
  if (winnerId === runId) roles.push('Winner');
  if (baselineId === runId) roles.push('Baseline');
  return roles.length > 0 ? roles.join(' / ') : undefined;
}

function summarizeChangesVsBaseline(baseline: TestRun | null, run: TestRun): string {
  if (!baseline || baseline.id === run.id) return '';
  const diff = compareTestRuns(baseline, run);
  return diff.parameterDiffs
    .filter((d) => d.status !== 'unchanged')
    .map((d) => {
      if (d.isCategorical && d.categoricalTransition) {
        return `${d.name}: ${d.categoricalTransition}`;
      }
      if (d.numericDifference !== null && d.runB) {
        return `${d.name} ${formatDiff(d.numericDifference)}${d.runB.unit ? ` ${d.runB.unit}` : ''}`;
      }
      if (d.status === 'unit-mismatch' && d.runA && d.runB) {
        return `${d.name}: ${d.runA.value} ${d.runA.unit} -> ${d.runB.value} ${d.runB.unit}`;
      }
      return `${d.name}: ${d.runB ? 'added' : 'removed'}`;
    })
    .join('; ');
}

function formatReadableDate(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Builds a clean, human-readable portable JSON export (stripping internal UUIDs and empty noise)
 * while retaining full round-trip fidelity on re-import.
 */
export function buildPortableStudyPayload(
  study: Experiment,
  mediaMap: Record<string, string>
): PortableStudyExport {
  const chronologicalRuns = [...study.runs].sort((a, b) => a.createdAt - b.createdAt);
  const baseline = pickBaselineTrial(study.runs, study.baselineRunId);
  const winner = pickBestTrial(study.runs, study.winnerRunId);

  const trials: PortableTrialExport[] = chronologicalRuns.map((run, idx) => {
    const resolvedUrls = (run.photoIds || [])
      .map((id) => mediaMap[id])
      .filter((url): url is string => Boolean(url));
    const photos = resolvedUrls.length > 0 ? resolvedUrls : run.imageUrls || [];
    const parent = run.parentRunId
      ? study.runs.find((r) => r.id === run.parentRunId)
      : undefined;
    const role = getRunRoleLabel(run.id, winner?.id, baseline?.id);
    const deltaSummary = summarizeChangesVsBaseline(baseline, run);

    return {
      trialNumber: idx + 1,
      title: run.title,
      ...(role ? { role } : {}),
      ...(parent ? { clonedFrom: parent.title } : {}),
      outcome: run.outcome,
      overallScore: run.overallScore,
      ...(run.subScores && Object.keys(run.subScores).length > 0
        ? { subScores: run.subScores }
        : {}),
      parameters: run.parameters.map((p) => ({
        name: p.name,
        value: p.value,
        ...(p.unit ? { unit: normalizeUnit(p.unit) } : {}),
        ...(p.group ? { group: p.group } : {}),
      })),
      ...(deltaSummary ? { changesVsBaseline: deltaSummary } : {}),
      ...(run.notesRaw.trim() ? { notes: run.notesRaw.trim() } : {}),
      ...(photos.length > 0 ? { photos } : {}),
      loggedAt: new Date(run.createdAt).toISOString(),
    };
  });

  return {
    schemaVersion: 2,
    title: study.title,
    ...(study.material ? { material: study.material } : {}),
    ...(study.description ? { objective: study.description } : {}),
    ...(study.templateId && study.templateId !== 'blank' ? { template: study.templateId } : {}),
    ...(study.subScoreLabels && study.subScoreLabels.length > 0
      ? { subScoreLabels: study.subScoreLabels }
      : {}),
    ...(study.ingredients && study.ingredients.length > 0
      ? { baseSetup: study.ingredients }
      : {}),
    ...(baseline ? { baselineTrial: baseline.title } : {}),
    ...(winner ? { winnerTrial: winner.title } : {}),
    exportedAt: new Date().toISOString(),
    trials,
  };
}

export async function exportStudyToJson(study: Experiment): Promise<void> {
  const allPhotoIds = study.runs.flatMap((r) => r.photoIds || []);
  const mediaMap = await getMediaByIds(allPhotoIds);
  const portable = buildPortableStudyPayload(study, mediaMap);
  const dataStr = JSON.stringify(portable, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  downloadBlob(blob, `${slugify(study.title)}.json`);
}

/**
 * Builds a clean spreadsheet-ready CSV (UTF-8 BOM, no internal UUIDs, individual parameter columns).
 */
export function buildExperimentCsv(experiment: Experiment): string {
  const chronologicalRuns = [...experiment.runs].sort((a, b) => a.createdAt - b.createdAt);
  const baseline = pickBaselineTrial(experiment.runs, experiment.baselineRunId);
  const winner = pickBestTrial(experiment.runs, experiment.winnerRunId);
  const subLabels = experiment.subScoreLabels || [];

  // Discover unique parameters across all trials, ordered inputs first then process
  interface ParamColumnMeta {
    key: string;
    label: string;
    sharedUnit: string | null;
    groupOrder: number;
  }

  const paramColumnsMap = new Map<
    string,
    { label: string; units: Set<string>; groupOrder: number }
  >();

  for (const run of chronologicalRuns) {
    for (const p of run.parameters) {
      const key = normalizeParamKey(p.name);
      if (!key) continue;
      const unit = normalizeUnit(p.unit);
      const groupOrder = p.group === 'input' ? 0 : 1;
      const existing = paramColumnsMap.get(key);
      if (!existing) {
        paramColumnsMap.set(key, {
          label: p.name.trim(),
          units: new Set(unit ? [unit] : []),
          groupOrder,
        });
      } else {
        if (unit) existing.units.add(unit);
      }
    }
  }

  const paramColumns: ParamColumnMeta[] = Array.from(paramColumnsMap.entries())
    .sort((a, b) => a[1].groupOrder - b[1].groupOrder)
    .map(([key, info]) => {
      const sharedUnit = info.units.size === 1 ? Array.from(info.units)[0] : null;
      return {
        key,
        label: sharedUnit ? `${info.label} (${sharedUnit})` : info.label,
        sharedUnit,
        groupOrder: info.groupOrder,
      };
    });

  const headers = [
    'Trial #',
    'Trial Title',
    'Role',
    'Outcome',
    'Overall Score',
    ...subLabels,
    ...paramColumns.map((c) => c.label),
    'Changes vs. Baseline',
    'Notes',
    'Photos',
    'Date',
    'Study',
    'Material / Setup',
  ];

  const rows = chronologicalRuns.map((r, idx) => {
    const role = getRunRoleLabel(r.id, winner?.id, baseline?.id) || '';
    const paramCells = paramColumns.map((col) => {
      const match = r.parameters.find((p) => normalizeParamKey(p.name) === col.key);
      if (!match) return '';
      const val = match.value.trim();
      const unit = normalizeUnit(match.unit);
      if (col.sharedUnit !== null || !unit) {
        return formatCsvCell(val);
      }
      return formatCsvCell(`${val} ${unit}`);
    });

    const deltaSummary = summarizeChangesVsBaseline(baseline, r);
    const photoCount = (r.photoIds?.length || 0) || (r.imageUrls?.length || 0);

    return [
      String(idx + 1),
      formatCsvCell(r.title),
      formatCsvCell(role),
      formatCsvCell(r.outcome),
      r.overallScore !== null ? String(r.overallScore) : '',
      ...subLabels.map((l) =>
        r.subScores?.[l] !== undefined ? String(r.subScores[l]) : ''
      ),
      ...paramCells,
      formatCsvCell(deltaSummary),
      formatCsvCell(r.notesRaw.trim()),
      String(photoCount),
      formatCsvCell(formatReadableDate(r.createdAt)),
      formatCsvCell(experiment.title),
      formatCsvCell(experiment.material || ''),
    ];
  });

  return '\uFEFF' + [headers.map(formatCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function exportExperimentRunsAsCsv(experiment: Experiment): void {
  const csvContent = buildExperimentCsv(experiment);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `${slugify(experiment.title)}_trials.csv`);
}

/**
 * Parses and normalizes JSON text containing either polished schemaVersion 2 or legacy study exports.
 */
export function parseImportedStudiesJson(jsonText: string): Experiment[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid Trialbook study export.');
  }

  const rawItems = Array.isArray(parsed) ? parsed : [parsed];
  const validItems = rawItems.filter(
    (item): item is Record<string, unknown> =>
      Boolean(
        item &&
          typeof item === 'object' &&
          ('title' in item || 'runs' in item || 'trials' in item)
      )
  );

  if (validItems.length === 0) {
    throw new Error('No valid study records found in this JSON file.');
  }

  return validItems.map((item, idx) => {
    if (Array.isArray(item.trials)) {
      return convertPortableV2ToExperiment(item, idx);
    }
    return normalizeExperiment(item, idx);
  });
}

function convertPortableV2ToExperiment(raw: Record<string, unknown>, idx: number): Experiment {
  const studyId = typeof raw.id === 'string' && raw.id ? raw.id : generateId('study');
  const rawTrials = Array.isArray(raw.trials) ? raw.trials : [];
  const now = Date.now();

  const titleToRunId = new Map<string, string>();
  const convertedRuns: TestRun[] = rawTrials.map((t, tIdx) => {
    const tObj = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const runId = generateId('run');
    const title = typeof tObj.title === 'string' && tObj.title ? tObj.title : `Trial #${tIdx + 1}`;
    titleToRunId.set(title, runId);

    const parsedDate =
      typeof tObj.loggedAt === 'string' ? Date.parse(tObj.loggedAt) : NaN;
    const timestamp = Number.isFinite(parsedDate) ? parsedDate : now + tIdx;

    return {
      id: runId,
      experimentId: studyId,
      title,
      parameters: Array.isArray(tObj.parameters) ? (tObj.parameters as Parameter[]) : [],
      outcome: (typeof tObj.outcome === 'string' ? tObj.outcome : 'Partial') as TestRun['outcome'],
      overallScore: typeof tObj.overallScore === 'number' ? tObj.overallScore : null,
      subScores:
        tObj.subScores && typeof tObj.subScores === 'object'
          ? (tObj.subScores as Record<string, number>)
          : undefined,
      notesRaw: typeof tObj.notes === 'string' ? tObj.notes : '',
      notesStructured: null,
      photoIds: [],
      imageUrls: Array.isArray(tObj.photos)
        ? tObj.photos.filter((u): u is string => typeof u === 'string')
        : undefined,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });

  // Resolve parentRunId, baselineRunId, winnerRunId from readable titles/roles
  let baselineRunId: string | undefined;
  let winnerRunId: string | undefined;

  rawTrials.forEach((t, tIdx) => {
    const tObj = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const run = convertedRuns[tIdx];
    if (typeof tObj.clonedFrom === 'string') {
      run.parentRunId = titleToRunId.get(tObj.clonedFrom);
    }
    if (typeof tObj.role === 'string') {
      if (tObj.role.includes('Baseline')) baselineRunId = run.id;
      if (tObj.role.includes('Winner')) winnerRunId = run.id;
    }
  });

  if (!baselineRunId && typeof raw.baselineTrial === 'string') {
    baselineRunId = titleToRunId.get(raw.baselineTrial);
  }
  if (!winnerRunId && typeof raw.winnerTrial === 'string') {
    winnerRunId = titleToRunId.get(raw.winnerTrial);
  }

  return normalizeExperiment(
    {
      id: studyId,
      title: raw.title,
      material: raw.material,
      description: raw.objective,
      templateId: raw.template,
      subScoreLabels: raw.subScoreLabels,
      ingredients: raw.baseSetup,
      baselineRunId,
      winnerRunId,
      // Store newest-first internally
      runs: [...convertedRuns].reverse(),
      createdAt: convertedRuns[0]?.createdAt ?? now,
      updatedAt: now,
    },
    idx
  );
}

/**
 * Remaps IDs when importing as a copy so imported studies never collide with existing ones.
 */
export function prepareStudyForImport(
  study: Experiment,
  existingIds: Set<string>,
  mode: 'copy' | 'replace',
  replaceTargetId?: string
): Experiment {
  if (mode === 'replace') {
    const targetId = replaceTargetId || study.id;
    return {
      ...study,
      id: targetId,
      runs: study.runs.map((r) => ({ ...r, experimentId: targetId })),
      updatedAt: Date.now(),
    };
  }

  const hasIdCollision = existingIds.has(study.id);
  if (!hasIdCollision && !replaceTargetId) {
    return {
      ...study,
      updatedAt: Date.now(),
    };
  }

  const newStudyId = generateId('study');
  const runIdMap = new Map<string, string>();
  for (const r of study.runs) {
    runIdMap.set(r.id, generateId('run'));
  }

  const clonedRuns: TestRun[] = study.runs.map((r) => ({
    ...r,
    id: runIdMap.get(r.id) || generateId('run'),
    experimentId: newStudyId,
    parentRunId: r.parentRunId ? runIdMap.get(r.parentRunId) : undefined,
    photoIds: r.imageUrls && r.imageUrls.length > 0 ? [] : r.photoIds,
  }));

  return {
    ...study,
    id: newStudyId,
    title: `${study.title} (Imported)`,
    baselineRunId: study.baselineRunId ? runIdMap.get(study.baselineRunId) : undefined,
    winnerRunId: study.winnerRunId ? runIdMap.get(study.winnerRunId) : undefined,
    runs: clonedRuns,
    updatedAt: Date.now(),
  };
}

export async function importStudyRecord(
  study: Experiment,
  existingIds: Set<string>,
  mode: 'copy' | 'replace',
  replaceTargetId?: string
): Promise<Experiment> {
  const prepared = prepareStudyForImport(study, existingIds, mode, replaceTargetId);
  return putStudy(prepared);
}

const STRICT_NUM_RE = /^-?\d+(?:\.\d+)?$/;

function formatCsvCell(value: string): string {
  if (!value) return '""';
  if (STRICT_NUM_RE.test(value)) return value;
  const formulaSafe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'trialbook_study'
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
