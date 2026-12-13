import type {
  Experiment,
  Parameter,
  ParameterGroup,
  StudyTemplateId,
  TestRun,
} from '../types/experiment';

const VALID_OUTCOMES = new Set(['Success', 'Partial', 'Failed', 'Uncertain']);
const VALID_TEMPLATES = new Set<StudyTemplateId>([
  'blank',
  'food-formulation',
  '3d-printing',
  'skincare',
]);

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return `${prefix}-${rand}`;
}

function normalizeParameters(rawParams: unknown): Parameter[] {
  if (!Array.isArray(rawParams)) return [];
  return rawParams
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p) => {
      const group: ParameterGroup | undefined =
        p.group === 'input' || p.group === 'process' ? p.group : undefined;
      return {
        name: typeof p.name === 'string' ? p.name : '',
        value: p.value !== undefined && p.value !== null ? String(p.value) : '',
        unit: typeof p.unit === 'string' ? p.unit : '',
        ...(group ? { group } : {}),
      };
    })
    .filter((p) => p.name.trim() || p.value.trim());
}

function normalizeSubScores(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const num = typeof val === 'number' ? val : Number(val);
    if (key.trim() && Number.isFinite(num)) {
      result[key.trim()] = num;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeRun(raw: unknown, expId: string, idx: number, fallbackTime: number): TestRun {
  const runObj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawScore = runObj.overallScore !== undefined ? runObj.overallScore : runObj.qualityScore;
  const parsedScore =
    typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;

  const photoIds = Array.isArray(runObj.photoIds)
    ? runObj.photoIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];

  const imageUrls = Array.isArray(runObj.imageUrls)
    ? runObj.imageUrls.filter((u): u is string => typeof u === 'string' && u.length > 0)
    : undefined;

  return {
    id: typeof runObj.id === 'string' && runObj.id ? runObj.id : `run-${expId}-${idx}`,
    experimentId:
      typeof runObj.experimentId === 'string' && runObj.experimentId
        ? runObj.experimentId
        : expId,
    title:
      typeof runObj.title === 'string' && runObj.title ? runObj.title : `Trial #${idx + 1}`,
    parameters: normalizeParameters(runObj.parameters),
    outcome: (VALID_OUTCOMES.has(runObj.outcome as string)
      ? runObj.outcome
      : 'Success') as TestRun['outcome'],
    overallScore: parsedScore,
    subScores: normalizeSubScores(runObj.subScores),
    parentRunId: typeof runObj.parentRunId === 'string' && runObj.parentRunId ? runObj.parentRunId : undefined,
    notesRaw: typeof runObj.notesRaw === 'string' ? runObj.notesRaw : '',
    notesStructured:
      runObj.notesStructured && typeof runObj.notesStructured === 'object'
        ? (runObj.notesStructured as TestRun['notesStructured'])
        : null,
    photoIds,
    ...(imageUrls && imageUrls.length > 0 ? { imageUrls } : {}),
    createdAt: typeof runObj.createdAt === 'number' ? runObj.createdAt : fallbackTime,
    updatedAt: typeof runObj.updatedAt === 'number' ? runObj.updatedAt : fallbackTime,
  };
}

/**
 * Normalizes legacy and current study records for backward-compatibility and safe JSON import.
 */
export function normalizeExperiment(raw: unknown, index = 0): Experiment {
  const now = Date.now();
  if (!raw || typeof raw !== 'object') {
    return {
      id: `exp-${index}`,
      title: 'Untitled Study',
      material: 'Standard Setup',
      description: '',
      runs: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  const rObj = raw as Record<string, unknown>;
  const expId = typeof rObj.id === 'string' && rObj.id ? rObj.id : `exp-${index}`;
  const title = typeof rObj.title === 'string' && rObj.title ? rObj.title : 'Untitled Study';
  const material = typeof rObj.material === 'string' ? rObj.material : '';
  const description = typeof rObj.description === 'string' ? rObj.description : '';
  const createdAt = typeof rObj.createdAt === 'number' ? rObj.createdAt : now;
  const updatedAt = typeof rObj.updatedAt === 'number' ? rObj.updatedAt : now;

  let runs: TestRun[] = [];
  if (Array.isArray(rObj.runs)) {
    runs = rObj.runs.map((r, rIdx) => normalizeRun(r, expId, rIdx, createdAt));
  } else if (Array.isArray(rObj.parameters)) {
    runs = [
      normalizeRun(
        {
          id: `run-${expId}-1`,
          experimentId: expId,
          title: `${title} — Initial Trial`,
          parameters: rObj.parameters,
          outcome: rObj.outcome,
          qualityScore: rObj.qualityScore,
          notesRaw: rObj.notesRaw,
          notesStructured: rObj.notesStructured,
          imageUrls: rObj.imageUrls,
        },
        expId,
        0,
        createdAt
      ),
    ];
  }

  let ingredients: Experiment['ingredients'] = [];
  if (Array.isArray(rObj.ingredients)) {
    ingredients = rObj.ingredients
      .filter((ing): ing is Record<string, unknown> => Boolean(ing && typeof ing === 'object'))
      .map((ing) => ({
        name: typeof ing.name === 'string' ? ing.name : '',
        quantity: typeof ing.quantity === 'string' ? ing.quantity : '',
        notes: typeof ing.notes === 'string' ? ing.notes : '',
      }))
      .filter((ing) => ing.name.trim() || ing.quantity.trim() || ing.notes.trim());
  }

  const subScoreLabels = Array.isArray(rObj.subScoreLabels)
    ? rObj.subScoreLabels
        .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        .map((l) => l.trim())
        .slice(0, 3)
    : undefined;

  const templateId = VALID_TEMPLATES.has(rObj.templateId as StudyTemplateId)
    ? (rObj.templateId as StudyTemplateId)
    : undefined;

  return {
    id: expId,
    title,
    material,
    ...(templateId ? { templateId } : {}),
    ...(subScoreLabels && subScoreLabels.length > 0 ? { subScoreLabels } : {}),
    ingredients,
    description,
    baselineRunId: typeof rObj.baselineRunId === 'string' && rObj.baselineRunId ? rObj.baselineRunId : undefined,
    winnerRunId: typeof rObj.winnerRunId === 'string' && rObj.winnerRunId ? rObj.winnerRunId : undefined,
    runs,
    createdAt,
    updatedAt,
    isSampleData: Boolean(rObj.isSampleData),
  };
}
