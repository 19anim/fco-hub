// Stage 5: the id that a player has in the game. Price resets follow the order of these ids.
//
// FIFAAddict hides them, but the Data Center of Garena shows them next to the name, OVR and salary of
// each card. Only seasons with a known reset time need them.

// The Data Center shows the OVR without the 3 points that the card list adds.
const OVR_DIFFERENCE = 3;
// The site needs a few seconds for each name. The rest follows on the next nights.
const MAX_NAMES = 300;
const PARALLEL = 3;
const MAX_FAILURES = 5;

const fold = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const cardKey = (season, name, overall, salary) => [season, fold(name), overall, salary].join('|');

// `cards`: our cards; `rows`: cards of the Data Center. Returns a Map of UIC to player id, without
// the players for whom different cards point to different ids.
export function matchPlayerIds(cards, rows) {
  const uics = new Map();
  for (const { seasonCode, displayNameVi, overall, salary, uic } of cards) {
    const key = cardKey(seasonCode, displayNameVi, overall, salary);
    uics.set(key, uics.has(key) && uics.get(key) !== uic ? null : uic);
  }
  const found = new Map();
  for (const { spid, seasonId, name, overall, salary } of rows) {
    const uic = uics.get(cardKey(seasonId, name, overall + OVR_DIFFERENCE, salary));
    if (!uic) continue;
    found.set(uic, (found.get(uic) ?? new Set()).add(spid % 1_000_000));
  }
  return new Map([...found].filter(([, ids]) => ids.size === 1).map(([uic, [id]]) => [uic, id]));
}

export async function runGameIdStage({ client, store, dryRun = false, maxNames = MAX_NAMES, shouldStop = () => false }) {
  const cards = await store.readCardsWithoutId();
  const byName = Map.groupBy(cards, (card) => card.displayNameVi);
  const queue = [...byName.keys()].slice(0, maxNames);
  const totals = { missing: new Set(cards.map((card) => card.uic)).size, saved: 0, notFound: 0 };
  const report = { totals, aborted: '' };
  let failures = 0;

  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length && !report.aborted && !shouldStop()) {
      const own = byName.get(queue.shift());
      let rows;
      try {
        rows = await client.searchPlayers(own[0].displayNameVi);
        failures = 0;
      } catch (error) {
        failures += 1;
        if (failures >= MAX_FAILURES) report.aborted ||= `The Data Center does not answer: ${error.message}`;
        continue;
      }
      const ids = matchPlayerIds(own, rows);
      const items = [...new Set(own.map((card) => card.uic))].map((uic) => ({ uic, playerId: ids.get(uic) }));
      if (!dryRun) await store.writeIds(items);
      totals.saved += ids.size;
      totals.notFound += items.length - ids.size;
    }
  }));
  return report;
}
