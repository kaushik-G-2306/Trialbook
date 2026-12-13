import { describe, expect, it } from 'vitest';
import type { TestRun } from '../types/experiment';
import {
  compareTestRuns,
  formatDiff,
  normalizeUnit,
  pickBaselineTrial,
  pickBestTrial,
} from './comparison';

function makeRun(overrides: Partial<TestRun> = {}): TestRun {
  return {
    id: 'run-1',
    experimentId: 'study-1',
    title: 'Trial 1',
    parameters: [],
    outcome: 'Partial',
    overallScore: 6,
    notesRaw: '',
    notesStructured: null,
    photoIds: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('comparison engine', () => {
  it('matches parameter names case-insensitively and normalizes unit aliases', () => {
    const runA = makeRun({
      id: 'a',
      parameters: [
        { name: 'Nozzle Temp', value: '235', unit: 'degc' },
        { name: 'Print Speed', value: '60', unit: 'mm / s' },
        { name: 'Layer Height', value: '0.1', unit: 'mm' },
      ],
    });
    const runB = makeRun({
      id: 'b',
      parameters: [
        { name: '  nozzle   temp ', value: '235', unit: '°C' },
        { name: 'print speed', value: '55', unit: 'mm/s' },
        { name: 'layer height', value: '0.3', unit: 'mm' },
      ],
    });

    const res = compareTestRuns(runA, runB);
    const temp = res.parameterDiffs.find((d) => d.name.toLowerCase() === 'nozzle temp');
    const speed = res.parameterDiffs.find((d) => d.name.toLowerCase() === 'print speed');
    const layer = res.parameterDiffs.find((d) => d.name.toLowerCase() === 'layer height');

    expect(temp?.status).toBe('unchanged');
    expect(speed?.status).toBe('changed');
    expect(speed?.numericDifference).toBe(-5);
    expect(layer?.numericDifference).toBe(0.2);
    expect(formatDiff(0.2)).toBe('+0.2');
  });

  it('normalizes common unit aliases', () => {
    expect(normalizeUnit('c')).toBe('°C');
    expect(normalizeUnit('grams')).toBe('g');
    expect(normalizeUnit('mm / s')).toBe('mm/s');
  });

  it('handles categorical transitions and distinguishes unit-mismatch from missing', () => {
    const runA = makeRun({
      id: 'a',
      parameters: [
        { name: 'Nozzle Material', value: 'Brass', unit: '' },
        { name: 'Flow', value: '20', unit: 'mm/s' },
        { name: 'Extra A', value: '1', unit: 'g' },
      ],
    });
    const runB = makeRun({
      id: 'b',
      parameters: [
        { name: 'Nozzle Material', value: 'Hardened Steel', unit: '' },
        { name: 'Flow', value: '12', unit: 'mL/min' },
      ],
    });

    const res = compareTestRuns(runA, runB);
    const mat = res.parameterDiffs.find((d) => d.name === 'Nozzle Material');
    const flow = res.parameterDiffs.find((d) => d.name === 'Flow');
    const extra = res.parameterDiffs.find((d) => d.name === 'Extra A');

    expect(mat?.isCategorical).toBe(true);
    expect(mat?.categoricalTransition).toBe('Brass → Hardened Steel');
    expect(flow?.status).toBe('unit-mismatch');
    expect(extra?.status).toBe('missing');
    expect(res.changedCount).toBe(3);
    expect(res.isLowIsolation).toBe(true);
  });

  it('picks the winning and baseline trials deterministically', () => {
    const r1 = makeRun({ id: 'r1', outcome: 'Partial', overallScore: 8.5, createdAt: 100 });
    const r2 = makeRun({ id: 'r2', outcome: 'Success', overallScore: 8.0, createdAt: 200 });
    const r3 = makeRun({ id: 'r3', outcome: 'Success', overallScore: 9.2, createdAt: 300 });

    expect(pickBestTrial([r1, r2, r3])?.id).toBe('r3');
    expect(pickBestTrial([r1, r2, r3], 'r1')?.id).toBe('r1');
    expect(pickBaselineTrial([r3, r1, r2])?.id).toBe('r1');
    expect(pickBaselineTrial([r3, r1, r2], 'r2')?.id).toBe('r2');
  });
});
