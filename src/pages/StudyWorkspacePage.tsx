import { useEffect, useMemo, useState } from 'react';
import type {
  Experiment,
  Ingredient,
  OutcomeStatus,
  ParameterDiff,
  TestRun,
} from '../types/experiment';
import {
  compareTestRuns,
  formatDiff,
  pickBaselineTrial,
  pickBestTrial,
} from '../services/comparison';
import { exportExperimentRunsAsCsv, exportStudyToJson } from '../services/export';
import { getMediaByIds } from '../services/storage';
import TrialDrawer, { type TrialDrawerSeed } from '../components/TrialDrawer';
import RunComparisonModal from '../components/RunComparisonModal';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';
import {
  AlertIcon,
  AnchorIcon,
  CameraIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ScaleIcon,
  TrashIcon,
  TrialbookLogo,
  TrophyIcon,
} from '../components/Icons';

type SortMode = 'best' | 'newest';
type DiffAnchor = 'winner' | 'baseline';
type OutcomeFilter = 'All' | OutcomeStatus;

interface StudyWorkspacePageProps {
  study: Experiment | null;
  onGoHome: () => void;
  onUpdateStudy: (studyId: string, updates: Partial<Experiment>) => Promise<void>;
  onDeleteStudy: (studyId: string) => Promise<void>;
  onAddRun: (
    studyId: string,
    runData: Omit<TestRun, 'id' | 'experimentId' | 'createdAt' | 'updatedAt'>
  ) => Promise<TestRun | null>;
  onUpdateRun: (studyId: string, runId: string, updates: Partial<TestRun>) => Promise<void>;
  onDeleteRun: (studyId: string, runId: string) => Promise<void>;
  onSetBaseline: (studyId: string, runId: string) => Promise<void>;
  onSetWinner: (studyId: string, runId: string) => Promise<void>;
}

function getOutcomeBadgeClass(outcome: OutcomeStatus): string {
  const map: Record<OutcomeStatus, string> = {
    Success: 'badge-success',
    Partial: 'badge-partial',
    Failed: 'badge-failed',
    Uncertain: 'badge-uncertain',
  };
  return map[outcome] || '';
}

function renderDeltaChip(diff: ParameterDiff) {
  if (diff.status === 'unchanged') return null;

  if (diff.isCategorical && diff.categoricalTransition) {
    return (
      <span
        key={diff.name}
        className="delta-chip delta-categorical"
        title={`${diff.name}: ${diff.categoricalTransition}`}
      >
        {diff.name}: {diff.categoricalTransition}
      </span>
    );
  }
  if (diff.numericDifference !== null && diff.runB) {
    const signClass = diff.numericDifference > 0 ? 'delta-pos' : 'delta-neg';
    return (
      <span key={diff.name} className={`delta-chip ${signClass}`}>
        {diff.name} {formatDiff(diff.numericDifference)}
        {diff.runB.unit ? ` ${diff.runB.unit}` : ''}
      </span>
    );
  }
  if (diff.status === 'unit-mismatch') {
    return (
      <span key={diff.name} className="delta-chip delta-warn">
        {diff.name}: unit mismatch
      </span>
    );
  }
  return (
    <span key={diff.name} className="delta-chip delta-neutral">
      {diff.name}: {diff.runB ? 'added' : 'removed'}
    </span>
  );
}

