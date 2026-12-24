// Stage 2: every card of every season, from the list of the source. Details are loaded by a later stage.
//
// A season is written as soon as it was scanned, and the seasons with the oldest scan go first.
// A run that stops half-way therefore needs no saved position: the next run continues by itself.
import { isDeepStrictEqual } from 'node:util';
import { compactCard } from '../../services/cardFormat.js';
import { buildSearchKey } from '../../services/searchText.js';
import { parseCardRow } from '../parsers.js';
import { walkSeason } from '../seasonWalker.js';
import { SourceUnavailableError } from '../sourceClient.js';
import { validateCards } from '../validators.js';

export const VISIBLE = 'fifaaddict-vn';
// Every query of the site asks for the visible source, so this hides a card everywhere at no cost.
export const HIDDEN = 'fifaaddict-vn:hidden';

const MISSES_BEFORE_HIDDEN = 3;
const FRESH_HOURS = 12;
// Seasons scanned side by side; the client still limits the number and the speed of requests.
const PARALLEL_SEASONS = 3;

const LIST_FIELDS = [
  'displayNameVi', 'seasonCode', 'positions', 'bestPosition', 'overall', 'salary', 'skillMoves',
  'preferredFoot', 'weakFoot', 'price', 'priceText', 'club',
];
// The detail page of a card is out of date when one of these changes.
const DETAIL_FIELDS = ['displayNameVi', 'positions', 'overall', 'salary', 'club'];
// A field that most cards of a season lose at once is a change on the source, not news about the cards.
const GUARDED_FIELDS = ['bestPosition', 'skillMoves', 'preferredFoot', 'weakFoot', 'price', 'club'];
const GUARD_MIN_CARDS = 20;

const toFields = (card) => compactCard({
  displayNameVi: card.name,
  seasonCode: card.seasonCode,
  positions: card.positions,
  bestPosition: card.bestPosition,
  overall: card.overall,
  salary: card.salary,
  skillMoves: card.skillMoves,
  preferredFoot: card.preferredFoot,
  weakFoot: card.weakFoot,
  price: card.price,
  priceText: card.price ? card.priceText : '',
  club: card.club,
});

function planInsert(card, fields, season, now) {
  return {
    uid: card.uid,
    set: compactCard({
      ...fields,
      seasonName: season.seasonName || card.seasonName,
      seasonImg: season.seasonImg,
      searchKey: buildSearchKey(card.name),
      syncedAt: now,
    }),
    setOnInsert: card.stamina ? { attributes: { stamina: card.stamina } } : {},
  };
}

function planUpdate(row, fields, now) {
  const changed = LIST_FIELDS.filter((field) => !isDeepStrictEqual(row[field] ?? null, fields[field] ?? null));
  const returned = row.source === HIDDEN || Boolean(row.missedRuns);
  if (!changed.length && !returned) return null;

  const set = { syncedAt: now };
  const unset = {};
  for (const field of changed) {
    if (fields[field] === undefined) unset[field] = '';
    else set[field] = fields[field];
  }
  if (changed.includes('displayNameVi')) {
    set.searchKey = buildSearchKey(fields.displayNameVi, row.fullNameVi);
    if (row.displayNameEn) unset.displayNameEn = '';
  }
  if (row.lastDetailSyncedAt && changed.some((field) => DETAIL_FIELDS.includes(field))) set.detailStale = true;
  if (row.source === HIDDEN) set.source = VISIBLE;
  if (row.missedRuns) unset.missedRuns = '';
  return { _id: row._id, fields: changed, set, unset };
}

function findRefusal(fieldsByUid, visible) {
  if (visible.length < GUARD_MIN_CARDS) return '';
  const found = visible.filter((row) => fieldsByUid.has(row.sourceUid));
  if (found.length < visible.length / 2) return `only ${found.length} of ${visible.length} stored cards are left`;

  for (const field of GUARDED_FIELDS) {
    const had = found.filter((row) => row[field]);
    const lost = had.filter((row) => fieldsByUid.get(row.sourceUid)[field] === undefined);
    if (had.length >= GUARD_MIN_CARDS && lost.length > had.length / 2) return `${lost.length} of ${had.length} cards lost their ${field}`;
  }
  return '';
}

