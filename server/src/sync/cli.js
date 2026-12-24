// npm run sync -- --dry-run [--seasons=live,24]   compare all cards with the database, write nothing
// npm run sync -- --stage=seasons --dry-run       show what the season stage would change
// npm run sync -- --stage=seasons                 update seasons, badge sprite and card backgrounds
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { v2 as cloudinary } from 'cloudinary';
import mongoose from 'mongoose';
import { configureCloudinary } from '../config/cloudinary.js';
import Asset from '../models/Asset.js';
import FifaAddictSeason from '../models/FifaAddictSeason.js';
import { runDryRun } from './dryRun.js';
import { createSeasonStore } from './seasonStore.js';
import { createSourceClient } from './sourceClient.js';
import { runSeasonStage } from './stages/seasons.js';

const REPORT_DIR = fileURLToPath(new URL('../../reports/sync/', import.meta.url));

async function readStored() {
  // Raw collections and no automatic index or collection creation: this connection must not change anything.
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    const { db } = mongoose.connection;
    const [storedSeasons, storedCards] = await Promise.all([
      db.collection('fifaaddictseasons').find().toArray(),
      db.collection('playerenrichments').find({ source: 'fifaaddict-vn' }, {
        projection: { _id: 0, sourceUid: 1, seasonCode: 1, displayNameVi: 1, overall: 1, salary: 1, skillMoves: 1, price: 1, club: 1, positions: 1 },
      }).toArray(),
    ]);
    return { storedSeasons, storedCards };
  } finally {
    // Closed before the long scan, which does not need it.
    await mongoose.disconnect();
  }
}

function printSummary({ totals, changedFields, seasons, problems, source }) {
  const names = (items) => items.map((item) => `${item.value} (${item.code})`).join(', ') || 'none';
  console.log('\nTotals');
  console.table(totals);
  console.log('Changed fields:', changedFields);
  console.log(`New seasons: ${names(seasons.added)}`);
  console.log(`Removed seasons: ${names(seasons.removed)}`);
  console.log(`Renamed seasons: ${names(seasons.renamed)}`);
  console.log(`Seasons with a changed sprite: ${seasons.spriteChanged.length}`);
  console.log(`Requests: ${source.requests}, retries: ${source.retries}`);
  console.log(problems.length ? `\nProblems (${problems.length}):\n- ${problems.join('\n- ')}` : '\nNo problems found');
}

async function runSeasons(dryRun) {
  if (!dryRun) configureCloudinary(cloudinary);
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    const store = createSeasonStore({ Season: FifaAddictSeason, Asset, sdk: cloudinary });
    const report = await runSeasonStage({ client: createSourceClient(), store, dryRun });
    console.log(JSON.stringify(report, null, 2));
    console.log(dryRun ? 'Dry run: nothing was written.' : 'Seasons are up to date.');
  } finally {
    await mongoose.disconnect();
  }
}

async function main() {
  const { values } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false }, stage: { type: 'string', default: '' }, seasons: { type: 'string', default: '' } },
  });
  if (values.stage && values.stage !== 'seasons') throw new Error(`Unknown stage: ${values.stage}`);
  if (values.stage) return runSeasons(values['dry-run']);
  if (!values['dry-run']) throw new Error('Writing cards is not implemented yet. Run with --dry-run or --stage=seasons.');
  return compareAllCards(values.seasons);
}

async function compareAllCards(seasonFilter) {
  const startedAt = new Date();
  const stored = await readStored();
  console.log(`Stored: ${stored.storedSeasons.length} seasons, ${stored.storedCards.length} cards`);

  const report = await runDryRun({
    client: createSourceClient(),
    ...stored,
    onlySeasons: seasonFilter.split(',').map((value) => value.trim()).filter(Boolean),
    onSeason: ({ season, cards, stored: before, checked }) => console.log(`${season}: ${cards} cards (stored ${before})${checked ? '' : ' - NOT COMPLETE'}`),
  });
  const seconds = Math.round((Date.now() - startedAt) / 1000);

  await mkdir(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `dry-run-${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify({ startedAt, seconds, ...report }, null, 2));

  printSummary(report);
  console.log(`\nFinished in ${seconds}s. Nothing was written to the database.\nReport: ${file}`);
}

main().catch((error) => {
  console.error(`Sync failed: ${error.message}`);
  process.exitCode = 1;
});
