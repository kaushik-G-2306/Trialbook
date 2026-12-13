import type { Experiment, TestRun } from '../types/experiment';
import { generateId, normalizeExperiment } from './experiments';

export const IDB_NAME = 'trialbook_local_db';
export const IDB_VERSION = 1;
export const STUDIES_STORE = 'studies';
export const MEDIA_STORE = 'media';

export const LEGACY_CACHE_KEY = 'trialbook_legacy_v1';
export const MIGRATION_FLAG_KEY = 'trialbook_idb_migrated_v1';
const FALLBACK_STUDIES_KEY = 'trialbook_studies_fallback_v1';
const FALLBACK_MEDIA_KEY = 'trialbook_media_fallback_v1';

export interface MediaRecord {
  id: string;
  dataUrl: string;
  createdAt: number;
}

// In-memory safety mirror for restricted environments where neither IDB nor localStorage works
const memoryStudies = new Map<string, Experiment>();
const memoryMedia = new Map<string, MediaRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasStorage(kind: 'localStorage'): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window[kind]);
  } catch {
    return false;
  }
}

function getFallbackStudies(): Experiment[] {
  if (hasStorage('localStorage')) {
    try {
      const raw = localStorage.getItem(FALLBACK_STUDIES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((item, idx) => normalizeExperiment(item, idx));
        }
      }
    } catch {
      // fall through to memory
    }
  }
  return Array.from(memoryStudies.values());
}

function saveFallbackStudies(studies: Experiment[]): void {
  memoryStudies.clear();
  studies.forEach((s) => memoryStudies.set(s.id, s));
  if (hasStorage('localStorage')) {
    try {
      localStorage.setItem(FALLBACK_STUDIES_KEY, JSON.stringify(studies));
    } catch {
      // ignore quota error
    }
  }
}

function getFallbackMediaMap(): Record<string, MediaRecord> {
  if (hasStorage('localStorage')) {
    try {
      const raw = localStorage.getItem(FALLBACK_MEDIA_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed as Record<string, MediaRecord>;
        }
      }
    } catch {
      // fall through
    }
  }
  const obj: Record<string, MediaRecord> = {};
  memoryMedia.forEach((v, k) => {
    obj[k] = v;
  });
  return obj;
}

function saveFallbackMediaMap(map: Record<string, MediaRecord>): void {
  memoryMedia.clear();
  for (const [k, v] of Object.entries(map)) {
    memoryMedia.set(k, v);
  }
  if (hasStorage('localStorage')) {
    try {
      localStorage.setItem(FALLBACK_MEDIA_KEY, JSON.stringify(map));
    } catch {
      // ignore quota error
    }
  }
}

export function resetDbCacheForTesting(): void {
  dbPromise = null;
  memoryStudies.clear();
  memoryMedia.clear();
}

async function openDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }

    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STUDIES_STORE)) {
          db.createObjectStore(STUDIES_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(MEDIA_STORE)) {
          db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        resolve(null);
      };

      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

/**
 * Separates embedded `imageUrls` out of runs into `media` records and replaces them with `photoIds`.
 */
export function extractEmbeddedMediaFromStudy(study: Experiment): {
  cleanStudy: Experiment;
  mediaRecords: MediaRecord[];
} {
  const mediaRecords: MediaRecord[] = [];
  const cleanRuns: TestRun[] = study.runs.map((run) => {
    const existingIds = [...(run.photoIds || [])];
    const embeddedUrls = run.imageUrls || [];

    if (embeddedUrls.length > 0) {
      for (const dataUrl of embeddedUrls) {
        const photoId = generateId('photo');
        existingIds.push(photoId);
        mediaRecords.push({
          id: photoId,
          dataUrl,
          createdAt: run.createdAt || Date.now(),
        });
      }
    }

    const { imageUrls: _omit, ...rest } = run;
    return {
      ...rest,
      photoIds: existingIds,
    };
  });

  return {
    cleanStudy: { ...study, runs: cleanRuns },
    mediaRecords,
  };
}

let migrationPromise: Promise<void> | null = null;

/**
 * Idempotently migrates legacy localStorage data into IndexedDB.
 * Keeps legacy localStorage intact as a read-only backup and sets MIGRATION_FLAG_KEY only
 * after the IndexedDB transaction commits.
 */
export async function ensureMigrated(): Promise<void> {
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    if (!hasStorage('localStorage')) return;
    if (localStorage.getItem(MIGRATION_FLAG_KEY) === 'true') return;

    const legacyRaw = localStorage.getItem(LEGACY_CACHE_KEY);
    if (!legacyRaw) {
      localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(legacyRaw);
    } catch {
      return;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
      return;
    }

    const normalized = parsed.map((item, idx) => normalizeExperiment(item, idx));
    const studiesToSave: Experiment[] = [];
    const mediaToSave: MediaRecord[] = [];

    for (const study of normalized) {
      const { cleanStudy, mediaRecords } = extractEmbeddedMediaFromStudy(study);
      studiesToSave.push(cleanStudy);
      mediaToSave.push(...mediaRecords);
    }

    const db = await openDatabase();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STUDIES_STORE, MEDIA_STORE], 'readwrite');
        const studiesStore = tx.objectStore(STUDIES_STORE);
        const mediaStore = tx.objectStore(MEDIA_STORE);

        for (const s of studiesToSave) {
          studiesStore.put(s);
        }
        for (const m of mediaToSave) {
          mediaStore.put(m);
        }

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } else {
      const existing = getFallbackStudies();
      const existingIds = new Set(existing.map((s) => s.id));
      const merged = [...studiesToSave.filter((s) => !existingIds.has(s.id)), ...existing];
      saveFallbackStudies(merged);

      const mediaMap = getFallbackMediaMap();
      for (const m of mediaToSave) {
        mediaMap[m.id] = m;
      }
      saveFallbackMediaMap(mediaMap);
    }

    localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
  })();

  try {
    await migrationPromise;
  } finally {
    migrationPromise = null;
  }
}