// Decides what to write for one season. Pure: nothing is written here.
export function planCards({ cards, storedCards, complete, now }) {
  const stored = new Map(storedCards.map((row) => [row.sourceUid, row]));
  const fieldsByUid = new Map(cards.map((card) => [card.uid, toFields(card)]));
  const visible = storedCards.filter((row) => row.source !== HIDDEN);
  const season = {
    seasonName: storedCards.find((row) => row.seasonName)?.seasonName,
    seasonImg: storedCards.find((row) => row.seasonImg)?.seasonImg,
  };

  const inserts = [];
  const updates = [];
  for (const card of cards) {
    const row = stored.get(card.uid);
    if (!row) inserts.push(planInsert(card, fieldsByUid.get(card.uid), season, now));
    else updates.push(planUpdate(row, fieldsByUid.get(card.uid), now));
  }

  const missing = complete ? visible.filter((row) => !fieldsByUid.has(row.sourceUid)).map((row) => {
    const missedRuns = (row.missedRuns || 0) + 1;
    return { _id: row._id, uid: row.sourceUid, missedRuns, hide: missedRuns >= MISSES_BEFORE_HIDDEN };
  }) : [];

  return {
    inserts,
    updates: updates.filter(Boolean),
    missing,
    unchanged: updates.filter((item) => !item).length,
    refused: findRefusal(fieldsByUid, visible),
  };
}

async function scanSeason({ client, store, season, now }) {
  const problems = [];
  const problem = (text) => problems.push(`Season ${season.value}: ${text}`);

  let walked;
  try {
    walked = await walkSeason({ listCards: client.listCards, season: season.value });
  } catch (error) {
    if (error instanceof SourceUnavailableError) throw error;
    problem(error.message);
    return { problems };
  }
  if (!walked.rows.size) {
    problem('the source returned no cards');
    return { problems };
  }

  const { valid, rejected } = validateCards([...walked.rows.values()].map(parseCardRow), { seasonCode: season.code });
  if (rejected.length) problem(`${rejected.length} rows rejected (${[...new Set(rejected.map((item) => item.reason))].join(', ')})`);
  if (walked.overflows.length) problem(`${walked.overflows.length} groups are still cut off at 100 rows`);
  if (walked.inconsistencies.length) problem(`${walked.inconsistencies.length} ranges gave different rows when narrowed`);

  // Only a full and clean scan may say that a stored card no longer exists.
  const complete = !rejected.length && !walked.overflows.length;
  const plan = planCards({ cards: valid, storedCards: await store.readCards(season.code), complete, now });
  if (plan.refused) problem(`not written, ${plan.refused}`);
  return { problems, rejected: rejected.length, result: plan.refused ? null : { ...plan, complete, cards: valid.length } };
}

function chooseSeasons(seasons, { onlySeasons, force, now }) {
  // Seasons that vanished from the source are handled by the season stage.
  const known = seasons.filter((season) => !season.missedRuns);
  const unknown = onlySeasons.filter((value) => !known.some((season) => season.value === value));
  if (unknown.length) throw new Error(`Unknown seasons: ${unknown.join(', ')}`);

  const scannedAt = (season) => Number(season.cardList?.syncedAt || 0);
  const wanted = onlySeasons.length
    ? known.filter((season) => onlySeasons.includes(season.value))
    : known.filter((season) => force || now - scannedAt(season) > FRESH_HOURS * 3600_000);
  return wanted.sort((a, b) => scannedAt(a) - scannedAt(b) || a.sortOrder - b.sortOrder);
}

export async function runPlayerStage({
  client,
  store,
  dryRun = false,
  onlySeasons = [],
  force = false,
  parallel = PARALLEL_SEASONS,
  shouldStop = () => false,
  now = () => new Date(),
  onSeason = () => {},
}) {
  const seasons = chooseSeasons(await store.readSeasons(), { onlySeasons, force, now: now() });
  const totals = { seasons: 0, cards: 0, added: 0, changed: 0, unchanged: 0, missing: 0, hidden: 0, rejected: 0 };
  const report = { totals, changedFields: {}, missing: [], problems: [], pending: [], aborted: '' };
  const done = new Set();
  const queue = [...seasons];

  function count({ inserts, updates, missing, unchanged, cards }) {
    totals.seasons += 1;
    totals.cards += cards;
    totals.added += inserts.length;
    totals.changed += updates.length;
    totals.unchanged += unchanged;
    totals.missing += missing.length;
    totals.hidden += missing.filter((item) => item.hide).length;
    report.missing.push(...missing.map((item) => item.uid));
    for (const field of updates.flatMap((item) => item.fields)) report.changedFields[field] = (report.changedFields[field] || 0) + 1;
  }

  await Promise.all(Array.from({ length: parallel }, async () => {
    while (queue.length && !report.aborted && !shouldStop()) {
      const season = queue.shift();
      try {
        const { problems, rejected = 0, result } = await scanSeason({ client, store, season, now: now() });
        report.problems.push(...problems);
        totals.rejected += rejected;
        if (result) {
          if (!dryRun) await store.writeSeason(season.code, result, now());
          count(result);
          done.add(season.value);
        }
        onSeason({ season: season.value, problems, result });
      } catch (error) {
        // The source is down or the database refuses the write: going on would fail for every season.
        report.aborted ||= error.message;
      }
    }
  }));

  if (!report.aborted && !dryRun) totals.hidden += await store.hideRemovedSeasons();
  report.pending = seasons.map((season) => season.value).filter((value) => !done.has(value));
  return report;
}
