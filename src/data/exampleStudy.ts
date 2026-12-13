import type { Experiment, Parameter, StudyTemplateId } from '../types/experiment';
import { generateId } from '../services/experiments';

export interface StudyTemplate {
  id: StudyTemplateId;
  label: string;
  description: string;
  defaultSubScores: string[];
  starterParameters: Parameter[];
}

export const STUDY_TEMPLATES: StudyTemplate[] = [
  {
    id: 'blank',
    label: 'Blank Custom',
    description: 'Start clean with your own parameters and metrics.',
    defaultSubScores: [],
    starterParameters: [{ name: '', value: '', unit: '', group: 'process' }],
  },
  {
    id: '3d-printing',
    label: '3D Printing / Hardware',
    description: 'Track nozzle, temperature, speed, retraction, and material swaps.',
    defaultSubScores: ['Surface Finish', 'Strength', 'Reliability'],
    starterParameters: [
      { name: 'Nozzle Temp', value: '', unit: '°C', group: 'process' },
      { name: 'Print Speed', value: '', unit: 'mm/s', group: 'process' },
      { name: 'Retraction', value: '', unit: 'mm', group: 'process' },
      { name: 'Nozzle Type', value: '', unit: '', group: 'input' },
    ],
  },
  {
    id: 'food-formulation',
    label: 'Food & Beverage R&D',
    description: 'Separate base ingredients from bake/brew/extrusion process settings.',
    defaultSubScores: ['Texture', 'Flavor', 'Structure'],
    starterParameters: [
      { name: 'Hydration', value: '', unit: '%', group: 'input' },
      { name: 'Stabilizer', value: '', unit: '% w/w', group: 'input' },
      { name: 'Temperature', value: '', unit: '°C', group: 'process' },
      { name: 'Time', value: '', unit: 'min', group: 'process' },
    ],
  },
  {
    id: 'skincare',
    label: 'Cosmetic / Material Lab',
    description: 'Balance active ratios, emulsifier %, shear speed, and stability.',
    defaultSubScores: ['Viscosity', 'Absorption', 'Stability'],
    starterParameters: [
      { name: 'Emulsifier', value: '', unit: '% w/w', group: 'input' },
      { name: 'Shear Speed', value: '', unit: 'rpm', group: 'process' },
      { name: 'Batch Temp', value: '', unit: '°C', group: 'process' },
      { name: 'pH Target', value: '', unit: 'pH', group: 'process' },
    ],
  },
];

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeSvgCard(title: string, subtitle: string, accent: string, detailLines: string[]): string {
  const lines = detailLines
    .map(
      (line, idx) =>
        `<text x="24" y="${126 + idx * 24}" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="14">${escapeXml(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="280" viewBox="0 0 480 280">
    <rect width="480" height="280" fill="#0f172a" rx="12"/>
    <rect x="16" y="16" width="448" height="248" fill="#1e293b" stroke="${accent}" stroke-width="2" rx="10"/>
    <circle cx="44" cy="48" r="10" fill="${accent}"/>
    <text x="64" y="54" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="18" font-weight="700">${escapeXml(title)}</text>
    <text x="24" y="88" fill="${accent}" font-family="system-ui, sans-serif" font-size="13" font-weight="600">${escapeXml(subtitle)}</text>
    ${lines}
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Generates 1 realistic example study showing Baseline -> Failed multi-var -> Partial -> Isolated Winner.
 * Only loaded when the user explicitly clicks "Load Example Study".
 */
export function createExampleStudy(): Experiment {
  const now = Date.now();
  const studyId = generateId('study');
  const run1Id = generateId('run');
  const run2Id = generateId('run');
  const run3Id = generateId('run');
  const run4Id = generateId('run');

  const baselineImg = makeSvgCard(
    'Trial #1 — Baseline Control',
    'Moderate stringing across 20mm gap',
    '#f59e0b',
    [
      '• Visible wisps between test towers',
      '• Clean layer bonding, slight corner rounding',
      '• Overall Score: 6.0 / 10',
    ]
  );

  const winnerImg = makeSvgCard(
    'Trial #4 — Isolated Winner',
    'Crisp bridges & zero stringing',
    '#10b981',
    [
      '• Zero wisps on travel moves',
      '• Sharp corners and strong Z-layer adhesion',
      '• Overall Score: 9.2 / 10',
    ]
  );

  return {
    id: studyId,
    title: 'PETG Retraction & Stringing Calibration',
    material: 'Prusament PETG Jet Black (0.4 mm)',
    templateId: '3d-printing',
    subScoreLabels: ['Surface Finish', 'Strength', 'Reliability'],
    ingredients: [
      { name: 'Filament', quantity: '1.75 mm', notes: 'Dried 4h at 65°C before testing' },
      { name: 'Build Plate', quantity: 'Textured PEI', notes: 'Cleaned with 99% IPA' },
    ],
    description:
      'Eliminate stringing on travel moves while keeping inter-layer tensile strength high.',
    baselineRunId: run1Id,
    winnerRunId: run4Id,
    createdAt: now - 3600_000 * 4,
    updatedAt: now,
    isSampleData: true,
    runs: [
      {
        id: run4Id,
        experimentId: studyId,
        title: 'Run #4 — Drop Nozzle Temp to 228°C',
        parentRunId: run3Id,
        parameters: [
          { name: 'Nozzle Material', value: 'Brass', unit: '', group: 'input' },
          { name: 'Nozzle Temp', value: '228', unit: '°C', group: 'process' },
          { name: 'Print Speed', value: '55', unit: 'mm/s', group: 'process' },
          { name: 'Retraction', value: '5.5', unit: 'mm', group: 'process' },
          { name: 'Cooling Fan', value: '50', unit: '%', group: 'process' },
        ],
        outcome: 'Success',
        overallScore: 9.2,
        subScores: { 'Surface Finish': 9.5, Strength: 9.0, Reliability: 9.0 },
        notesRaw:
          'Single-variable change from Run #3: lowered nozzle temp from 235°C to 228°C. Stringing disappeared completely without any under-extrusion.',
        notesStructured: null,
        photoIds: [],
        imageUrls: [winnerImg],
        createdAt: now - 300_000,
        updatedAt: now - 300_000,
      },
      {
        id: run3Id,
        experimentId: studyId,
        title: 'Run #3 — Increase Retraction to 5.5 mm',
        parentRunId: run1Id,
        parameters: [
          { name: 'Nozzle Material', value: 'Brass', unit: '', group: 'input' },
          { name: 'Nozzle Temp', value: '235', unit: '°C', group: 'process' },
          { name: 'Print Speed', value: '55', unit: 'mm/s', group: 'process' },
          { name: 'Retraction', value: '5.5', unit: 'mm', group: 'process' },
          { name: 'Cooling Fan', value: '50', unit: '%', group: 'process' },
        ],
        outcome: 'Partial',
        overallScore: 7.6,
        subScores: { 'Surface Finish': 7.5, Strength: 8.5, Reliability: 7.5 },
        notesRaw:
          'Cloned baseline and bumped retraction +1.0 mm with slight speed drop to 55 mm/s. Stringing reduced by ~60%, minor blobs remain.',
        notesStructured: null,
        photoIds: [],
        createdAt: now - 1800_000,
        updatedAt: now - 1800_000,
      },
      {
        id: run2Id,
        experimentId: studyId,
        title: 'Run #2 — Aggressive Multi-Param Overhaul',
        parentRunId: run1Id,
        parameters: [
          { name: 'Nozzle Material', value: 'Hardened Steel', unit: '', group: 'input' },
          { name: 'Nozzle Temp', value: '250', unit: '°C', group: 'process' },
          { name: 'Print Speed', value: '85', unit: 'mm/s', group: 'process' },
          { name: 'Retraction', value: '7.0', unit: 'mm', group: 'process' },
          { name: 'Cooling Fan', value: '80', unit: '%', group: 'process' },
        ],
        outcome: 'Failed',
        overallScore: 3.4,
        subScores: { 'Surface Finish': 3.0, Strength: 4.0, Reliability: 3.0 },
        notesRaw:
          'Changed 5 settings at once. Severe oozing at 250°C and poor layer adhesion from high fan + speed. Hard to isolate root cause.',
        notesStructured: null,
        photoIds: [],
        createdAt: now - 5400_000,
        updatedAt: now - 5400_000,
      },
      {
        id: run1Id,
        experimentId: studyId,
        title: 'Run #1 — Stock PETG Baseline',
        parameters: [
          { name: 'Nozzle Material', value: 'Brass', unit: '', group: 'input' },
          { name: 'Nozzle Temp', value: '235', unit: '°C', group: 'process' },
          { name: 'Print Speed', value: '60', unit: 'mm/s', group: 'process' },
          { name: 'Retraction', value: '4.5', unit: 'mm', group: 'process' },
          { name: 'Cooling Fan', value: '50', unit: '%', group: 'process' },
        ],
        outcome: 'Partial',
        overallScore: 6.0,
        subScores: { 'Surface Finish': 5.0, Strength: 7.5, Reliability: 6.0 },
        notesRaw:
          'Initial manufacturer profile baseline. Strong parts but visible fine stringing on travel gaps.',
        notesStructured: null,
        photoIds: [],
        imageUrls: [baselineImg],
        createdAt: now - 10800_000,
        updatedAt: now - 10800_000,
      },
    ],
  };
}
