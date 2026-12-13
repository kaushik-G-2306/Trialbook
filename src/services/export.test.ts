import { describe, expect, it } from 'vitest';
import { normalizeExperiment } from './experiments';
import {
  buildExperimentCsv,
  buildPortableStudyPayload,
  parseImportedStudiesJson,
  prepareStudyForImport,
} from './export';
import type { Experiment } from '../types/experiment';

describe('export, import & normalization', () => {
  it('normalizes legacy qualityScore into overallScore', () => {
    const normalized = normalizeExperiment({
      id: 'legacy-1',
      title: 'Legacy Study',
      material: 'Dough',
      runs: [
        {
          id: 'r1',
          title: 'Initial',
          parameters: [{ name: 'Temp', value: 180, unit: 'C' }],
          outcome: 'Success',
          qualityScore: 7.5,
        },
      ],
    });

    expect(normalized.runs[0].overallScore).toBe(7.5);
    expect(normalized.runs[0].parameters[0].value).toBe('180');
  });

  it('produces polished CSV without Study/Trial IDs and with split parameter columns', () => {
    const study: Experiment = {
      id: 'study-uuid-secret',
      title: 'PETG Calibration',
      material: 'Prusament PETG',
      description: 'Reduce stringing',
      subScoreLabels: ['Surface Finish', 'Strength'],
      baselineRunId: 'run-a',
      winnerRunId: 'run-b',
      createdAt: 1700000000000,
      updatedAt: 1700000001000,
      runs: [
        {
          id: 'run-b',
          experimentId: 'study-uuid-secret',
          title: 'Run #2 — Winner',
          parentRunId: 'run-a',
          parameters: [
            { name: 'Nozzle Temp', value: '228', unit: 'degc', group: 'process' },
            { name: 'Nozzle Material', value: 'Brass', unit: '', group: 'input' },
          ],
          outcome: 'Success',
          overallScore: 9.2,
          subScores: { 'Surface Finish': 9.5, Strength: 9 },
          notesRaw: 'Zero stringing',
          notesStructured: null,
          photoIds: ['p-1'],
          createdAt: 1700000001000,
          updatedAt: 1700000001000,
        },
        {
          id: 'run-a',
          experimentId: 'study-uuid-secret',
          title: 'Run #1 — Baseline',
          parameters: [
            { name: 'Nozzle Temp', value: '235', unit: '°C', group: 'process' },
            { name: 'Nozzle Material', value: 'Brass', unit: '', group: 'input' },
          ],
          outcome: 'Partial',
          overallScore: 6.0,
          subScores: { 'Surface Finish': 5, Strength: 7.5 },
          notesRaw: 'Baseline print',
          notesStructured: null,
          photoIds: [],
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      ],
    };

    const csv = buildExperimentCsv(study);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).not.toContain('Study ID');
    expect(csv).not.toContain('Trial ID');
    expect(csv).not.toContain('study-uuid-secret');
    expect(csv).toContain('"Nozzle Temp (°C)"');
    expect(csv).toContain('"Changes vs. Baseline"');
    expect(csv).toContain('"Nozzle Temp -7 °C"');
  });

  it('produces clean schemaVersion 2 JSON without UUIDs and round-trips cleanly on import', () => {
    const study: Experiment = {
      id: 'study-1',
      title: 'PETG Test',
      material: 'PETG',
      description: 'Eliminate stringing',
      baselineRunId: 'run-a',
      winnerRunId: 'run-b',
      createdAt: 1700000000000,
      updatedAt: 1700000005000,
      runs: [
        {
          id: 'run-b',
          experimentId: 'study-1',
          title: 'Winner',
          parentRunId: 'run-a',
          parameters: [{ name: 'Temp', value: '228', unit: '°C', group: 'process' }],
          outcome: 'Success',
          overallScore: 9,
          notesRaw: 'Clean print',
          notesStructured: null,
          photoIds: [],
          createdAt: 1700000005000,
          updatedAt: 1700000005000,
        },
        {
          id: 'run-a',
          experimentId: 'study-1',
          title: 'Baseline',
          parameters: [{ name: 'Temp', value: '235', unit: '°C', group: 'process' }],
          outcome: 'Partial',
          overallScore: 6,
          notesRaw: '',
          notesStructured: null,
          photoIds: ['photo-1'],
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      ],
    };

    const rawJson = JSON.stringify(
      buildPortableStudyPayload(study, {
        'photo-1': 'data:image/webp;base64,XYZ',
      })
    );

    expect(rawJson).not.toContain('study-1');
    expect(rawJson).not.toContain('run-a');
    expect(rawJson).not.toContain('photo-1');
    expect(rawJson).toContain('"schemaVersion":2');

    const parsed = parseImportedStudiesJson(rawJson);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('PETG Test');
    expect(parsed[0].description).toBe('Eliminate stringing');
    expect(parsed[0].runs).toHaveLength(2);
    expect(parsed[0].runs.find((r) => r.id === parsed[0].baselineRunId)?.imageUrls).toEqual([
      'data:image/webp;base64,XYZ',
    ]);
    expect(parsed[0].runs.find((r) => r.id === parsed[0].winnerRunId)?.parentRunId).toBe(
      parsed[0].baselineRunId
    );

    const copied = prepareStudyForImport(parsed[0], new Set(['study-1']), 'copy', 'study-1');
    expect(copied.title).toBe('PETG Test (Imported)');

    const replaced = prepareStudyForImport(parsed[0], new Set(['study-1']), 'replace', 'study-1');
    expect(replaced.id).toBe('study-1');
  });
});