// ── Media Store Operations ──

export async function saveMediaDataUrl(dataUrl: string): Promise<string> {
  const id = generateId('photo');
  const record: MediaRecord = { id, dataUrl, createdAt: Date.now() };
  const db = await openDatabase();

  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    const map = getFallbackMediaMap();
    map[id] = record;
    saveFallbackMediaMap(map);
  }
  return id;
}

export async function saveMediaBatch(records: MediaRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE);
      for (const r of records) {
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    const map = getFallbackMediaMap();
    for (const r of records) map[r.id] = r;
    saveFallbackMediaMap(map);
  }
}

export async function getMediaByIds(ids: string[]): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const db = await openDatabase();
  const result: Record<string, string> = {};

  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const store = tx.objectStore(MEDIA_STORE);
      let remaining = uniqueIds.length;
      for (const id of uniqueIds) {
        const req = store.get(id);
        req.onsuccess = () => {
          const rec = req.result as MediaRecord | undefined;
          if (rec?.dataUrl) result[id] = rec.dataUrl;
          remaining -= 1;
          if (remaining === 0) resolve();
        };
        req.onerror = () => {
          remaining -= 1;
          if (remaining === 0) resolve();
        };
      }
    });
  } else {
    const map = getFallbackMediaMap();
    for (const id of uniqueIds) {
      if (map[id]?.dataUrl) result[id] = map[id].dataUrl;
    }
  }

  return result;
}

export async function deleteMediaByIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE);
      for (const id of uniqueIds) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } else {
    const map = getFallbackMediaMap();
    for (const id of uniqueIds) {
      delete map[id];
    }
    saveFallbackMediaMap(map);
  }
}

// ── Studies Store Operations ──

export async function listStudies(): Promise<Experiment[]> {
  await ensureMigrated();
  const db = await openDatabase();

  let rawList: Experiment[] = [];
  if (db) {
    rawList = await new Promise<Experiment[]>((resolve) => {
      const tx = db.transaction(STUDIES_STORE, 'readonly');
      const req = tx.objectStore(STUDIES_STORE).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        resolve(rows.map((item, idx) => normalizeExperiment(item, idx)));
      };
      req.onerror = () => resolve([]);
    });
  } else {
    rawList = getFallbackStudies();
  }

  return rawList.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putStudy(study: Experiment): Promise<Experiment> {
  await ensureMigrated();
  const { cleanStudy, mediaRecords } = extractEmbeddedMediaFromStudy(study);
  if (mediaRecords.length > 0) {
    await saveMediaBatch(mediaRecords);
  }

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STUDIES_STORE, 'readwrite');
      tx.objectStore(STUDIES_STORE).put(cleanStudy);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    const existing = getFallbackStudies();
    const updated = [cleanStudy, ...existing.filter((s) => s.id !== cleanStudy.id)];
    saveFallbackStudies(updated);
  }

  return cleanStudy;
}

export async function removeStudy(studyId: string): Promise<void> {
  await ensureMigrated();
  const all = await listStudies();
  const target = all.find((s) => s.id === studyId);
  const targetPhotoIds = target ? target.runs.flatMap((r) => r.photoIds || []) : [];

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STUDIES_STORE, 'readwrite');
      tx.objectStore(STUDIES_STORE).delete(studyId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    const existing = getFallbackStudies();
    saveFallbackStudies(existing.filter((s) => s.id !== studyId));
  }

  if (targetPhotoIds.length > 0) {
    const remainingIds = new Set(
      all
        .filter((s) => s.id !== studyId)
        .flatMap((s) => s.runs.flatMap((r) => r.photoIds || []))
    );
    const orphaned = targetPhotoIds.filter((id) => !remainingIds.has(id));
    await deleteMediaByIds(orphaned);
  }
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STUDIES_STORE, MEDIA_STORE], 'readwrite');
      tx.objectStore(STUDIES_STORE).clear();
      tx.objectStore(MEDIA_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  saveFallbackStudies([]);
  saveFallbackMediaMap({});
}

export async function createStudyRecord(data: {
  title: string;
  material: string;
  templateId?: Experiment['templateId'];
  subScoreLabels?: string[];
  ingredients?: Experiment['ingredients'];
  description?: string;
}): Promise<Experiment> {
  const now = Date.now();
  const study: Experiment = {
    id: generateId('study'),
    title: data.title.trim(),
    material: data.material.trim(),
    ...(data.templateId ? { templateId: data.templateId } : {}),
    ...(data.subScoreLabels && data.subScoreLabels.length > 0
      ? { subScoreLabels: data.subScoreLabels.slice(0, 3) }
      : {}),
    ingredients: (data.ingredients || []).filter(
      (ing) => ing.name.trim() || ing.quantity.trim() || ing.notes.trim()
    ),
    description: data.description?.trim() || '',
    runs: [],
    createdAt: now,
    updatedAt: now,
  };
  return putStudy(study);
}
