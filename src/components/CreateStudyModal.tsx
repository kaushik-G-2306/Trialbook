import { useEffect, useRef, useState } from 'react';
import type { StudyTemplateId } from '../types/experiment';
import { STUDY_TEMPLATES } from '../data/exampleStudy';
import { AlertIcon, ArrowRightIcon, CloseIcon } from './Icons';

interface CreateStudyModalProps {
  onClose: () => void;
  onCreate: (data: {
    title: string;
    material: string;
    templateId: StudyTemplateId;
    subScoreLabels: string[];
    description: string;
  }) => Promise<void>;
}

export default function CreateStudyModal({ onClose, onCreate }: CreateStudyModalProps) {
  const [title, setTitle] = useState('');
  const [material, setMaterial] = useState('');
  const [templateId, setTemplateId] = useState<StudyTemplateId>('blank');
  const [subScoresText, setSubScoresText] = useState('');
  const [description, setDescription] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  function handleSelectTemplate(id: StudyTemplateId) {
    setTemplateId(id);
    const tpl = STUDY_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setSubScoresText(tpl.defaultSubScores.join(', '));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a Study Title to create your study.');
      titleInputRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const subScoreLabels = subScoresText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3);

      await onCreate({
        title: title.trim(),
        material: material.trim(),
        templateId,
        subScoreLabels,
        description: description.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create study.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-study-title"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-header">
            <h3 id="create-study-title">Create New Study</h3>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={onClose}
              aria-label="Close modal"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="modal-body">
            {error && (
              <div className="drawer-error-banner" role="alert">
                <AlertIcon size={14} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="new-study-title">
                Study Title <span className="required">*</span>
              </label>
              <input
                id="new-study-title"
                ref={titleInputRef}
                type="text"
                className="form-input"
                placeholder="e.g. PETG Stringing Calibration or Espresso Dial-In"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(null);
                }}
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="new-study-material">
                Material / Setup{' '}
                <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>
                  (Optional)
                </span>
              </label>
              <input
                id="new-study-material"
                type="text"
                className="form-input"
                placeholder="e.g. Prusament PETG 0.4mm or Ethiopian Washed Beans"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
              />
            </div>

            <div className="form-group">
              <span className="form-label">Starter Template (Optional)</span>
              <div className="template-chips-grid">
                {STUDY_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`template-chip ${templateId === tpl.id ? 'active' : ''}`}
                    onClick={() => handleSelectTemplate(tpl.id)}
                  >
                    <strong>{tpl.label}</strong>
                    <span>{tpl.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 0, marginBottom: showAdvanced ? '12px' : 0 }}
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced
                ? '▾ Hide goal & trade-off sub-scores'
                : '▸ Optional: Add goal & custom sub-scores (up to 3)'}
            </button>

            {showAdvanced && (
              <>
                <div className="form-group">
                  <label className="form-label" htmlFor="new-study-subscores">
                    Custom Trade-off Sub-Scores (comma-separated, max 3)
                  </label>
                  <input
                    id="new-study-subscores"
                    type="text"
                    className="form-input"
                    placeholder="e.g. Strength, Surface Finish, Reliability"
                    value={subScoresText}
                    onChange={(e) => setSubScoresText(e.target.value)}
                  />
                  <div className="form-hint">
                    Tracked 1–10 alongside your primary Overall Score to reveal engineering trade-offs.
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="new-study-goal">
                    Target Objective
                  </label>
                  <textarea
                    id="new-study-goal"
                    className="form-textarea"
                    rows={2}
                    placeholder="What success looks like for this study…"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <span>{submitting ? 'Creating…' : 'Create Study'}</span>
              {!submitting && <ArrowRightIcon size={14} />}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
