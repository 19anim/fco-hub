// npm run sync                                  update seasons, the card list of every season, UICs, game ids, then card details
// npm run sync -- --dry-run                     show what that would change, write nothing
//   --stage=seasons|players|uic|ids|details     only one of them
//   --seasons=live,24                           only these seasons (players stage)
//   --force                                     also seasons that were scanned in the last 12 hours;
//                                               with --stage=uic: also check the cards that have a UIC
//   --refresh=3000                              how many details older than 30 days to read again
//   --max-minutes=100                           start nothing new after this time; the next run continues
import 'dotenv/config';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { v2 as cloudinary } from 'cloudinary';
import mongoose from 'mongoose';
import { configureCloudinary, findCloudinaryProblem } from '../config/cloudinary.js';
import Asset from '../models/Asset.js';
import FifaAddictSeason from '../models/FifaAddictSeason.js';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import PlayerGameId from '../models/PlayerGameId.js';
import PriceResetSeason from '../models/PriceResetSeason.js';
import SyncLock from '../models/SyncLock.js';
import SyncRun from '../models/SyncRun.js';
import { saveCards } from '../services/cardStore.js';
import { createDetailStore } from './detailStore.js';
import { createGameIdClient, createGameIdStore } from './gameIdStore.js';
import { createPlayerStore } from './playerStore.js';
import { createSeasonStore } from './seasonStore.js';
import { createSourceClient } from './sourceClient.js';
import { runDetailStage } from './stages/details.js';
import { runGameIdStage } from './stages/gameIds.js';
import { runPlayerStage } from './stages/players.js';
import { runSeasonStage } from './stages/seasons.js';
import { runUicStage } from './stages/uic.js';
import { failureMarkdown, hideDatabase, missingSettings, summarize, toMarkdown } from './summary.js';
import { runSession } from './syncSession.js';
import { createUicStore } from './uicStore.js';

const REPORT_DIR = fileURLToPath(new URL('../../reports/sync/', import.meta.url));
const STAGES = ['seasons', 'players', 'uic', 'ids', 'details'];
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
  problems.forEach((problem) => console.log(`  ! ${hideDatabase(problem)}`));
}

function printDetails({ queued, left, failed }, progress) {
  const done = queued - left;
  if (done % DETAILS_PER_LINE && left) return;
  progress({ message: `Reading details: ${done} of ${queued}`, requested: queued, processed: done });
  const minutes = Math.round((Date.now() - startedAt) / 60_000);
  console.log(`${minutes} min: ${done} of ${queued} details${failed ? ` (${failed} failed)` : ''}`);
}

async function runStages(assertHeld, progress = () => {}) {
  const client = createSourceClient();
  const report = { startedAt: new Date(startedAt), dryRun };

  if (wants('seasons')) {
    progress({ message: 'Reading seasons and images' });
    // Most nights bring no new image, so wrong keys would stay unnoticed until a new season arrives.
    const uploadProblem = dryRun ? '' : await findCloudinaryProblem(configureCloudinary(cloudinary));
    const store = createSeasonStore({ Season: FifaAddictSeason, Asset, sdk: cloudinary });
    try {
      report.seasons = await runSeasonStage({ client, store, dryRun });
    } catch (error) {
      // The card list can still be updated with the seasons that are already known.
      report.seasons = { problems: [hideDatabase(error.message)] };
    }
    if (uploadProblem) report.seasons.problems.push(uploadProblem);
    console.log('Seasons', JSON.stringify(report.seasons, null, 2));
  }
  if (wants('players')) {
    progress({ message: 'Reading the card lists' });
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
  if (wants('uic')) {
    progress({ message: 'Reading UICs' });
    report.uic = await runUicStage({
      client,
      store: createUicStore({ Card: PlayerEnrichment, assertHeld }),
      dryRun,
      all: values.stage === 'uic' && values.force,
      shouldStop,
      onSeason: ({ season, saved, corrected }) => console.log(`UIC of season ${season}: ${saved} new, ${corrected} corrected`),
    });
    console.log('\nUIC');
    console.table(report.uic.totals);
    if (report.uic.aborted) console.log(`Stopped early: ${report.uic.aborted}`);
  }
  if (wants('ids')) {
    progress({ message: 'Reading game ids' });
    report.ids = await runGameIdStage({
      client: createGameIdClient(),
      store: createGameIdStore({ Card: PlayerEnrichment, GameId: PlayerGameId, ResetSeason: PriceResetSeason, assertHeld }),
      dryRun,
      shouldStop,
    });
    console.log('\nGame ids');
    console.table(report.ids.totals);
    if (report.ids.aborted) console.log(`Stopped early: ${report.ids.aborted}`);
  }
  if (wants('details')) {
    report.details = await runDetailStage({
      client,
      store: createDetailStore({ Card: PlayerEnrichment, saveCards, assertHeld }),
      dryRun,
      refreshLimit: Number(values.refresh),
      shouldStop,
      onBatch: (batch) => printDetails(batch, progress),
    });
    console.log('\nDetails');
    console.table({ ...report.details.queue, ...report.details.totals });
    if (report.details.aborted) console.log(`Stopped early: ${report.details.aborted}`);
  }

  report.source = client.stats();
  report.seconds = Math.round((Date.now() - startedAt) / 1000);
  return report;
}

// GitHub shows this file on the page of the run.
async function writeRunPage(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
}

async function main() {
  if (values.stage && !STAGES.includes(values.stage)) throw new Error(`Unknown stage: ${values.stage}`);
  if (!(Number(values['max-minutes']) > 0)) throw new Error('--max-minutes must be a positive number');
  if (!(Number(values.refresh) >= 0)) throw new Error('--refresh must be a number');
  const missing = missingSettings(process.env, { uploads: wants('seasons') && !dryRun });
  if (missing.length) throw new Error(`Missing settings: ${missing.join(', ')}`);
  process.once('SIGINT', () => {
    interrupted = true;
    console.log('Stopping after the current step. Press Ctrl+C again to stop now.');
  });

  // No automatic index or collection creation: a dry run must not change anything.
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  console.log(`Database: ${hideDatabase(mongoose.connection.host)}/${mongoose.connection.name}${dryRun ? ' (dry run)' : ''}`);
  let report;
  try {
    if (dryRun) {
      report = await runStages(() => {});
    } else {
      await runSession({ Lock: SyncLock, Run: SyncRun }, async (lock, progress) => {
        report = await runStages(lock.assertHeld, progress);
        return summarize(report);
      });
    }
  } finally {
    await mongoose.disconnect();
  }

  await mkdir(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `${dryRun ? 'dry-run' : 'run'}-${report.startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(report, null, 2));

  await writeRunPage(toMarkdown(report));
  const { ok, errors, message } = summarize(report);
  console.log(`\n${message}\nRequests: ${report.source.requests}, retries: ${report.source.retries}\nReport: ${file}`);
  if (dryRun) console.log('Dry run: nothing was written.');
  if (!ok) {
    console.log(`Problems (${errors.length}):\n- ${errors.join('\n- ')}`);
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error(`Sync failed: ${hideDatabase(error.message)}`);
  await writeRunPage(failureMarkdown(error));
  process.exitCode = 1;
});
