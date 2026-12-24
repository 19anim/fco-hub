// Database side of the UIC stage.
import { VISIBLE } from './stages/players.js';

const BATCH = 500;

// `assertHeld` throws when another run took over; it is asked before every write.
export function createUicStore({ Card, assertHeld = () => {} }) {
  return {
    // Season and OVR of the cards without UIC, or of all cards.
    readTargets: (all) => Card.find(
      { source: VISIBLE, missedRuns: null, ...(all ? {} : { uic: { $in: [null, ''] } }) },
      { seasonCode: 1, overall: 1 }
    ).lean(),

    readCards: (seasonCode) => Card.find({ seasonCode, source: VISIBLE }, { sourceUid: 1, uic: 1 }).lean(),

    async writeUics(items) {
      for (let start = 0; start < items.length; start += BATCH) {
        assertHeld();
        const part = items.slice(start, start + BATCH);
        await Card.bulkWrite(part.map(({ _id, uic }) => ({ updateOne: { filter: { _id }, update: { $set: { uic } } } })));
      }
    },
  };
}
