// ── Study & Test Run Domain Types ──

export type ParameterGroup = 'input' | 'process';

export interface Parameter {
  name: string;
  value: string;
  unit: string;
  group?: ParameterGroup;
}

export type RunParameter = Parameter;

export type OutcomeStatus = 'Success' | 'Partial' | 'Failed' | 'Uncertain';

export type StudyTemplateId = 'blank' | 'food-formulation' | '3d-printing' | 'skincare';

export interface StructuredNotes {
  summary: string;
  observations: string[];
  detectedDefects: string[];
  unknowns: string[];
}

/**
 * An individual test trial conducted within a Study
 */
export interface TestRun {
  id: string;
  experimentId: string;
  title: string;
  parameters: Parameter[];
  outcome: OutcomeStatus;
  overallScore: number | null; // 1–10 primary ranking metric
  subScores?: Record<string, number>; // up to 3 custom trade-off scores per study
  parentRunId?: string; // populated when created via Clone & Tweak
  notesRaw: string; // always preserved
  notesStructured: StructuredNotes | null;
  photoIds: string[]; // IDs stored in IndexedDB `media` store
  imageUrls?: string[]; // transient in-memory / JSON export-import only
  createdAt: number; // epoch ms
  updatedAt: number;
}

export interface Ingredient {
  name: string;
  quantity: string;
  notes: string; // material source, preparation method, etc.
}

/**
 * A Study container (e.g. "PETG Stringing Calibration" or "Sourdough Crumb Hydration")
 * Holds isolated trials, baseline/winner anchors, custom sub-score labels, and base setup.
 */
export interface Experiment {
  id: string;
  title: string;
  material: string; // Material, recipe, or machine/setup name
  templateId?: StudyTemplateId;
  subScoreLabels?: string[]; // max 3 custom metric names
  ingredients?: Ingredient[];
  description: string; // Objective / target goal
  baselineRunId?: string; // Control / starting anchor
  winnerRunId?: string; // Explicitly picked Winner anchor
  runs: TestRun[];
  createdAt: number;
  updatedAt: number;
  isSampleData?: boolean;
}

export type Study = Experiment;

// ── Comparison Types ──

export type DiffStatus = 'changed' | 'unchanged' | 'missing' | 'unit-mismatch';

export interface ParameterDiff {
  name: string;
  group?: ParameterGroup;
  status: DiffStatus;
  runA: { value: string; unit: string } | null;
  runB: { value: string; unit: string } | null;
  numericDifference: number | null;
  isCategorical: boolean;
  categoricalTransition: string | null;
}

export interface SubScoreDiff {
  label: string;
  runA: number | null;
  runB: number | null;
  difference: number | null;
}

export interface ComparisonResult {
  runA: TestRun;
  runB: TestRun;
  parameterDiffs: ParameterDiff[];
  changedCount: number;
  isLowIsolation: boolean;
  outcomeDiff: {
    runA: OutcomeStatus;
    runB: OutcomeStatus;
    changed: boolean;
  };
  qualityDiff: {
    runA: number | null;
    runB: number | null;
    difference: number | null;
  };
  subScoreDiffs: SubScoreDiff[];
}
