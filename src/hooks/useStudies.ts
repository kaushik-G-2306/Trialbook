import { useCallback, useEffect, useRef, useState } from 'react';
import type { Experiment, TestRun } from '../types/experiment';
import { createExampleStudy } from '../data/exampleStudy';
import { generateId } from '../services/experiments';
import { importStudyRecord } from '../services/export';
import {
  createStudyRecord,
  deleteMediaByIds,
  listStudies,
  putStudy,
  removeStudy,
} from '../services/storage';

export interface UndoToastState {
  id: string;
  message: string;
  undo: () => void;
}

export interface SimpleToastState {
  message: string;
  type: 'success' | 'error';
}

interface PendingDelete {
  timerId: number;
  commit: () => Promise<void>;
}

export function useStudies() {
  const [studies, setStudies] = useState<Experiment[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<SimpleToastState | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const pendingDeleteRef = useRef<PendingDelete | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    let active = true;
    listStudies()
      .then((data) => {
        if (active) setStudies(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (pendingDeleteRef.current) {
        window.clearTimeout(pendingDeleteRef.current.timerId);
        void pendingDeleteRef.current.commit();
      }
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const flushPendingDelete = useCallback(async () => {
    if (pendingDeleteRef.current) {
      const pending = pendingDeleteRef.current;
      pendingDeleteRef.current = null;
      window.clearTimeout(pending.timerId);
      setUndoToast(null);
      await pending.commit();
    }
  }, []);

  const scheduleUndoableDelete = useCallback(
    async (message: string, rollback: () => void, commit: () => Promise<void>) => {
      await flushPendingDelete();

      const id = generateId('undo');
      const timerId = window.setTimeout(() => {
        if (pendingDeleteRef.current?.timerId === timerId) {
          pendingDeleteRef.current = null;
          setUndoToast(null);
          void commit();
        }
      }, 5000);

      pendingDeleteRef.current = { timerId, commit };
      setUndoToast({
        id,
        message,
        undo: () => {
          if (pendingDeleteRef.current?.timerId === timerId) {
            window.clearTimeout(timerId);
            pendingDeleteRef.current = null;
            setUndoToast(null);
            rollback();
            showToast('Restored', 'success');
          }
        },
      });
    },
    [flushPendingDelete, showToast]
  );

  const createStudy = useCallback(
    async (data: {
      title: string;
      material: string;
      templateId?: Experiment['templateId'];
      subScoreLabels?: string[];
      ingredients?: Experiment['ingredients'];
      description?: string;
    }) => {
      const created = await createStudyRecord(data);
      setStudies((prev) => [created, ...prev]);
      showToast(`Created "${created.title}"`);
      return created;
    },
    [showToast]
  );

  const updateStudy = useCallback(
    async (studyId: string, updates: Partial<Experiment>) => {
      let updatedStudy: Experiment | null = null;
      setStudies((prev) =>
        prev.map((s) => {
          if (s.id !== studyId) return s;
          updatedStudy = { ...s, ...updates, updatedAt: Date.now() };
          return updatedStudy;
        })
      );
      if (updatedStudy) {
        await putStudy(updatedStudy);
      }
    },
    []
  );

  const deleteStudyWithUndo = useCallback(
    async (studyId: string) => {
      const target = studies.find((s) => s.id === studyId);
      if (!target) return;

      const snapshot = [...studies];
      setStudies((prev) => prev.filter((s) => s.id !== studyId));

      await scheduleUndoableDelete(
        `Deleted study "${target.title}"`,
        () => setStudies(snapshot),
        async () => {
          await removeStudy(studyId);
        }
      );
    },
    [studies, scheduleUndoableDelete]
  );

  const addRun = useCallback(
    async (
      studyId: string,
      runData: Omit<TestRun, 'id' | 'experimentId' | 'createdAt' | 'updatedAt'>
    ): Promise<TestRun | null> => {
      const target = studies.find((s) => s.id === studyId);
      if (!target) return null;

      const now = Date.now();
      const newRun: TestRun = {
        ...runData,
        id: generateId('run'),
        experimentId: studyId,
        createdAt: now,
        updatedAt: now,
      };

      const nextStudy: Experiment = {
        ...target,
        baselineRunId: target.baselineRunId || (target.runs.length === 0 ? newRun.id : undefined),
        runs: [newRun, ...target.runs],
        updatedAt: now,
      };

      const saved = await putStudy(nextStudy);
      setStudies((prev) => prev.map((s) => (s.id === studyId ? saved : s)));
      showToast(`Logged "${newRun.title}"`);
      return saved.runs.find((r) => r.id === newRun.id) || newRun;
    },
    [studies, showToast]
  );

  const updateRun = useCallback(
    async (studyId: string, runId: string, updates: Partial<TestRun>) => {
      const target = studies.find((s) => s.id === studyId);
      if (!target) return;

      const now = Date.now();
      const nextRuns = target.runs.map((r) =>
        r.id === runId ? { ...r, ...updates, updatedAt: now } : r
      );
      const nextStudy: Experiment = { ...target, runs: nextRuns, updatedAt: now };

      const saved = await putStudy(nextStudy);
      setStudies((prev) => prev.map((s) => (s.id === studyId ? saved : s)));
      showToast('Updated trial');
    },
    [studies, showToast]
  );

  const deleteRunWithUndo = useCallback(
    async (studyId: string, runId: string) => {
      const targetStudy = studies.find((s) => s.id === studyId);
      const targetRun = targetStudy?.runs.find((r) => r.id === runId);
      if (!targetStudy || !targetRun) return;

      const previousStudy = targetStudy;
      const remainingRuns = targetStudy.runs.filter((r) => r.id !== runId);
      const updatedStudy: Experiment = {
        ...targetStudy,
        baselineRunId:
          targetStudy.baselineRunId === runId ? remainingRuns[remainingRuns.length - 1]?.id : targetStudy.baselineRunId,
        winnerRunId: targetStudy.winnerRunId === runId ? undefined : targetStudy.winnerRunId,
        runs: remainingRuns,
        updatedAt: Date.now(),
      };

      setStudies((prev) => prev.map((s) => (s.id === studyId ? updatedStudy : s)));

      await scheduleUndoableDelete(
        `Deleted trial "${targetRun.title}"`,
        () => {
          setStudies((prev) => prev.map((s) => (s.id === studyId ? previousStudy : s)));
        },
        async () => {
          await putStudy(updatedStudy);
          const removedIds = targetRun.photoIds || [];
          if (removedIds.length > 0) {
            const stillReferenced = new Set(
              updatedStudy.runs.flatMap((r) => r.photoIds || [])
            );
            const orphaned = removedIds.filter((id) => !stillReferenced.has(id));
            await deleteMediaByIds(orphaned);
          }
        }
      );
    },
    [studies, scheduleUndoableDelete]
  );

  const setBaselineRun = useCallback(
    async (studyId: string, runId: string) => {
      await updateStudy(studyId, { baselineRunId: runId });
      showToast('Pinned as Baseline control');
    },
    [updateStudy, showToast]
  );

  const setWinnerRun = useCallback(
    async (studyId: string, runId: string) => {
      await updateStudy(studyId, { winnerRunId: runId });
      showToast('Pinned as Study Winner');
    },
    [updateStudy, showToast]
  );

  const loadExampleStudy = useCallback(async () => {
    const example = createExampleStudy();
    const saved = await putStudy(example);
    setStudies((prev) => [saved, ...prev]);
    showToast('Loaded example study');
    return saved;
  }, [showToast]);

  const importStudy = useCallback(
    async (study: Experiment, mode: 'copy' | 'replace', replaceTargetId?: string) => {
      const existingIds = new Set(studies.map((s) => s.id));
      const saved = await importStudyRecord(study, existingIds, mode, replaceTargetId);
      setStudies((prev) => {
        const filtered = prev.filter((s) => s.id !== saved.id);
        return [saved, ...filtered];
      });
      showToast(`Imported "${saved.title}"`);
      return saved;
    },
    [studies, showToast]
  );

  return {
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
  };
}
