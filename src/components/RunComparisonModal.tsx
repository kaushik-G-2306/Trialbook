import { useEffect, useState } from 'react';
import type { DiffStatus, Experiment, OutcomeStatus, TestRun } from '../types/experiment';
import { compareTestRuns, formatDiff } from '../services/comparison';
import { getMediaByIds } from '../services/storage';
import { AlertIcon, CloseIcon, SwapIcon } from './Icons';

interface RunComparisonModalProps {
  study: Experiment;
  initialRunAId: string;
  initialRunBId: string;
  onClose: () => void;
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

function getStatusBadge(status: DiffStatus): { className: string; label: string } {
  switch (status) {
    case 'changed':
      return { className: 'badge-warning', label: 'Changed' };
    case 'unit-mismatch':
      return { className: 'badge-mismatch', label: 'Unit Mismatch' };
    case 'missing':
      return { className: 'badge-error', label: 'Missing' };
    default:
      return { className: 'badge-success', label: 'Same' };
  }
}

export default function RunComparisonModal({
  study,
  initialRunAId,
  initialRunBId,
  onClose,
}: RunComparisonModalProps) {
  const [runAId, setRunAId] = useState(initialRunAId);
  const [runBId, setRunBId] = useState(initialRunBId);
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) setLightboxUrl(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [lightboxUrl, onClose]);

  const runA: TestRun | undefined = study.runs.find((r) => r.id === runAId);
  const runB: TestRun | undefined = study.runs.find((r) => r.id === runBId);

  useEffect(() => {
    const ids = [...(runA?.photoIds || []), ...(runB?.photoIds || [])];
    if (ids.length === 0) return;
    let active = true;
    getMediaByIds(ids).then((map) => {
      if (active) setMediaMap((prev) => ({ ...prev, ...map }));
    });
    return () => {
      active = false;
    };
  }, [runA, runB]);

  function getRunPhotos(run?: TestRun): string[] {
    if (!run) return [];
    const fromIds = (run.photoIds || []).map((id) => mediaMap[id]).filter(Boolean);
    if (fromIds.length > 0) return fromIds;
    return run.imageUrls || [];
  }

