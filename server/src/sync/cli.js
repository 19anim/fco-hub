// npm run sync -- --dry-run [--seasons=live,24]
// Only the dry run exists so far: it reads the source and the database and writes a report file.
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { runDryRun } from './dryRun.js';
import { createSourceClient } from './sourceClient.js';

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

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, seasons: { type: 'string', default: '' } } });
  if (!values['dry-run']) throw new Error('Writing is not implemented yet. Run with --dry-run.');

  const startedAt = new Date();
  const stored = await readStored();
  console.log(`Stored: ${stored.storedSeasons.length} seasons, ${stored.storedCards.length} cards`);

  const report = await runDryRun({
    client: createSourceClient(),
    ...stored,
    onlySeasons: values.seasons.split(',').map((value) => value.trim()).filter(Boolean),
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
