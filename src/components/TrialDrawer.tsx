import { useEffect, useRef, useState } from 'react';
import type {
  Experiment,
  OutcomeStatus,
  Parameter,
  ParameterGroup,
  StructuredNotes,
  TestRun,
} from '../types/experiment';
import { STUDY_TEMPLATES } from '../data/exampleStudy';
import { extractImagesFromPaste, processImageFile } from '../services/image';
import { getMediaByIds, saveMediaDataUrl } from '../services/storage';
import { AlertIcon, CloseIcon, PlusIcon, UploadIcon } from './Icons';

const OUTCOME_OPTIONS: OutcomeStatus[] = ['Success', 'Partial', 'Failed', 'Uncertain'];

export interface TrialDrawerSeed {
  mode: 'create' | 'edit' | 'clone';
  run?: TestRun;
}

interface TrialDrawerProps {
  study: Experiment;
  seed: TrialDrawerSeed;
  onClose: () => void;
  onSaveCreate: (
    runData: Omit<TestRun, 'id' | 'experimentId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onSaveEdit: (runId: string, updates: Partial<TestRun>) => Promise<void>;
}

function buildInitialParameters(study: Experiment, seed: TrialDrawerSeed): Parameter[] {
  if (seed.run && seed.run.parameters.length > 0) {
    return seed.run.parameters.map((p) => ({ ...p }));
  }

  const latestRun = study.runs[0];
  if (latestRun && latestRun.parameters.length > 0) {
    return latestRun.parameters.map((p) => ({ ...p, value: '' }));
  }

  const tpl = STUDY_TEMPLATES.find((t) => t.id === study.templateId);
  if (tpl && tpl.starterParameters.length > 0) {
    return tpl.starterParameters.map((p) => ({ ...p }));
  }

  return [{ name: '', value: '', unit: '', group: 'process' }];
}

export default function TrialDrawer({
  study,
  seed,
  onClose,
  onSaveCreate,
  onSaveEdit,
}: TrialDrawerProps) {
  const isEdit = seed.mode === 'edit' && Boolean(seed.run);
  const subScoreLabels = study.subScoreLabels || [];

  const [title, setTitle] = useState<string>(() => {
    if (seed.mode === 'edit' && seed.run) return seed.run.title;
    if (seed.mode === 'clone' && seed.run) return `${seed.run.title} (Tweak)`;
    return `Run #${study.runs.length + 1}`;
  });

  const [parameters, setParameters] = useState<Parameter[]>(() =>
    buildInitialParameters(study, seed)
  );
  const [outcome, setOutcome] = useState<OutcomeStatus>(() =>
    seed.mode === 'edit' && seed.run ? seed.run.outcome : 'Partial'
  );
  const [overallScore, setOverallScore] = useState<string>(() =>
    seed.mode === 'edit' && seed.run && seed.run.overallScore !== null
      ? String(seed.run.overallScore)
      : ''
  );
  const [subScores, setSubScores] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (seed.mode === 'edit' && seed.run?.subScores) {
      for (const label of subScoreLabels) {
        if (seed.run.subScores[label] !== undefined) {
          initial[label] = String(seed.run.subScores[label]);
        }
      }
    }
    return initial;
  });

  const [notesRaw, setNotesRaw] = useState<string>(() => {
    if (seed.mode === 'edit' && seed.run) return seed.run.notesRaw;
    if (seed.mode === 'clone' && seed.run) return `Cloned from "${seed.run.title}".\n`;
    return '';
  });
  const structuredNotes: StructuredNotes | null =
    seed.mode === 'edit' && seed.run ? seed.run.notesStructured : null;

  const [photoIds, setPhotoIds] = useState<string[]>(() =>
    seed.mode === 'edit' && seed.run ? [...(seed.run.photoIds || [])] : []
  );
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) {
          setLightboxUrl(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [lightboxUrl, onClose]);

  useEffect(() => {
    let active = true;
    if (photoIds.length > 0) {
      getMediaByIds(photoIds).then((map) => {
        if (active) setPhotoPreviews((prev) => ({ ...prev, ...map }));
      });
    }
    return () => {
      active = false;
    };
  }, [photoIds]);

  function addParam(group: ParameterGroup = 'process') {
    setParameters((prev) => [...prev, { name: '', value: '', unit: '', group }]);
  }

  function updateParam(index: number, field: keyof Parameter, value: string) {
    setParameters((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  }

  function removeParam(index: number) {
    setParameters((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function handleImageFiles(files: FileList | File[]) {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;

    try {
      const compressed = await Promise.all(valid.map((f) => processImageFile(f, 1200, 0.75)));
      const newIds: string[] = [];
      const newPreviews: Record<string, string> = {};
      for (const dataUrl of compressed) {
        const id = await saveMediaDataUrl(dataUrl);
        newIds.push(id);
        newPreviews[id] = dataUrl;
      }
      setPhotoPreviews((prev) => ({ ...prev, ...newPreviews }));
      setPhotoIds((prev) => [...prev, ...newIds]);
    } catch {
      setError('Failed to process image file.');
    }
  }

  function handlePaste(e: React.ClipboardEvent) {
    const pasted = extractImagesFromPaste(e);
    if (pasted.length > 0) {
      e.preventDefault();
      void handleImageFiles(pasted);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Trial title is required.');
      return;
    }

    const parsedScore = overallScore.trim() ? parseFloat(overallScore) : null;
    if (parsedScore !== null && (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > 10)) {
      setError('Overall score must be between 0 and 10.');
      return;
    }

    const cleanSubScores: Record<string, number> = {};
    for (const label of subScoreLabels) {
      const raw = subScores[label]?.trim();
      if (raw) {
        const num = parseFloat(raw);
        if (Number.isNaN(num) || num < 0 || num > 10) {
          setError(`"${label}" score must be between 0 and 10.`);
          return;
        }
        cleanSubScores[label] = num;
      }
    }

    const cleanParams = parameters
      .filter((p) => p.name.trim())
      .map((p) => ({
        name: p.name.trim(),
        value: p.value.trim(),
        unit: p.unit.trim(),
        group: p.group || 'process',
      }));

    setSaving(true);
    setError(null);
    try {
      if (isEdit && seed.run) {
        await onSaveEdit(seed.run.id, {
          title: title.trim(),
          parameters: cleanParams,
          outcome,
          overallScore: parsedScore,
          subScores: Object.keys(cleanSubScores).length > 0 ? cleanSubScores : undefined,
          notesRaw,
          notesStructured: structuredNotes,
          photoIds,
        });
      } else {
        await onSaveCreate({
          title: title.trim(),
          parameters: cleanParams,
          outcome,
          overallScore: parsedScore,
          subScores: Object.keys(cleanSubScores).length > 0 ? cleanSubScores : undefined,
          parentRunId: seed.mode === 'clone' && seed.run ? seed.run.id : undefined,
          notesRaw,
          notesStructured: structuredNotes,
          photoIds,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="drawer-overlay" onClick={onClose} onPaste={handlePaste}>
      <div
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="drawer-form" noValidate>
          <div className="drawer-header">
            <div>
              <h3 id="trial-drawer-title">
                {isEdit
                  ? 'Edit Trial'
                  : seed.mode === 'clone'
                  ? 'Clone & Tweak Trial'
                  : 'Log New Trial'}
              </h3>
              <span className="drawer-subtitle">
                {seed.mode === 'clone' && seed.run
                  ? `Cloned from "${seed.run.title}" — change 1 variable for clean isolation`
                  : study.title}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={onClose}
              aria-label="Close trial drawer"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="drawer-body">
            {error && (
              <div className="drawer-error-banner" role="alert">
                <AlertIcon size={14} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="trial-title-input">
                Trial Title <span className="required">*</span>
              </label>
              <input
                id="trial-title-input"
                type="text"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Run #5 — Reduce Temp to 225°C"
                autoFocus
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="trial-outcome-select">
                  Outcome
                </label>
                <select
                  id="trial-outcome-select"
                  className="form-select"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as OutcomeStatus)}
                >
                  {OUTCOME_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="trial-score-input">
                  Overall Score (0–10)
                </label>
                <input
                  id="trial-score-input"
                  type="number"
                  className="form-input"
                  min="0"
                  max="10"
                  step="0.1"
                  placeholder="e.g. 8.5"
                  value={overallScore}
                  onChange={(e) => setOverallScore(e.target.value)}
                />
              </div>
            </div>

            {subScoreLabels.length > 0 && (
              <div className="form-group">
                <span className="form-label">Trade-off Sub-Scores (0–10)</span>
                <div className="subscores-input-grid">
                  {subScoreLabels.map((label, idx) => (
                    <div key={label} className="subscore-field">
                      <label htmlFor={`subscore-${idx}`}>{label}</label>
                      <input
                        id={`subscore-${idx}`}
                        type="number"
                        className="form-input"
                        min="0"
                        max="10"
                        step="0.1"
                        placeholder="—"
                        value={subScores[label] || ''}
                        onChange={(e) =>
                          setSubScores((prev) => ({ ...prev, [label]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Parameters (Inputs vs Process) */}
            <div className="form-group">
              <div className="drawer-section-header">
                <span className="form-label" style={{ marginBottom: 0 }}>
                  Parameters (Inputs &amp; Process Settings)
                </span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => addParam('input')}
                  >
                    <PlusIcon size={12} />
                    <span>Input</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => addParam('process')}
                  >
                    <PlusIcon size={12} />
                    <span>Process</span>
                  </button>
                </div>
              </div>

              <div className="parameter-rows">
                {parameters.map((param, idx) => (
                  <div className="parameter-row-grouped" key={idx}>
                    <select
                      className="form-select group-select"
                      value={param.group || 'process'}
                      onChange={(e) => updateParam(idx, 'group', e.target.value)}
                      aria-label={`Parameter ${idx + 1} group`}
                    >
                      <option value="input">Input</option>
                      <option value="process">Process</option>
                    </select>
                    <input
                      className="form-input"
                      aria-label={`Parameter ${idx + 1} name`}
                      placeholder="Name (Temp)"
                      value={param.name}
                      onChange={(e) => updateParam(idx, 'name', e.target.value)}
                    />
                    <input
                      className="form-input"
                      aria-label={`Parameter ${idx + 1} value`}
                      placeholder="Value (228)"
                      value={param.value}
                      onChange={(e) => updateParam(idx, 'value', e.target.value)}
                    />
                    <input
                      className="form-input"
                      aria-label={`Parameter ${idx + 1} unit`}
                      placeholder="Unit (°C)"
                      value={param.unit}
                      onChange={(e) => updateParam(idx, 'unit', e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => removeParam(idx)}
                      disabled={parameters.length <= 1}
                      aria-label={`Remove parameter ${idx + 1}`}
                    >
                      <CloseIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Notes */}
            <div className="form-group">
              <label className="form-label" htmlFor="trial-notes-input">
                Observations &amp; Notes
              </label>
              <textarea
                id="trial-notes-input"
                className="form-textarea"
                rows={3}
                placeholder="Record observations, defects, or notes…"
                value={notesRaw}
                onChange={(e) => setNotesRaw(e.target.value)}
              />
            </div>

            {/* Photos */}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <span className="form-label">Result Photos / Micrographs</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files) void handleImageFiles(e.target.files);
                }}
              />
              <button
                type="button"
                className={`image-dropzone ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files) void handleImageFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={18} style={{ marginBottom: '4px', color: 'var(--color-primary)' }} />
                <div className="image-dropzone-text">
                  <strong>Upload</strong>, drag &amp; drop, or paste image (Cmd+V)
                </div>
                <div className="image-dropzone-hint">
                  Compressed locally (max 1200px) &amp; saved in IndexedDB media store
                </div>
              </button>

              {photoIds.length > 0 && (
                <div className="image-preview-grid">
                  {photoIds.map((pid) => {
                    const url = photoPreviews[pid];
                    return (
                      <div key={pid} className="image-preview-card">
                        {url ? (
                          <img
                            src={url}
                            alt="Trial attachment"
                            onClick={() => setLightboxUrl(url)}
                            style={{ cursor: 'zoom-in' }}
                          />
                        ) : (
                          <div className="media-placeholder">Loading…</div>
                        )}
                        <button
                          type="button"
                          className="image-preview-remove"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhotoIds((prev) => prev.filter((id) => id !== pid));
                          }}
                          aria-label="Remove photo"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="drawer-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Save Trial'}
            </button>
          </div>
        </form>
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
            <img src={lightboxUrl} alt="Full size preview" className="lightbox-img" />
          </div>
        </div>
      )}
    </div>
  );
}
