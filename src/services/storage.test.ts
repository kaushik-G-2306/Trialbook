import { beforeEach, describe, expect, it } from 'vitest';
import { computeResizedDimensions } from './image';
import {
  LEGACY_CACHE_KEY,
  MIGRATION_FLAG_KEY,
  getMediaByIds,
  listStudies,
  putStudy,
  resetDbCacheForTesting,
} from './storage';
import type { Experiment } from '../types/experiment';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: mockStorage },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
  });
  return store;
}

describe('local-first storage & migration', () => {
  beforeEach(() => {
    resetDbCacheForTesting();
  });

  it('caps image dimensions at 1200px longest edge', () => {
    expect(computeResizedDimensions(2400, 1200, 1200)).toEqual({ width: 1200, height: 600 });
    expect(computeResizedDimensions(800, 1600, 1200)).toEqual({ width: 600, height: 1200 });
    expect(computeResizedDimensions(800, 600, 1200)).toEqual({ width: 800, height: 600 });
  });

  it('idempotently migrates legacy localStorage data and separates media payloads', async () => {
    const store = installMemoryLocalStorage();
    const legacy = [
      {
        id: 'exp-legacy',
        title: 'Carrot Paste',
        material: 'Carrot Puree',
        description: 'Legacy test',
        runs: [
          {
            id: 'run-legacy-1',
            experimentId: 'exp-legacy',
            title: 'Run 1',
            parameters: [{ name: 'Flow', value: '25', unit: 'mm/s' }],
            outcome: 'Success',
            qualityScore: 8.5,
            notesRaw: 'Smooth extrusion',
            imageUrls: ['data:image/png;base64,AAAA'],
            createdAt: 1000,
            updatedAt: 1000,
          },
        ],
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];
    store.set(LEGACY_CACHE_KEY, JSON.stringify(legacy));

    const studies = await listStudies();
    expect(studies).toHaveLength(1);
    expect(studies[0].runs[0].overallScore).toBe(8.5);
    expect(studies[0].runs[0].imageUrls).toBeUndefined();
    expect(studies[0].runs[0].photoIds).toHaveLength(1);

    const media = await getMediaByIds(studies[0].runs[0].photoIds);
    expect(media[studies[0].runs[0].photoIds[0]]).toBe('data:image/png;base64,AAAA');
    expect(store.get(MIGRATION_FLAG_KEY)).toBe('true');
    // Legacy backup preserved read-only
    expect(store.get(LEGACY_CACHE_KEY)).toBeTruthy();

    // Calling listStudies again does not duplicate migration
    const studiesAgain = await listStudies();
    expect(studiesAgain).toHaveLength(1);
  });

  it('extracts embedded images when saving a study directly', async () => {
    installMemoryLocalStorage();
    const study: Experiment = {
      id: 'study-x',
      title: 'Espresso Dial-In',
      material: 'Washed Ethiopia',
      description: '',
      createdAt: 100,
      updatedAt: 100,
      runs: [
        {
          id: 'r-1',
          experimentId: 'study-x',
          title: 'Shot 1',
          parameters: [{ name: 'Dose', value: '18', unit: 'g' }],
          outcome: 'Success',
          overallScore: 9,
          notesRaw: '',
          notesStructured: null,
          photoIds: [],
          imageUrls: ['data:image/jpeg;base64,BBBB'],
          createdAt: 100,
          updatedAt: 100,
        },
      ],
    };

    const saved = await putStudy(study);
    expect(saved.runs[0].imageUrls).toBeUndefined();
    expect(saved.runs[0].photoIds).toHaveLength(1);
    const media = await getMediaByIds(saved.runs[0].photoIds);
    expect(media[saved.runs[0].photoIds[0]]).toBe('data:image/jpeg;base64,BBBB');
  });
});
