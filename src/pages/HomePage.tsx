import { useState } from 'react';
import type { Experiment } from '../types/experiment';
import { pickBestTrial } from '../services/comparison';
import {
  ArrowRightIcon,
  PlusIcon,
  SparklesIcon,
  TrialbookLogo,
  TrophyIcon,
  UploadIcon,
} from '../components/Icons';

interface HomePageProps {
  studies: Experiment[];
  onOpenCreateStudy: () => void;
  onLoadExampleStudy: () => Promise<void>;
  onTriggerImport: () => void;
  onSelectStudy: (studyId: string) => void;
}

export default function HomePage({
  studies,
  onOpenCreateStudy,
  onLoadExampleStudy,
  onTriggerImport,
  onSelectStudy,
}: HomePageProps) {
  const [loadingExample, setLoadingExample] = useState(false);

  async function handleLoadExample() {
    setLoadingExample(true);
    try {
      await onLoadExampleStudy();
    } finally {
      setLoadingExample(false);
    }
  }

  if (studies.length === 0) {
    return (
      <div className="empty-workspace">
        <div className="empty-workspace-card">
          <div className="empty-workspace-badge">
            <TrialbookLogo size={14} />
            <span>Trialbook</span>
          </div>
          <h2>Keep track of test runs and see what changed</h2>
          <p className="empty-workspace-lead">
            Save the settings, notes, and photos for each run. When you adjust a recipe or machine setup, you can see what shifted and which version worked best.
          </p>

          <div className="onboarding-steps">
            <div className="onboarding-step">
              <span className="onboarding-step-num">1</span>
              <strong>Record a baseline</strong>
              <span>Save your starting recipe, material, or machine settings.</span>
            </div>
            <div className="onboarding-step">
              <span className="onboarding-step-num">2</span>
              <strong>Copy and adjust</strong>
              <span>Duplicate a run when you tweak a setting so changes stay clear.</span>
            </div>
            <div className="onboarding-step">
              <span className="onboarding-step-num">3</span>
              <strong>Compare and choose</strong>
              <span>Put any two runs side by side with their photos and scores.</span>
            </div>
          </div>

          <div className="empty-workspace-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onOpenCreateStudy}>
              <PlusIcon size={16} />
              <span>Create First Study</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              disabled={loadingExample}
              onClick={() => void handleLoadExample()}
            >
              <SparklesIcon size={16} />
              <span>{loadingExample ? 'Loading…' : 'Load Example Study'}</span>
            </button>
          </div>
          <div className="empty-workspace-footnote">
            Saved in your browser with CSV and JSON export. No account needed.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="home-root">
      <header className="home-header">
        <div>
          <h2>Your Studies</h2>
          <p className="muted-copy" style={{ fontSize: '0.875rem' }}>
            Pick a study to log trials, diff parameters against your baseline, or review the leading candidate.
          </p>
        </div>
        <div className="study-header-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onTriggerImport}>
            <UploadIcon size={14} />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loadingExample}
            onClick={() => void handleLoadExample()}
          >
            <SparklesIcon size={14} />
            <span>{loadingExample ? 'Loading…' : 'Load Example'}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onOpenCreateStudy}>
            <PlusIcon size={15} />
            <span>New Study</span>
          </button>
        </div>
      </header>

      <div className="home-studies-grid">
        {studies.map((study) => {
          const best = pickBestTrial(study.runs, study.winnerRunId);
          const successCount = study.runs.filter((r) => r.outcome === 'Success').length;
          return (
            <button
              key={study.id}
              type="button"
              className="home-study-card"
              onClick={() => onSelectStudy(study.id)}
            >
              <div className="home-study-card-top">
                <span className="material-pill">{study.material || 'Custom Setup'}</span>
                <span className="home-study-count mono-num">
                  {study.runs.length} {study.runs.length === 1 ? 'trial' : 'trials'}
                </span>
              </div>

              <h3 className="home-study-title">{study.title}</h3>
              {study.description && (
                <p className="home-study-desc">{study.description}</p>
              )}

              <div className="home-study-footer">
                {best ? (
                  <div className="home-study-leader">
                    <span className="role-badge winner">
                      <TrophyIcon size={11} />
                      <span>
                        {best.overallScore !== null ? `${best.overallScore}/10` : best.outcome}
                      </span>
                    </span>
                    <span className="home-leader-name">{best.title}</span>
                  </div>
                ) : (
                  <span className="muted-copy" style={{ marginTop: 0 }}>
                    No trials logged yet
                  </span>
                )}
                <div className="home-study-open">
                  <span>{successCount > 0 ? `${successCount} passed` : 'Open'}</span>
                  <ArrowRightIcon size={14} />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
