// Database side of the player stage.
import { storedSeasonCode } from './seasonSource.js';
import { HIDDEN, VISIBLE } from './stages/players.js';

const BATCH = 500;
const PROJECTION = {
  source: 1, sourceUid: 1, seasonCode: 1, seasonName: 1, seasonImg: 1, displayNameVi: 1, displayNameEn: 1, fullNameVi: 1,
  positions: 1, bestPosition: 1, overall: 1, salary: 1, skillMoves: 1,
  preferredFoot: 1, weakFoot: 1, price: 1, priceText: 1, club: 1,
  lastDetailSyncedAt: 1, missedRuns: 1,
};

const withUnset = ($set, $unset) => (Object.keys($unset).length ? { $set, $unset } : { $set });

// `assertHeld` throws when another run took over; it is asked before every write.
export function createPlayerStore({ Season, Card, assertHeld = () => {} }) {
  return {
    readSeasons: () => Season.find({ isActive: true }).lean(),

    readCards: (seasonCode) => Card.find({ seasonCode, source: { $in: [VISIBLE, HIDDEN] } }, PROJECTION).lean(),

    async writeSeason(code, { inserts, updates, missing, cards, complete }, now) {
      const operations = [
        ...inserts.map(({ uid, set, setOnInsert }) => ({
          updateOne: {
            filter: { source: VISIBLE, sourceUid: uid },
            update: Object.keys(setOnInsert).length ? { $set: set, $setOnInsert: setOnInsert } : { $set: set },
            upsert: true,
          },
        })),
        ...updates.map(({ _id, set, unset }) => ({ updateOne: { filter: { _id }, update: withUnset(set, unset) } })),
        // The season is part of the filter: a card that moved to another season is not missing.
        ...missing.map(({ _id, missedRuns, hide }) => ({
          updateOne: { filter: { _id, seasonCode: code }, update: { $set: { missedRuns, ...(hide ? { source: HIDDEN } : {}) } } },
        })),
      ];
      for (let start = 0; start < operations.length; start += BATCH) {
        assertHeld();
        await Card.bulkWrite(operations.slice(start, start + BATCH), { ordered: false });
      }
      // Last, so that an interrupted season counts as not scanned.
      assertHeld();
      await Season.updateOne({ code }, { $set: { cardList: { syncedAt: now, count: cards, complete } } });
    },

    // The season stage hides a season after three runs without it; its cards follow.
    async hideRemovedSeasons() {
      const removed = await Season.find({ isActive: false }, { code: 1, className: 1 }).lean();
      const codes = removed.map((season) => season.code || storedSeasonCode(season)).filter(Boolean);
      if (!codes.length) return 0;
      assertHeld();
      const result = await Card.updateMany({ source: VISIBLE, seasonCode: { $in: codes } }, { $set: { source: HIDDEN } });
      return result.modifiedCount;
    },
  };
}
