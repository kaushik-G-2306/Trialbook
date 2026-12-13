import { useEffect } from 'react';
import type { Experiment } from '../types/experiment';
import { CloseIcon } from './Icons';

interface JsonImportModalProps {
  pendingStudies: Experiment[];
  collidingIds: Set<string>;
  onResolve: (mode: 'copy' | 'replace') => void;
  onCancel: () => void;
}

export default function JsonImportModal({
  pendingStudies,
  collidingIds,
  onResolve,
  onCancel,
}: JsonImportModalProps) {
  const collisions = pendingStudies.filter((s) => collidingIds.has(s.id));

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onCancel]);

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div
        className="modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-collision-title"
        style={{ maxWidth: '480px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 id="import-collision-title">Study Already Exists</h3>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onCancel}
            aria-label="Close modal"
          >
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="modal-body">
          <p className="muted-copy" style={{ marginBottom: '12px' }}>
            {collisions.length === 1
              ? `"${collisions[0].title}" matches an existing study in your local workspace.`
              : `${collisions.length} imported studies match existing studies in your local workspace.`}
          </p>
          <p className="muted-copy">
            Choose whether to import as a separate copy or replace the existing study.
          </p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onResolve('replace')}>
            Replace Existing
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onResolve('copy')}>
            Import as Copy
          </button>
        </div>
      </div>
    </div>
  );
}
