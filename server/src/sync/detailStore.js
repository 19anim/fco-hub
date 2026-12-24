// Database side of the detail stage.
import { VISIBLE } from './stages/players.js';

const PROJECTION = {
  sourceUid: 1, displayNameVi: 1, overall: 1, lastDetailSyncedAt: 1, detailStale: 1, detailFailures: 1, detailRetryAt: 1,
  hiddenTraits: 1, 'clubCareer.team': 1, league: 1,
};

// `assertHeld` throws when another run took over; it is asked before every write.
export function createDetailStore({ Card, saveCards, assertHeld = () => {} }) {
  return {
    // Sorted by the stage, not here: the database may only sort 32 MB in memory.
    readQueue: (refreshBefore) => Card.find({
      source: VISIBLE,
      missedRuns: null, // no longer on the source, so there is no detail either
      $or: [{ detailStale: true }, { lastDetailSyncedAt: null }, { lastDetailSyncedAt: { $lt: refreshBefore } }],
    }, PROJECTION).lean(),

    async writeDetails(saved, failed) {
      if (saved.length) {
        assertHeld();
        await saveCards(saved);
      }
      if (failed.length) {
        assertHeld();
        await Card.bulkWrite(failed.map(({ _id, ...set }) => ({ updateOne: { filter: { _id }, update: { $set: set } } })));
      }
    },
  };
}
