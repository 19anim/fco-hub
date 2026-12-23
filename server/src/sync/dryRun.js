// Scans the source and reports what a sync would change. Never writes to the database.
import { compareCards, compareSeasons } from './compare.js';
import { parseCardRow } from './parsers.js';
import { loadSeasons } from './seasonSource.js';
import { walkSeason } from './seasonWalker.js';
import { SourceUnavailableError } from './sourceClient.js';
import { validateCards, validateSeasons } from './validators.js';

// Seasons scanned side by side; the client still limits the number and the speed of requests.
const PARALLEL_SEASONS = 3;

async function runInParallel(items, limit, work) {
  const queue = [...items.entries()];
  const results = [];
  await Promise.all(Array.from({ length: limit }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, item] = next;
      results[index] = await work(item);
    }
  }));
  return results;
}

async function scanSeason(client, season, storedCards) {
  const base = { season: season.value, code: season.code, stored: storedCards.length, problems: [] };
  const incomplete = (problem) => ({ ...base, checked: false, cards: 0, problems: [problem] });

  let walked;
  try {
    walked = await walkSeason({ listCards: client.listCards, season: season.value });
  } catch (error) {
    if (error instanceof SourceUnavailableError) throw error;
    return incomplete(`Season ${season.value}: ${error.message}`);
  }
  if (!walked.rows.size) return incomplete(`Season ${season.value}: the source returned no cards`);

  const { valid, rejected } = validateCards([...walked.rows.values()].map(parseCardRow), { seasonCode: season.code });
  if (rejected.length) {
    const reasons = [...new Set(rejected.map((item) => item.reason))].join(', ');
    base.problems.push(`Season ${season.value}: ${rejected.length} rows rejected (${reasons})`);
  }
  if (walked.overflows.length) base.problems.push(`Season ${season.value}: ${walked.overflows.length} groups are still cut off at 100 rows`);
  if (walked.inconsistencies.length) base.problems.push(`Season ${season.value}: ${walked.inconsistencies.length} ranges gave different rows when narrowed`);

  return {
    ...base,
    // Only a full scan may say that a stored card no longer exists.
    checked: !walked.overflows.length,
    cards: valid.length,
    rejected,
    overflows: walked.overflows,
    inconsistencies: walked.inconsistencies,
    ...compareCards(valid, storedCards),
  };
}

const sum = (items, pick) => items.reduce((total, item) => total + (pick(item) || 0), 0);

export async function runDryRun({ client, storedSeasons, storedCards, onlySeasons = [], onSeason = () => {} }) {
  const { seasons, sheet, imageSize, errors: spriteErrors } = await loadSeasons(client);
  const seasonErrors = validateSeasons(seasons, { previousCount: storedSeasons.filter((item) => item.isActive).length });
  if (seasonErrors.length) throw new Error(`The season list is not usable: ${seasonErrors.join('; ')}`);

  const unknown = onlySeasons.filter((value) => !seasons.some((season) => season.value === value));
  if (unknown.length) throw new Error(`Unknown seasons: ${unknown.join(', ')}`);
  const selected = onlySeasons.length ? seasons.filter((season) => onlySeasons.includes(season.value)) : seasons;

  const storedByCode = Map.groupBy(storedCards, (row) => row.seasonCode);
  const perSeason = await runInParallel(selected, PARALLEL_SEASONS, async (season) => {
    const result = await scanSeason(client, season, storedByCode.get(season.code) || []);
    onSeason(result);
    return result;
  });

  const changedFields = {};
  for (const { fields } of perSeason.flatMap((item) => item.changed || [])) {
    for (const field of Object.keys(fields)) changedFields[field] = (changedFields[field] || 0) + 1;
  }

  const currentCodes = new Set(seasons.map((season) => season.code));
  const selectedCodes = new Set(selected.map((season) => season.code));
  const checked = perSeason.filter((item) => item.checked);

  return {
    totals: {
      seasons: selected.length,
      cards: sum(perSeason, (item) => item.cards),
      added: sum(perSeason, (item) => item.added?.length),
      changed: sum(perSeason, (item) => item.changed?.length),
      unchanged: sum(perSeason, (item) => item.unchanged),
      missing: sum(checked, (item) => item.missing.length),
      inRemovedSeasons: storedCards.filter((row) => !currentCodes.has(row.seasonCode)).length,
      notChecked: sum(perSeason.filter((item) => !item.checked), (item) => (item.missing ? item.missing.length : item.stored))
        + storedCards.filter((row) => currentCodes.has(row.seasonCode) && !selectedCodes.has(row.seasonCode)).length,
      rejected: sum(perSeason, (item) => item.rejected?.length),
    },
    changedFields,
    seasons: compareSeasons(seasons, storedSeasons, sheet),
    sprite: { imageUrl: sheet?.imageUrl || '', imageSize },
    problems: [...spriteErrors, ...perSeason.flatMap((item) => item.problems)],
    source: client.stats(),
    perSeason,
  };
}
