// Stage 3: attributes, ratings, traits, club career and body data of each card, one request per card.
//
// Cards are written in small batches, and a written card leaves the queue. A run that stops half-way
// therefore needs no saved position: the next run continues by itself.
import { buildDetailUpdate } from '../detailParser.js';
import { SourceUnavailableError } from '../sourceClient.js';

const DAY_MS = 24 * 3600_000;
const BATCH = 50;
const REFRESH_AFTER_DAYS = 30;
const REFRESH_PER_RUN = 3000;
const MAX_RETRY_DAYS = 30;

// A batch in which most cards miss the same thing means that the source changed, not the cards.
const GUARD_MIN_CARDS = 20;
const BASIC_FIELDS = { heightCm: 'height', nation: 'nation', reputation: 'reputation', workRateAttack: 'work rate' };
const GUARDED_FIELDS = ['hiddenTraits', 'clubCareer', 'league'];

export const refreshCutoff = (now) => new Date(now - REFRESH_AFTER_DAYS * DAY_MS);
const hasValue = (value) => Boolean(Array.isArray(value) ? value.length : value);

export function buildDetailQueue(rows, now, refreshLimit = REFRESH_PER_RUN) {
  const ready = rows.filter((row) => !row.detailRetryAt || row.detailRetryAt <= now);
  const changed = ready.filter((row) => row.detailStale);
  const missing = ready.filter((row) => !row.detailStale && !row.lastDetailSyncedAt)
    .sort((a, b) => (b.overall || 0) - (a.overall || 0));
  const refresh = ready.filter((row) => !row.detailStale && row.lastDetailSyncedAt && row.lastDetailSyncedAt < refreshCutoff(now))
    .sort((a, b) => a.lastDetailSyncedAt - b.lastDetailSyncedAt)
    .slice(0, refreshLimit);
  return {
    cards: [...changed, ...missing, ...refresh],
    counts: { changed: changed.length, missing: missing.length, refresh: refresh.length, waiting: rows.length - ready.length },
  };
}

function findRefusal(cards, saved, failed) {
  if (cards.length < GUARD_MIN_CARDS) return '';
  if (failed.length > cards.length / 2) {
    return `${failed.length} of ${cards.length} details could not be read (${failed[0].reason})`;
  }
  for (const [field, label] of Object.entries(BASIC_FIELDS)) {
    const without = saved.filter(({ payload }) => !hasValue(payload[field]));
    if (without.length > cards.length / 2) return `${without.length} of ${cards.length} details have no ${label}`;
  }
  for (const field of GUARDED_FIELDS) {
    const had = saved.filter(({ card }) => hasValue(card[field]));
    const lost = had.filter(({ payload }) => !hasValue(payload[field]));
    if (had.length >= GUARD_MIN_CARDS && lost.length > had.length / 2) {
      return `${lost.length} of ${had.length} cards would lose their ${field}`;
    }
  }
  return '';
}

function planRetry(card, now) {
  const detailFailures = (card.detailFailures || 0) + 1;
  const days = Math.min(MAX_RETRY_DAYS, 2 ** (detailFailures - 1));
  return { _id: card._id, detailFailures, detailRetryAt: new Date(now.getTime() + days * DAY_MS) };
}

async function readBatch(client, cards, now) {
  const saved = [];
  const failed = [];
  await Promise.all(cards.map(async (card) => {
    try {
      const payload = buildDetailUpdate(await client.fetchCard(card.sourceUid), card, now);
      saved.push({ card, payload });
    } catch (error) {
      if (error instanceof SourceUnavailableError) throw error;
      failed.push({ card, reason: error.message });
    }
  }));
  return { saved, failed };
}

export async function runDetailStage({
  client,
  store,
  dryRun = false,
  refreshLimit,
  shouldStop = () => false,
  now = () => new Date(),
  onBatch = () => {},
}) {
  const { cards: queue, counts } = buildDetailQueue(await store.readQueue(refreshCutoff(now())), now(), refreshLimit);
  const totals = { queued: queue.length, saved: 0, failed: 0, left: queue.length };
  const report = { totals, queue: counts, failures: [], aborted: '' };

  for (let start = 0; start < queue.length && !shouldStop(); start += BATCH) {
    const cards = queue.slice(start, start + BATCH);
    try {
      const { saved, failed } = await readBatch(client, cards, now());
      const refusal = findRefusal(cards, saved, failed);
      if (refusal) throw new Error(`Details not written, ${refusal}`);
      if (!dryRun) {
        await store.writeDetails(
          saved.map(({ card, payload }) => ({ _id: card._id, payload })),
          failed.map(({ card }) => planRetry(card, now()))
        );
      }
      totals.saved += saved.length;
      totals.failed += failed.length;
      totals.left -= cards.length;
      report.failures.push(...failed.map(({ card, reason }) => ({ uid: card.sourceUid, reason })));
      onBatch(totals);
    } catch (error) {
      // The source is down or changed, or the database refuses the write: going on would not help.
      report.aborted = error.message;
      break;
    }
    // One batch is enough to show that the details can be read.
    if (dryRun) break;
  }
  return report;
}
