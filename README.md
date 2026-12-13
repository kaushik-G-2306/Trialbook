# Trialbook

A local-first notebook for logging test runs, comparing parameter changes, and picking the version that worked best.

## What it does

When you test recipes, material formulations, or machine settings (such as 3D printing profiles, coffee dialing, or baking batches), tracking changes in a spreadsheet gets messy fast. Trialbook keeps each study in its own workspace:

- **Record a baseline and follow-up runs:** Save parameters (grouped into inputs and process settings), outcomes, scores (overall plus up to 3 custom trade-off scores), notes, and compressed photos.
- **Clone and adjust:** Duplicate any run to test a small change. Trialbook flags runs where 3 or more parameters changed at once so multi-variable tests stand out.
- **See inline deltas:** Every row shows what changed relative to your pinned Baseline or current Winner, with normalized units (such as `C` and `°C`) and categorical transitions (`Brass -> Hardened Steel`).
- **Compare side by side:** Select any two runs to compare photos, parameters, and scores in one view.
- **Local storage and portable files:** Studies and compressed photos are stored locally in your browser's IndexedDB (`trialbook_local_db`). Export any study to CSV or JSON, and re-import `.json` study files anytime.

## Running locally

### Prerequisites
- Node.js (v18 or higher)
- npm

### Setup
```bash
npm install
npm run dev
```

Open http://localhost:5173/ in your browser.

### Scripts
- `npm run dev` — Start the Vite development server
- `npm run test` — Run unit tests with Vitest
- `npm run lint` — Check code with oxlint
- `npm run build` — Typecheck and build the production bundle in `dist/`

## Tech stack

- React 19, TypeScript, React Router (`HashRouter`), Vite
- IndexedDB (`studies` and `media` object stores) with `localStorage` fallback
- Vitest and oxlint

## License

This project is licensed under the [MIT License](LICENSE).
