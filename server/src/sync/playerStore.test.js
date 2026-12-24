import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerStore } from './playerStore.js';

const NOW = new Date('2026-12-24T12:00:00Z');

function setup({ removed = [], assertHeld } = {}) {
  const calls = [];
  const Season = {
    find: () => ({ lean: async () => removed }),
    updateOne: async (filter, update) => calls.push(['season', filter, update]),
  };
  const Card = {
    bulkWrite: async (operations) => calls.push(['cards', operations.length, operations]),
    updateMany: async (filter, update) => { calls.push(['many', filter, update]); return { modifiedCount: 32 }; },
  };
  return { calls, store: createPlayerStore({ Season, Card, assertHeld }) };
}

const plan = (extra) => ({ inserts: [], updates: [], missing: [], cards: 1, complete: true, ...extra });

test('cards are written before the season is marked as scanned', async () => {
  const { store, calls } = setup();
  await store.writeSeason('7', plan({
    inserts: [{ uid: 'a', set: { overall: 1 }, setOnInsert: { attributes: { stamina: 5 } } }],
    updates: [{ _id: 'b', set: { overall: 2 }, unset: {} }],
    missing: [{ _id: 'c', missedRuns: 3, hide: true }],
  }), NOW);

  assert.deepEqual(calls[0][2], [
    { updateOne: { filter: { source: 'fifaaddict-vn', sourceUid: 'a' }, update: { $set: { overall: 1 }, $setOnInsert: { attributes: { stamina: 5 } } }, upsert: true } },
    { updateOne: { filter: { _id: 'b' }, update: { $set: { overall: 2 } } } },
    { updateOne: { filter: { _id: 'c', seasonCode: '7' }, update: { $set: { missedRuns: 3, source: 'fifaaddict-vn:hidden' } } } },
  ]);
  assert.deepEqual(calls[1], ['season', { code: '7' }, { $set: { cardList: { syncedAt: NOW, count: 1, complete: true } } }]);
});

test('large seasons are written in batches, and nothing more is written once the lock is lost', async () => {
  let checks = 0;
  const { store, calls } = setup({ assertHeld: () => { checks += 1; if (checks === 3) throw new Error('lock lost'); } });
  const updates = Array.from({ length: 1200 }, (_, index) => ({ _id: index, set: {}, unset: {} }));
  await assert.rejects(store.writeSeason('7', plan({ updates }), NOW), /lock lost/);
  assert.deepEqual(calls.map(([kind, count]) => [kind, count]), [['cards', 500], ['cards', 500]]);
});

test('cards of removed seasons are hidden, also when the season is an old record without a code', async () => {
  const { store, calls } = setup({ removed: [{ code: '1' }, { className: 'badgedss y850' }] });
  assert.equal(await store.hideRemovedSeasons(), 32);
  assert.deepEqual(calls[0][1], { source: 'fifaaddict-vn', seasonCode: { $in: ['1', '850'] } });
});
