// Stage 3: the UIC of each card, the id of the player on it. Team colors are calculated from it.
//
// A card without UIC stays in the queue, so a run that stops half-way needs no saved position.
import { SourceUnavailableError } from '../sourceClient.js';
import { walkSeason } from '../seasonWalker.js';

const PAGE_SIZE = 99;
// Reading a few extra OVRs costs less than another request.
const MAX_GAP = 3;
// Seasons read side by side; the client still limits the number and the speed of requests.
const PARALLEL_SEASONS = 3;
// UICs do not change. When most of a season differ, the source changed its ids: that needs a person.
const GUARD_MIN_CARDS = 20;

export function ovrRanges(values) {
  const ranges = [];
  for (const value of [...new Set(values)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && value - last[1] <= MAX_GAP) last[1] = value;
    else ranges.push([value, value]);
  }
  return ranges;
}

function groupBySeason(targets) {
  const seasons = new Map();
  for (const { seasonCode, overall } of targets) {
    if (!seasonCode || !overall) continue;
    if (!seasons.has(seasonCode)) seasons.set(seasonCode, []);
    seasons.get(seasonCode).push(overall);
  }
  return [...seasons];
}

async function readSeason({ client, store, season, overalls }) {
  const uicByUid = new Map();
  for (const ovr of ovrRanges(overalls)) {
    const { rows } = await walkSeason({ listCards: client.searchCards, season, ovr, pageSize: PAGE_SIZE });
    rows.forEach((row) => uicByUid.set(row.uid, row.uic));
  }
  const cards = (await store.readCards(season)).filter((card) => uicByUid.has(card.sourceUid));
  const withUic = cards.filter((card) => card.uic);
  const different = withUic.filter((card) => card.uic !== uicByUid.get(card.sourceUid));
  if (withUic.length >= GUARD_MIN_CARDS && different.length > withUic.length / 2) {
    throw new Error(`UICs not written, ${different.length} of ${withUic.length} stored ones differ`);
  }
  const added = cards.filter((card) => !card.uic);
  return {
    saved: added.length,
    corrected: different.length,
    writes: [...added, ...different].map(({ _id, sourceUid }) => ({ _id, uic: uicByUid.get(sourceUid) })),
  };
}

export async function runUicStage({
  client,
  store,
  all = false,
  dryRun = false,
  parallel = PARALLEL_SEASONS,
  shouldStop = () => false,
  onSeason = () => {},
}) {
  const missing = await store.readTargets(false);
  const queue = groupBySeason(all ? await store.readTargets(true) : missing);
  const totals = { missing: missing.length, saved: 0, corrected: 0, left: missing.length };
  const report = { totals, problems: [], aborted: '' };

  await Promise.all(Array.from({ length: parallel }, async () => {
    while (queue.length && !report.aborted && !shouldStop()) {
      const [season, overalls] = queue.shift();
      let result;
      try {
        result = await readSeason({ client, store, season, overalls });
      } catch (error) {
        if (error instanceof SourceUnavailableError) report.aborted ||= error.message;
        else report.problems.push(`Season ${season}: ${error.message}`);
        continue;
      }
      try {
        if (!dryRun) await store.writeUics(result.writes);
      } catch (error) {
        // The lock was lost or the database refuses the write: going on would fail for every season.
        report.aborted ||= error.message;
        continue;
      }
      totals.saved += result.saved;
      totals.corrected += result.corrected;
      totals.left -= result.saved;
      onSeason({ season, ...result });
    }
  }));
  return report;
}