export default function StudyWorkspacePage({
  study,
  onGoHome,
  onUpdateStudy,
  onDeleteStudy,
  onAddRun,
  onUpdateRun,
  onDeleteRun,
  onSetBaseline,
  onSetWinner,
}: StudyWorkspacePageProps) {
  const [sortMode, setSortMode] = useState<SortMode>('best');
  const [diffAnchor, setDiffAnchor] = useState<DiffAnchor>('winner');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('All');
  const [openMenuRunId, setOpenMenuRunId] = useState<string | null>(null);

  const [drawerSeed, setDrawerSeed] = useState<TrialDrawerSeed | null>(null);
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [compareModalPair, setCompareModalPair] = useState<[string, string] | null>(null);

  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaMaterial, setMetaMaterial] = useState('');
  const [metaDesc, setMetaDesc] = useState('');
  const [metaIngredients, setMetaIngredients] = useState<Ingredient[]>([]);

  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | { kind: 'study'; id: string; title: string; runCount: number }
    | { kind: 'run'; id: string; title: string }
    | null
  >(null);

  useEffect(() => {
    if (!openMenuRunId) return;
    const handleOutside = () => setOpenMenuRunId(null);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuRunId(null);
    };
    window.addEventListener('click', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('click', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuRunId]);

  useEffect(() => {
    if (!lightboxUrl) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [lightboxUrl]);

  const winnerRun = useMemo(
    () => (study ? pickBestTrial(study.runs, study.winnerRunId) : null),
    [study]
  );
  const baselineRun = useMemo(
    () => (study ? pickBaselineTrial(study.runs, study.baselineRunId) : null),
    [study]
  );

  useEffect(() => {
    const ids = [...(winnerRun?.photoIds || []), ...(baselineRun?.photoIds || [])];
    if (ids.length === 0) return;
    let active = true;
    getMediaByIds(ids).then((map) => {
      if (active) setMediaMap((prev) => ({ ...prev, ...map }));
    });
    return () => {
      active = false;
    };
  }, [winnerRun, baselineRun]);

  const sortedRuns = useMemo(() => {
    if (!study) return [];
    const filtered =
      outcomeFilter === 'All'
        ? study.runs
        : study.runs.filter((r) => r.outcome === outcomeFilter);
    const copy = [...filtered];
    if (sortMode === 'best') {
      return copy.sort((a, b) => {
        if (study.winnerRunId === a.id) return -1;
        if (study.winnerRunId === b.id) return 1;
        const scoreDiff = (b.overallScore ?? -1) - (a.overallScore ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
        return b.createdAt - a.createdAt;
      });
    }
    return copy.sort((a, b) => b.createdAt - a.createdAt);
  }, [study, sortMode, outcomeFilter]);

  if (!study) {
    return (
      <div className="empty-state card" style={{ padding: '48px 24px' }}>
        <TrialbookLogo size={36} style={{ color: 'var(--color-primary)' }} />
        <h3>Study not found</h3>
        <p className="muted-copy">This study may have been deleted or moved.</p>
        <button type="button" className="btn btn-primary" onClick={onGoHome}>
          Back to Homepage
        </button>
      </div>
    );
  }

  const activeAnchorRun =
    diffAnchor === 'winner' ? winnerRun || baselineRun : baselineRun || winnerRun;

  function openMetaEditor() {
    if (!study) return;
    setMetaTitle(study.title);
    setMetaMaterial(study.material);
    setMetaDesc(study.description || '');
    setMetaIngredients(
      study.ingredients && study.ingredients.length > 0
        ? study.ingredients.map((i) => ({ ...i }))
        : []
    );
    setEditingMeta(true);
  }

  async function saveMetaEditor(e: React.FormEvent) {
    e.preventDefault();
    if (!study || !metaTitle.trim()) return;
    await onUpdateStudy(study.id, {
      title: metaTitle.trim(),
      material: metaMaterial.trim(),
      description: metaDesc.trim(),
      ingredients: metaIngredients.filter(
        (ing) => ing.name.trim() || ing.quantity.trim() || ing.notes.trim()
      ),
    });
    setEditingMeta(false);
  }

  function toggleCompareCheckbox(runId: string) {
    setSelectedCompareIds((prev) => {
      if (prev.includes(runId)) return prev.filter((id) => id !== runId);
      if (prev.length >= 2) return [prev[1], runId];
      return [...prev, runId];
    });
  }

  function getCardPhoto(run: TestRun | null): string | null {
    if (!run) return null;
    if (run.photoIds && run.photoIds.length > 0 && mediaMap[run.photoIds[0]]) {
      return mediaMap[run.photoIds[0]];
    }
    return run.imageUrls?.[0] || null;
  }

  const winnerPhoto = getCardPhoto(winnerRun);

  return (
    <div className="workspace-root">
      {/* 1. Compact Header */}
      <header className="study-header">
        <div className="study-header-main">
          <div className="study-title-row">
            <h2>{study.title}</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={openMetaEditor}
            >
              <EditIcon size={14} />
              <span>Edit Setup</span>
            </button>
          </div>
          {(study.material || study.description) && (
            <div className="study-meta-row">
              {study.material && <span className="material-pill">{study.material}</span>}
              {study.description && <span className="study-objective">{study.description}</span>}
            </div>
          )}
        </div>

        <div className="study-header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => exportExperimentRunsAsCsv(study)}
            disabled={study.runs.length === 0}
          >
            <DownloadIcon size={14} />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void exportStudyToJson(study)}
          >
            <DownloadIcon size={14} />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ color: 'var(--color-error-text)' }}
            onClick={() =>
              setPendingDeleteTarget({
                kind: 'study',
                id: study.id,
                title: study.title,
                runCount: study.runs.length,
              })
            }
            aria-label="Delete study"
            title="Delete study"
          >
            <TrashIcon size={16} />
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setDrawerSeed({ mode: 'create' })}
          >
            <PlusIcon size={15} />
            <span>Log Trial</span>
          </button>
        </div>
      </header>

      {/* Collapsible Base Setup / Ingredients */}
      {study.ingredients && study.ingredients.length > 0 && !editingMeta && (
        <details className="setup-details-bar">
          <summary>Base Setup &amp; Components ({study.ingredients.length})</summary>
          <div className="setup-details-grid">
            {study.ingredients.map((ing, i) => (
              <div key={i} className="setup-item">
                <strong>{ing.name}</strong>
                {ing.quantity && <span>{ing.quantity}</span>}
                {ing.notes && <small>{ing.notes}</small>}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Inline Metadata & Base Setup Editor */}
      {editingMeta && (
        <form className="card meta-editor-card" onSubmit={saveMetaEditor}>
          <div className="card-body">
            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="meta-study-title">
                  Study Title
                </label>
                <input
                  id="meta-study-title"
                  className="form-input"
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="meta-study-material">
                  Material / Setup (Optional)
                </label>
                <input
                  id="meta-study-material"
                  className="form-input"
                  value={metaMaterial}
                  onChange={(e) => setMetaMaterial(e.target.value)}
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="meta-study-objective">
                Objective
              </label>
              <input
                id="meta-study-objective"
                className="form-input"
                value={metaDesc}
                onChange={(e) => setMetaDesc(e.target.value)}
                placeholder="What are you optimizing for?"
              />
            </div>
            <div className="form-group">
              <div className="drawer-section-header">
                <span className="form-label" style={{ marginBottom: 0 }}>
                  Base Components / Notes
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setMetaIngredients((prev) => [...prev, { name: '', quantity: '', notes: '' }])
                  }
                >
                  <PlusIcon size={13} />
                  <span>Add Item</span>
                </button>
              </div>
              {metaIngredients.map((ing, idx) => (
                <div className="parameter-row" key={idx} style={{ marginTop: '6px' }}>
                  <input
                    className="form-input"
                    aria-label={`Component ${idx + 1} name`}
                    placeholder="Component"
                    value={ing.name}
                    onChange={(e) => {
                      const copy = [...metaIngredients];
                      copy[idx] = { ...copy[idx], name: e.target.value };
                      setMetaIngredients(copy);
                    }}
                  />
                  <input
                    className="form-input"
                    aria-label={`Component ${idx + 1} quantity`}
                    placeholder="Qty / Spec"
                    value={ing.quantity}
                    onChange={(e) => {
                      const copy = [...metaIngredients];
                      copy[idx] = { ...copy[idx], quantity: e.target.value };
                      setMetaIngredients(copy);
                    }}
                  />
                  <input
                    className="form-input"
                    aria-label={`Component ${idx + 1} notes`}
                    placeholder="Prep / Source"
                    value={ing.notes}
                    onChange={(e) => {
                      const copy = [...metaIngredients];
                      copy[idx] = { ...copy[idx], notes: e.target.value };
                      setMetaIngredients(copy);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Remove component ${idx + 1}`}
                    onClick={() =>
                      setMetaIngredients((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setEditingMeta(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                Save Setup
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 2. Baseline & Winner Strip */}
      {study.runs.length > 0 && (
        <section className="anchors-strip" aria-label="Study leader and baseline">
          {/* Winner Card */}
          <div className="anchor-card winner-card">
            <div className="anchor-card-top">
              <span className="anchor-tag winner">
                <TrophyIcon size={13} />
                <span>{study.winnerRunId === winnerRun?.id ? 'Pinned Winner' : 'Top Scoring'}</span>
              </span>
              {winnerRun?.overallScore !== null && winnerRun?.overallScore !== undefined && (
                <strong className="anchor-score">{winnerRun.overallScore} / 10</strong>
              )}
            </div>
            {winnerRun && (
              <>
                <div className="anchor-card-content">
                  {winnerPhoto && (
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(winnerPhoto)}
                      style={{ border: 'none', background: 'none', padding: 0, cursor: 'zoom-in' }}
                      aria-label={`Zoom photo for ${winnerRun.title}`}
                    >
                      <img src={winnerPhoto} alt={winnerRun.title} className="anchor-thumb" />
                    </button>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="anchor-title">{winnerRun.title}</div>
                    {study.subScoreLabels &&
                      study.subScoreLabels.length > 0 &&
                      winnerRun.subScores && (
                        <div className="subscores-pill-row">
                          {study.subScoreLabels.map((lbl) =>
                            winnerRun.subScores?.[lbl] !== undefined ? (
                              <span key={lbl} className="subscore-pill">
                                {lbl}: <strong className="mono-num">{winnerRun.subScores[lbl]}</strong>
                              </span>
                            ) : null
                          )}
                        </div>
                      )}
                    <div className="anchor-params-row">
                      {winnerRun.parameters.slice(0, 4).map((p, i) => (
                        <span key={i} className="param-mini-pill">
                          {p.name}: {p.value}
                          {p.unit ? ` ${p.unit}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="anchor-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setDrawerSeed({ mode: 'clone', run: winnerRun })}
                  >
                    <CopyIcon size={13} />
                    <span>Clone Winner &amp; Tweak</span>
                  </button>
                  {baselineRun && baselineRun.id !== winnerRun.id && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setCompareModalPair([baselineRun.id, winnerRun.id])}
                    >
                      <ScaleIcon size={13} />
                      <span>Diff vs. Baseline</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Baseline Control Card */}
          <div className="anchor-card baseline-card">
            <div className="anchor-card-top">
              <span className="anchor-tag baseline">
                <AnchorIcon size={13} />
                <span>Baseline Control</span>
              </span>
              {baselineRun?.overallScore !== null && baselineRun?.overallScore !== undefined && (
                <span className="anchor-score-muted">{baselineRun.overallScore} / 10</span>
              )}
            </div>
            {baselineRun && (
              <>
                <div className="anchor-card-content">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="anchor-title">{baselineRun.title}</div>
                    {study.subScoreLabels &&
                      study.subScoreLabels.length > 0 &&
                      baselineRun.subScores && (
                        <div className="subscores-pill-row">
                          {study.subScoreLabels.map((lbl) =>
                            baselineRun.subScores?.[lbl] !== undefined ? (
                              <span key={lbl} className="param-mini-pill">
                                {lbl}: <strong>{baselineRun.subScores[lbl]}</strong>
                              </span>
                            ) : null
                          )}
                        </div>
                      )}
                    <div className="anchor-params-row">
                      {baselineRun.parameters.slice(0, 4).map((p, i) => (
                        <span key={i} className="param-mini-pill">
                          {p.name}: {p.value}
                          {p.unit ? ` ${p.unit}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="anchor-card-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setDrawerSeed({ mode: 'clone', run: baselineRun })}
                  >
                    <CopyIcon size={13} />
                    <span>Clone Baseline</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 3. Trials Table */}
      <section className="trials-section" aria-label="Logged trials">
        <div className="trials-toolbar">
          <div className="trials-toolbar-left">
            <h3>Trials ({study.runs.length})</h3>
            {selectedCompareIds.length === 2 ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  setCompareModalPair([selectedCompareIds[0], selectedCompareIds[1]])
                }
              >
                <ScaleIcon size={14} />
                <span>Compare Selected (2)</span>
              </button>
            ) : (
              study.runs.length >= 2 && (
                <span className="compare-hint-pill">
                  {selectedCompareIds.length === 1
                    ? 'Select 1 more trial to compare'
                    : 'Tick any 2 trials to compare side by side'}
                </span>
              )
            )}
          </div>

          {study.runs.length > 0 && (
            <div className="trials-toolbar-controls">
              {study.runs.length >= 3 && (
                <div className="outcome-filter-pills" role="group" aria-label="Filter by outcome">
                  {(['All', 'Success', 'Partial', 'Failed'] as OutcomeFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`filter-pill-btn ${outcomeFilter === f ? 'active' : ''}`}
                      onClick={() => setOutcomeFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}

              <div className="segmented-control" role="group" aria-label="Sort trials">
                <button
                  type="button"
                  className={sortMode === 'best' ? 'active' : ''}
                  onClick={() => setSortMode('best')}
                >
                  Best Score
                </button>
                <button
                  type="button"
                  className={sortMode === 'newest' ? 'active' : ''}
                  onClick={() => setSortMode('newest')}
                >
                  Newest
                </button>
              </div>

              <div className="segmented-control" role="group" aria-label="Inline delta reference">
                <span className="segmented-label">Diff vs:</span>
                <button
                  type="button"
                  className={diffAnchor === 'winner' ? 'active' : ''}
                  onClick={() => setDiffAnchor('winner')}
                >
                  Winner
                </button>
                <button
                  type="button"
                  className={diffAnchor === 'baseline' ? 'active' : ''}
                  onClick={() => setDiffAnchor('baseline')}
                >
                  Baseline
                </button>
              </div>
            </div>
          )}
        </div>

        {study.runs.length === 0 ? (
          <div className="empty-state card" style={{ padding: '44px 24px' }}>
            <TrialbookLogo size={36} style={{ color: 'var(--color-primary)' }} />
            <h3>No trials logged yet</h3>
            <p className="muted-copy" style={{ maxWidth: '380px' }}>
              Log your first trial to establish a Baseline control, then clone &amp; tweak one variable at a time.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setDrawerSeed({ mode: 'create' })}
            >
              <PlusIcon size={15} />
              <span>Log Trial #1 (Baseline)</span>
            </button>
          </div>
        ) : (
          <div className="table-container">
            <table className="trials-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }} aria-label="Select for comparison" />
                  <th>Trial &amp; Isolation</th>
                  <th>Changes vs. {diffAnchor === 'winner' ? 'Winner' : 'Baseline'}</th>
                  <th>Outcome</th>
                  <th>Score</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedRuns.map((run) => {
                  const isWinner = winnerRun?.id === run.id;
                  const isBaseline = baselineRun?.id === run.id;
                  const parentRef = run.parentRunId
                    ? study.runs.find((r) => r.id === run.parentRunId)
                    : baselineRun;
                  const isolationCheck =
                    parentRef && parentRef.id !== run.id
                      ? compareTestRuns(parentRef, run)
                      : null;

                  const anchorDiff =
                    activeAnchorRun && activeAnchorRun.id !== run.id
                      ? compareTestRuns(activeAnchorRun, run, study.subScoreLabels)
                      : null;

                  const photoCount =
                    (run.photoIds?.length || 0) || (run.imageUrls?.length || 0);
                  const isChecked = selectedCompareIds.includes(run.id);
                  const scorePct =
                    run.overallScore !== null ? Math.min(100, Math.max(0, run.overallScore * 10)) : 0;
                  const scoreBarTone =
                    run.overallScore !== null && run.overallScore >= 7.5
                      ? 'high'
                      : run.overallScore !== null && run.overallScore < 5
                      ? 'low'
                      : '';

                  return (
                    <tr key={run.id} className={isWinner ? 'row-winner' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          className="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCompareCheckbox(run.id)}
                          aria-label={`Select ${run.title} for comparison`}
                        />
                      </td>
                      <td>
                        <div className="trial-title-cell">
                          <button
                            type="button"
                            className="trial-title-link"
                            onClick={() => setDrawerSeed({ mode: 'edit', run })}
                          >
                            {run.title}
                          </button>
                          <div className="trial-badges-row">
                            {isWinner && (
                              <span className="role-badge winner">
                                <TrophyIcon size={11} />
                                <span>Winner</span>
                              </span>
                            )}
                            {isBaseline && (
                              <span className="role-badge baseline">
                                <AnchorIcon size={11} />
                                <span>Baseline</span>
                              </span>
                            )}
                            {isolationCheck?.isLowIsolation && (
                              <span
                                className="role-badge isolation-warn"
                                title={`${isolationCheck.changedCount} parameters changed vs. parent/baseline`}
                              >
                                <AlertIcon size={11} />
                                <span>Low isolation ({isolationCheck.changedCount} vars)</span>
                              </span>
                            )}
                            {photoCount > 0 && (
                              <span className="role-badge neutral">
                                <CameraIcon size={11} />
                                <span>{photoCount}</span>
                              </span>
                            )}
                          </div>
                          {run.notesRaw && (
                            <div className="trial-note-snippet">
                              {run.notesRaw.slice(0, 90)}
                              {run.notesRaw.length > 90 ? '…' : ''}
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        {activeAnchorRun?.id === run.id ? (
                          <span className="muted-anchor-label">
                            Reference ({diffAnchor === 'winner' ? 'Winner' : 'Baseline'})
                          </span>
                        ) : anchorDiff ? (
                          <div className="delta-chips-wrap">
                            {anchorDiff.parameterDiffs
                              .filter((d) => d.status !== 'unchanged')
                              .slice(0, 4)
                              .map(renderDeltaChip)}
                            {anchorDiff.changedCount === 0 && (
                              <span className="delta-chip delta-neutral">Identical params</span>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={`badge ${getOutcomeBadgeClass(run.outcome)}`}>
                          {run.outcome}
                        </span>
                      </td>
                      <td>
                        <div className="score-cell">
                          <div className="score-value-row">
                            <strong>{run.overallScore !== null ? run.overallScore : '—'}</strong>
                            {run.overallScore !== null && (
                              <span className="score-denom">/10</span>
                            )}
                          </div>
                          {run.overallScore !== null && (
                            <div className="score-bar-track" aria-hidden="true">
                              <div
                                className={`score-bar-fill ${scoreBarTone}`}
                                style={{ width: `${scorePct}%` }}
                              />
                            </div>
                          )}
                          {study.subScoreLabels &&
                            study.subScoreLabels.length > 0 &&
                            run.subScores && (
                              <div className="subscores-mini">
                                {study.subScoreLabels
                                  .filter((l) => run.subScores?.[l] !== undefined)
                                  .map((l) => `${l.slice(0, 4)}: ${run.subScores![l]}`)
                                  .join(' · ')}
                              </div>
                            )}
                        </div>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setDrawerSeed({ mode: 'clone', run })}
                          >
                            <CopyIcon size={12} />
                            <span>Clone</span>
                          </button>
                          {activeAnchorRun && activeAnchorRun.id !== run.id && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setCompareModalPair([activeAnchorRun.id, run.id])}
                            >
                              <ScaleIcon size={12} />
                              <span>Diff</span>
                            </button>
                          )}
                          <div className="action-menu-wrap">
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label={`More actions for ${run.title}`}
                              aria-expanded={openMenuRunId === run.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuRunId((cur) => (cur === run.id ? null : run.id));
                              }}
                            >
                              <MoreHorizontalIcon size={16} />
                            </button>
                            {openMenuRunId === run.id && (
                              <div
                                className="action-menu-dropdown"
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!isWinner && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="action-menu-item"
                                    onClick={() => {
                                      setOpenMenuRunId(null);
                                      void onSetWinner(study.id, run.id);
                                    }}
                                  >
                                    <TrophyIcon size={14} />
                                    <span>Pick as Winner</span>
                                  </button>
                                )}
                                {!isBaseline && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="action-menu-item"
                                    onClick={() => {
                                      setOpenMenuRunId(null);
                                      void onSetBaseline(study.id, run.id);
                                    }}
                                  >
                                    <AnchorIcon size={14} />
                                    <span>Set as Baseline</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="action-menu-item"
                                  onClick={() => {
                                    setOpenMenuRunId(null);
                                    setDrawerSeed({ mode: 'edit', run });
                                  }}
                                >
                                  <EditIcon size={14} />
                                  <span>Edit Trial</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="action-menu-item danger"
                                  onClick={() => {
                                    setOpenMenuRunId(null);
                                    setPendingDeleteTarget({
                                      kind: 'run',
                                      id: run.id,
                                      title: run.title,
                                    });
                                  }}
                                >
                                  <TrashIcon size={14} />
                                  <span>Delete Trial</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {drawerSeed && (
        <TrialDrawer
          study={study}
          seed={drawerSeed}
          onClose={() => setDrawerSeed(null)}
          onSaveCreate={async (data) => {
            await onAddRun(study.id, data);
          }}
          onSaveEdit={async (runId, updates) => {
            await onUpdateRun(study.id, runId, updates);
          }}
        />
      )}

      {compareModalPair && (
        <RunComparisonModal
          study={study}
          initialRunAId={compareModalPair[0]}
          initialRunBId={compareModalPair[1]}
          onClose={() => setCompareModalPair(null)}
        />
      )}

      {lightboxUrl && (
        <div className="lightbox-modal" onClick={() => setLightboxUrl(null)}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close image preview"
            >
              <CloseIcon size={22} />
            </button>
            <img src={lightboxUrl} alt="Trial micrograph" className="lightbox-img" />
          </div>
        </div>
      )}

      {pendingDeleteTarget && (
        <ConfirmDeleteModal
          title={pendingDeleteTarget.kind === 'study' ? 'Delete Study?' : 'Delete Trial?'}
          message={
            pendingDeleteTarget.kind === 'study'
              ? `Are you sure you want to delete "${pendingDeleteTarget.title}" and its ${pendingDeleteTarget.runCount} trial(s)? You will have 5 seconds to undo.`
              : `Are you sure you want to delete "${pendingDeleteTarget.title}"? You will have 5 seconds to undo.`
          }
          confirmLabel={pendingDeleteTarget.kind === 'study' ? 'Delete Study' : 'Delete Trial'}
          onCancel={() => setPendingDeleteTarget(null)}
          onConfirm={() => {
            const target = pendingDeleteTarget;
            setPendingDeleteTarget(null);
            if (target.kind === 'study') {
              void onDeleteStudy(target.id);
            } else {
              void onDeleteRun(study.id, target.id);
            }
          }}
        />
      )}
    </div>
  );
}
