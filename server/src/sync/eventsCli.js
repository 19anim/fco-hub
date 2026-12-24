// npm run sync:events                  scan the Garena event pages and update the events
// npm run sync:events -- --dry-run     only show what was found
import 'dotenv/config';
import { appendFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import Event from '../models/Event.js';
import SyncLock from '../models/SyncLock.js';
import SyncRun from '../models/SyncRun.js';
import { runEventScan } from '../services/eventScanSync.js';
import FCOCrawler from '../services/fcoCrawler.js';
import { hideDatabase } from './summary.js';
import { runSession } from './syncSession.js';

const dryRun = process.argv.includes('--dry-run');
const crawler = new FCOCrawler();

async function finish(title, lines) {
  console.log([title, ...lines].join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${lines.map((line) => `- ${line}`).join('\n')}\n`);
  }
}

async function main() {
  if (dryRun) {
    const events = await crawler.getEvents();
    await finish(`${events.length} events found, nothing was written`, [
      ...events.map((event) => `${event.dateLabel}${event.datesUnread ? ' (page not read)' : ''}: ${event.title} ${event.launchUrl}`),
      ...crawler.problems, ...crawler.unread.map((url) => `Could not read ${url}`),
    ]);
    return;
  }
  if (!process.env.MONGODB_URI?.trim()) throw new Error('Missing settings: MONGODB_URI');

  let result;
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    await runSession({ Lock: SyncLock, Run: SyncRun, job: 'event-scan' }, async () => {
      result = await runEventScan({ crawler, Event });
      const { total, active, problems } = result;
      return { ok: !problems.length, errors: problems, processed: total, message: `${total} events, ${active} with dates` };
    });
  } finally {
    await mongoose.disconnect();
  }
  await finish(`${result.total} events, ${result.active} with dates`, result.problems);
  if (result.problems.length) process.exitCode = 1;
}

main().catch(async (error) => {
  await finish('Event scan failed', [hideDatabase(error.message)]);
  process.exitCode = 1;
});
