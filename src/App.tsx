import { useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import './styles/global.css';
import type { Experiment } from './types/experiment';
import { useStudies } from './hooks/useStudies';
import { pickBestTrial } from './services/comparison';
import { parseImportedStudiesJson } from './services/export';
import HomePage from './pages/HomePage';
import StudyWorkspacePage from './pages/StudyWorkspacePage';
import CreateStudyModal from './components/CreateStudyModal';
import JsonImportModal from './components/JsonImportModal';
import {
  CloseIcon,
  MenuIcon,
  PlusIcon,
  SearchIcon,
  TrialbookLogo,
  TrophyIcon,
  UploadIcon,
} from './components/Icons';

function AppShell() {
  const {
    studies,
    loading,
    toast,
    undoToast,
    showToast,
    createStudy,
    updateStudy,
    deleteStudyWithUndo,
    addRun,
    updateRun,
    deleteRunWithUndo,
    setBaselineRun,
    setWinnerRun,
    loadExampleStudy,
    importStudy,
  } = useStudies();

  const navigate = useNavigate();
  const { studyId } = useParams<{ studyId: string }>();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    studies: Experiment[];
    collidingIds: Set<string>;
    replaceTargetById: Record<string, string>;
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement>(null);

  const activeStudy = studyId ? studies.find((s) => s.id === studyId) || null : null;

  const visibleStudies = sidebarSearch.trim()
    ? studies.filter(
        (s) =>
          s.title.toLowerCase().includes(sidebarSearch.trim().toLowerCase()) ||
          s.material.toLowerCase().includes(sidebarSearch.trim().toLowerCase())
      )
    : studies;

  async function handleJsonFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseImportedStudiesJson(text);
      const existingIds = new Set(studies.map((s) => s.id));
      const titleToExistingId = new Map(
        studies.map((s) => [s.title.trim().toLowerCase(), s.id])
      );

      const collidingIds = new Set<string>();
      const replaceTargetById: Record<string, string> = {};
      for (const s of parsed) {
        if (existingIds.has(s.id)) {
          collidingIds.add(s.id);
          replaceTargetById[s.id] = s.id;
        } else {
          const matchedId = titleToExistingId.get(s.title.trim().toLowerCase());
          if (matchedId) {
            collidingIds.add(s.id);
            replaceTargetById[s.id] = matchedId;
          }
        }
      }

      if (collidingIds.size > 0) {
        setPendingImport({ studies: parsed, collidingIds, replaceTargetById });
      } else {
        let lastSaved: Experiment | null = null;
        for (const s of parsed) {
          lastSaved = await importStudy(s, 'copy');
        }
        if (lastSaved) navigate(`/study/${lastSaved.id}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import JSON', 'error');
    }
  }

  async function resolvePendingImport(mode: 'copy' | 'replace') {
    if (!pendingImport) return;
    let lastSaved: Experiment | null = null;
    for (const s of pendingImport.studies) {
      const replaceTargetId = pendingImport.replaceTargetById[s.id];
      lastSaved = await importStudy(s, mode, replaceTargetId);
    }
    setPendingImport(null);
    if (lastSaved) navigate(`/study/${lastSaved.id}`);
  }

  return (
    <div className="app-layout">
      {/* Mobile Top Bar */}
      <header className="mobile-topbar">
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open studies navigation"
        >
          <MenuIcon size={20} />
        </button>
        <button
          type="button"
          className="mobile-brand-label"
          onClick={() => {
            navigate('/');
            setSidebarOpen(false);
          }}
        >
          <TrialbookLogo size={18} />
          <span>Trialbook</span>
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setShowCreateModal(true)}
        >
          <PlusIcon size={14} />
          <span>New</span>
        </button>
      </header>

      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Studies sidebar">
        <div className="sidebar-brand-row">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => {
              navigate('/');
              setSidebarOpen(false);
            }}
            title="Go to homepage"
          >
            <div className="sidebar-brand-mark">
              <TrialbookLogo size={18} />
            </div>
            <h1>Trialbook</h1>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon sidebar-mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="sidebar-tagline">Log test runs and compare changes</div>

        <div className="sidebar-action-wrap">
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={() => {
              setShowCreateModal(true);
              setSidebarOpen(false);
            }}
          >
            <PlusIcon size={15} />
            <span>New Study</span>
          </button>
        </div>

        {studies.length >= 4 && (
          <div className="sidebar-search-wrap">
            <SearchIcon size={14} className="sidebar-search-icon" />
            <input
              type="search"
              className="sidebar-search-input"
              aria-label="Filter studies"
              placeholder="Filter studies…"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
            />
          </div>
        )}

        <div className="sidebar-section-label">Studies ({studies.length})</div>

        <nav className="sidebar-nav">
          {visibleStudies.length === 0 ? (
            <div className="sidebar-empty-hint">
              {studies.length === 0 ? 'No studies yet' : 'No matching studies'}
            </div>
          ) : (
            visibleStudies.map((s) => {
              const isActive = activeStudy?.id === s.id;
              const best = pickBestTrial(s.runs, s.winnerRunId);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    navigate(`/study/${s.id}`);
                    setSidebarOpen(false);
                  }}
                >
                  <div className="sidebar-study-title">{s.title}</div>
                  <div className="sidebar-study-meta">
                    <span>
                      {s.runs.length} {s.runs.length === 1 ? 'trial' : 'trials'}
                    </span>
                    {best?.overallScore !== null && best?.overallScore !== undefined && (
                      <span className="sidebar-score-pill">
                        <TrophyIcon size={12} />
                        <span>{best.overallScore}</span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </nav>

        <div className="sidebar-divider" />

        <div className="sidebar-footer">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleJsonFileChange(e)}
          />
          <button
            type="button"
            className="sidebar-utility-btn"
            onClick={() => importInputRef.current?.click()}
          >
            <span className="sidebar-utility-left">
              <UploadIcon size={14} />
              <span>Import Study (.json)</span>
            </span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        {loading ? (
          <div className="loading-overlay" role="status" aria-busy="true">
            <div className="spinner spinner-lg" />
            <p>Loading local studies…</p>
          </div>
        ) : !studyId ? (
          <HomePage
            studies={studies}
            onOpenCreateStudy={() => setShowCreateModal(true)}
            onLoadExampleStudy={async () => {
              const ex = await loadExampleStudy();
              navigate(`/study/${ex.id}`);
            }}
            onTriggerImport={() => importInputRef.current?.click()}
            onSelectStudy={(id) => navigate(`/study/${id}`)}
          />
        ) : (
          <StudyWorkspacePage
            key={activeStudy?.id || 'missing'}
            study={activeStudy}
            onGoHome={() => navigate('/')}
            onUpdateStudy={updateStudy}
            onDeleteStudy={async (id) => {
              await deleteStudyWithUndo(id);
              const next = studies.find((s) => s.id !== id);
              navigate(next ? `/study/${next.id}` : '/');
            }}
            onAddRun={addRun}
            onUpdateRun={updateRun}
            onDeleteRun={deleteRunWithUndo}
            onSetBaseline={setBaselineRun}
            onSetWinner={setWinnerRun}
          />
        )}
      </main>

      {showCreateModal && (
        <CreateStudyModal
          onClose={() => setShowCreateModal(false)}
          onCreate={async (data) => {
            const created = await createStudy(data);
            navigate(`/study/${created.id}`);
          }}
        />
      )}

      {pendingImport && (
        <JsonImportModal
          pendingStudies={pendingImport.studies}
          collidingIds={pendingImport.collidingIds}
          onResolve={(mode) => void resolvePendingImport(mode)}
          onCancel={() => setPendingImport(null)}
        />
      )}

      {undoToast ? (
        <div className="toast toast-undo" role="status" aria-live="polite">
          <span>{undoToast.message}</span>
          <button type="button" className="undo-btn" onClick={undoToast.undo}>
            Undo
          </button>
        </div>
      ) : (
        toast && (
          <div className={`toast toast-${toast.type}`} role="status" aria-live="polite">
            {toast.message}
          </div>
        )
      )}
    </div>
  );
}

function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<AppShell />} />
        <Route path="/study/:studyId" element={<AppShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

export default App;