  const photosA = getRunPhotos(runA);
  const photosB = getRunPhotos(runB);
  const comparison =
    runA && runB ? compareTestRuns(runA, runB, study.subScoreLabels || []) : null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box modal-box-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="compare-modal-title">Side-by-Side Trial Diff</h3>
            <span className="drawer-subtitle">{study.title}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close comparison"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="compare-selector-grid">
            <div>
              <label className="compare-label-a" htmlFor="compare-select-a">
                TRIAL A (REFERENCE)
              </label>
              <select
                id="compare-select-a"
                className="form-select"
                value={runAId}
                onChange={(e) => setRunAId(e.target.value)}
              >
                {study.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.outcome}
                    {r.overallScore !== null ? ` • ${r.overallScore}/10` : ''})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ marginTop: '18px' }}
              onClick={() => {
                setRunAId(runBId);
                setRunBId(runAId);
              }}
              aria-label="Swap Trial A and Trial B"
              title="Swap Trial A and Trial B"
            >
              <SwapIcon size={15} />
            </button>
            <div>
              <label className="compare-label-b" htmlFor="compare-select-b">
                TRIAL B (CANDIDATE)
              </label>
              <select
                id="compare-select-b"
                className="form-select"
                value={runBId}
                onChange={(e) => setRunBId(e.target.value)}
              >
                {study.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.outcome}
                    {r.overallScore !== null ? ` • ${r.overallScore}/10` : ''})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {comparison && (
            <>
              {comparison.isLowIsolation && (
                <div className="isolation-banner" role="status">
                  <AlertIcon size={15} />
                  <span>
                    <strong>Low Isolation:</strong> {comparison.changedCount} variables differ
                    between these trials. Isolating 1 variable at a time makes cause-and-effect clearer.
                  </span>
                </div>
              )}

              {(photosA.length > 0 || photosB.length > 0) && (
                <div className="compare-photos-grid">
                  <div>
                    <span className="compare-label-a">TRIAL A PHOTO</span>
                    {photosA[0] ? (
                      <button
                        type="button"
                        className="compare-photo-box"
                        style={{ width: '100%', padding: 0, background: 'none' }}
                        onClick={() => setLightboxUrl(photosA[0])}
                        aria-label={`Zoom photo for ${runA?.title}`}
                      >
                        <img src={photosA[0]} alt={runA?.title} />
                      </button>
                    ) : (
                      <div className="compare-photo-empty">No photo attached</div>
                    )}
                  </div>
                  <div>
                    <span className="compare-label-b">TRIAL B PHOTO</span>
                    {photosB[0] ? (
                      <button
                        type="button"
                        className="compare-photo-box"
                        style={{ width: '100%', padding: 0, background: 'none' }}
                        onClick={() => setLightboxUrl(photosB[0])}
                        aria-label={`Zoom photo for ${runB?.title}`}
                      >
                        <img src={photosB[0]} alt={runB?.title} />
                      </button>
                    ) : (
                      <div className="compare-photo-empty">No photo attached</div>
                    )}
                  </div>
                </div>
              )}

              {/* Parameter Diffs */}
              <div className="table-container" style={{ marginBottom: '20px' }}>
                <table className="comparison-table">
                  <thead>
                    <tr>
                      <th>Parameter</th>
                      <th>Trial A</th>
                      <th>Trial B</th>
                      <th>Delta / Transition</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.parameterDiffs.map((diff) => {
                      const badge = getStatusBadge(diff.status);
                      return (
                        <tr key={diff.name}>
                          <td>
                            <span style={{ fontWeight: 600 }}>{diff.name}</span>
                            {diff.group && (
                              <span className="param-group-tag">{diff.group}</span>
                            )}
                          </td>
                          <td className="mono-num">
                            {diff.runA ? `${diff.runA.value} ${diff.runA.unit}`.trim() : '—'}
                          </td>
                          <td className="mono-num">
                            {diff.runB ? `${diff.runB.value} ${diff.runB.unit}`.trim() : '—'}
                          </td>
                          <td>
                            {diff.numericDifference !== null ? (
                              <span
                                className={`diff-indicator ${
                                  diff.numericDifference > 0
                                    ? 'positive'
                                    : diff.numericDifference < 0
                                    ? 'negative'
                                    : 'neutral'
                                }`}
                              >
                                {formatDiff(diff.numericDifference)}
                                {diff.runB?.unit ? ` ${diff.runB.unit}` : ''}
                              </span>
                            ) : diff.isCategorical && diff.categoricalTransition ? (
                              <span className="diff-indicator categorical">
                                {diff.categoricalTransition}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <span className={`badge ${badge.className}`}>{badge.label}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Outcome & Scores Diff */}
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Result Metric</th>
                      <th>Trial A</th>
                      <th>Trial B</th>
                      <th>Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Outcome</td>
                      <td>
                        <span className={`badge ${getOutcomeBadgeClass(comparison.outcomeDiff.runA)}`}>
                          {comparison.outcomeDiff.runA}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${getOutcomeBadgeClass(comparison.outcomeDiff.runB)}`}>
                          {comparison.outcomeDiff.runB}
                        </span>
                      </td>
                      <td>
                        {comparison.outcomeDiff.changed ? (
                          <span className="badge badge-warning">Changed</span>
                        ) : (
                          <span className="badge badge-success">Same</span>
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Overall Score</td>
                      <td className="mono-num">{comparison.qualityDiff.runA ?? '—'}</td>
                      <td className="mono-num">{comparison.qualityDiff.runB ?? '—'}</td>
                      <td>
                        {comparison.qualityDiff.difference !== null ? (
                          <span
                            className={`diff-indicator ${
                              comparison.qualityDiff.difference > 0
                                ? 'positive'
                                : comparison.qualityDiff.difference < 0
                                ? 'negative'
                                : 'neutral'
                            }`}
                          >
                            {formatDiff(comparison.qualityDiff.difference)} pts
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                    {comparison.subScoreDiffs.map((sd) => (
                      <tr key={sd.label}>
                        <td style={{ fontWeight: 600 }}>{sd.label}</td>
                        <td className="mono-num">{sd.runA ?? '—'}</td>
                        <td className="mono-num">{sd.runB ?? '—'}</td>
                        <td>
                          {sd.difference !== null ? (
                            <span
                              className={`diff-indicator ${
                                sd.difference > 0
                                  ? 'positive'
                                  : sd.difference < 0
                                  ? 'negative'
                                  : 'neutral'
                              }`}
                            >
                              {formatDiff(sd.difference)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {lightboxUrl && (
        <div className="lightbox-modal" onClick={() => setLightboxUrl(null)}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close photo preview"
            >
              <CloseIcon size={22} />
            </button>
            <img src={lightboxUrl} alt="Full size diff preview" className="lightbox-img" />
          </div>
        </div>
      )}
    </div>
  );
}
