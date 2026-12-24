// npm run sync                                  update seasons, the card list of every season, then card details
// npm run sync -- --dry-run                     show what that would change, write nothing
//   --stage=seasons|players|details             only one of the three
//   --seasons=live,24                           only these seasons (players stage)
//   --force                                     also seasons that were scanned in the last 12 hours
//   --refresh=3000                              how many details older than 30 days to read again
//   --max-minutes=100                           start nothing new after this time; the next run continues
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
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import SyncLock from '../models/SyncLock.js';
import SyncRun from '../models/SyncRun.js';
import { saveCards } from '../services/cardStore.js';
import { createDetailStore } from './detailStore.js';
import { createPlayerStore } from './playerStore.js';
import { createSeasonStore } from './seasonStore.js';
import { createSourceClient } from './sourceClient.js';
import { runDetailStage } from './stages/details.js';
import { runPlayerStage } from './stages/players.js';
import { runSeasonStage } from './stages/seasons.js';
import { runSession } from './syncSession.js';

const REPORT_DIR = fileURLToPath(new URL('../../reports/sync/', import.meta.url));
const STAGES = ['seasons', 'players', 'details'];
const DETAILS_PER_LINE = 500;

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    stage: { type: 'string', default: '' },
    seasons: { type: 'string', default: '' },
    force: { type: 'boolean', default: false },
    'max-minutes': { type: 'string', default: '100' },
    refresh: { type: 'string', default: '3000' },
  },
});

const dryRun = values['dry-run'];
const startedAt = Date.now();
let interrupted = false;
const wants = (stage) => !values.stage || values.stage === stage;
const shouldStop = () => interrupted || Date.now() - startedAt > Number(values['max-minutes']) * 60_000;

function printSeason({ season, problems, result }) {
  const changes = result && [
    [result.inserts.length, 'new'], [result.updates.length, 'changed'], [result.missing.length, 'missing'],
  ].filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(', ');
  console.log(result ? `${season}: ${result.cards} cards${changes ? ` (${changes})` : ''}` : `${season}: NOT WRITTEN`);
  problems.forEach((problem) => console.log(`  ! ${problem}`));
}

function printDetails({ queued, left, failed }) {
  const done = queued - left;
  if (done % DETAILS_PER_LINE && left) return;
  const minutes = Math.round((Date.now() - startedAt) / 60_000);
  console.log(`${minutes} min: ${done} of ${queued} details${failed ? ` (${failed} failed)` : ''}`);
}

async function runStages(assertHeld) {
  const client = createSourceClient();
  const report = { startedAt: new Date(startedAt), dryRun };

  if (wants('seasons')) {
    if (!dryRun) configureCloudinary(cloudinary);
    const store = createSeasonStore({ Season: FifaAddictSeason, Asset, sdk: cloudinary });
    try {
      report.seasons = await runSeasonStage({ client, store, dryRun });
    } catch (error) {
      // The card list can still be updated with the seasons that are already known.
      report.seasons = { problems: [error.message] };
    }
    console.log('Seasons', JSON.stringify(report.seasons, null, 2));
  }
  if (wants('players')) {
    report.players = await runPlayerStage({
      client,
      store: createPlayerStore({ Season: FifaAddictSeason, Card: PlayerEnrichment, assertHeld }),
      dryRun,
      onlySeasons: values.seasons.split(',').map((value) => value.trim()).filter(Boolean),
      force: values.force || dryRun,
      shouldStop,
      onSeason: printSeason,
    });
    console.log('\nCards');
    console.table(report.players.totals);
    console.log('Changed fields:', report.players.changedFields);
    if (report.players.pending.length) console.log(`Left for the next run: ${report.players.pending.join(', ')}`);
    if (report.players.aborted) console.log(`Stopped early: ${report.players.aborted}`);
  }
  if (wants('details')) {
    report.details = await runDetailStage({
      client,
      store: createDetailStore({ Card: PlayerEnrichment, saveCards, assertHeld }),
      dryRun,
      refreshLimit: Number(values.refresh),
      shouldStop,
      onBatch: printDetails,
    });
    console.log('\nDetails');
    console.table({ ...report.details.queue, ...report.details.totals });
    if (report.details.aborted) console.log(`Stopped early: ${report.details.aborted}`);
  }

  report.source = client.stats();
  report.seconds = Math.round((Date.now() - startedAt) / 1000);
  return report;
}

function summarize({ seasons, players, details, seconds }) {
  const errors = [seasons?.problems, players?.problems, players?.aborted, details?.aborted].flat().filter(Boolean);
  const { cards = 0, added = 0, changed = 0, rejected = 0, hidden = 0 } = players?.totals || {};
  const { saved = 0, failed = 0, left = 0 } = details?.totals || {};
  const parts = [
    players && `${cards} cards checked: ${added} new, ${changed} changed, ${hidden} hidden, ${players.pending.length} seasons left`,
    details && `${saved} details read, ${failed} failed, ${left} left`,
  ].filter(Boolean);
  return {
    ok: !errors.length,
    errors,
    processed: cards + saved + failed,
    inserted: added,
    updated: changed + saved,
    failed: rejected + failed,
    message: `${parts.join('; ') || 'Seasons updated'} (${seconds}s)`,
  };
}

async function main() {
  if (values.stage && !STAGES.includes(values.stage)) throw new Error(`Unknown stage: ${values.stage}`);
  if (!(Number(values['max-minutes']) > 0)) throw new Error('--max-minutes must be a positive number');
  if (!(Number(values.refresh) >= 0)) throw new Error('--refresh must be a number');
  process.once('SIGINT', () => {
    interrupted = true;
    console.log('Stopping after the current step. Press Ctrl+C again to stop now.');
  });

  // No automatic index or collection creation: a dry run must not change anything.
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  console.log(`Database: ${mongoose.connection.host}/${mongoose.connection.name}${dryRun ? ' (dry run)' : ''}`);
  let report;
  try {
    if (dryRun) {
      report = await runStages(() => {});
    } else {
      await runSession({ Lock: SyncLock, Run: SyncRun }, async (lock) => {
        report = await runStages(lock.assertHeld);
        return summarize(report);
      });
    }
  } finally {
    await mongoose.disconnect();
  }

  await mkdir(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `${dryRun ? 'dry-run' : 'run'}-${report.startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(report, null, 2));

  const { ok, errors, message } = summarize(report);
  console.log(`\n${message}\nRequests: ${report.source.requests}, retries: ${report.source.retries}\nReport: ${file}`);
  if (dryRun) console.log('Dry run: nothing was written.');
  if (!ok) {
    console.log(`Problems (${errors.length}):\n- ${errors.join('\n- ')}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`Sync failed: ${error.message}`);
  process.exitCode = 1;
});
