// Database and network side of the game id stage.
import { VISIBLE } from './stages/players.js';

const SEARCH_URL = 'https://dc.fconline.garena.vn/api/app/search/players';
const SEARCH_LIMIT = 150; // the most that the site accepts
const TIMEOUT_MS = 20_000;
// A player who was not found may appear in the Data Center later.
const RETRY_MS = 30 * 24 * 60 * 60 * 1000;

export function createGameIdClient({ fetch = globalThis.fetch } = {}) {
  return {
    async searchPlayers(name) {
      const url = `${SEARCH_URL}?${new URLSearchParams({ q: name, limit: SEARCH_LIMIT })}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error('the answer is not a list');
      return rows;
    },
  };
}

export function createGameIdStore({ Card, GameId, ResetSeason, assertHeld = () => {}, now = Date.now }) {
  return {
    async readCardsWithoutId() {
      const seasons = await ResetSeason.distinct('_id', { 'anchors.0': { $exists: true } });
      const wanted = await Card.distinct('uic', { source: VISIBLE, seasonCode: { $in: seasons }, uic: { $gt: '' } });
      const done = await GameId.find({
        _id: { $in: wanted },
        $or: [{ playerId: { $gt: 0 } }, { checkedAt: { $gt: new Date(now() - RETRY_MS) } }],
      }, { _id: 1 }).lean();
      const known = new Set(done.map((item) => item._id));
      // All cards of the player, also those of other seasons: each of them can give the id.
      return Card.find(
        { source: VISIBLE, uic: { $in: wanted.filter((uic) => !known.has(uic)) } },
        { uic: 1, seasonCode: 1, displayNameVi: 1, overall: 1, salary: 1 }
      ).lean();
    },

    async writeIds(items) {
      if (!items.length) return;
      assertHeld();
      await GameId.bulkWrite(items.map(({ uic, playerId }) => ({
        updateOne: {
          filter: { _id: uic },
          update: { $set: { checkedAt: new Date(now()), ...(playerId ? { playerId } : {}) } },
          upsert: true,
        },
      })));
    },
  };
}
