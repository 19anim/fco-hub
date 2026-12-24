import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetailStore } from './detailStore.js';

const NOW = new Date('2026-12-24T10:00:00Z');

function setup(assertHeld) {
  const calls = [];
  const store = createDetailStore({
    Card: {
      find: (query, projection) => ({ lean: async () => { calls.push(['find', query, projection]); return []; } }),
      bulkWrite: async (operations) => { calls.push(['bulkWrite', operations]); },
    },
    saveCards: async (items) => { calls.push(['saveCards', items]); },
    assertHeld,
  });
  return { store, calls };
}

test('the queue only holds visible cards that are still on the source and need a detail', async () => {
  const { store, calls } = setup();
  await store.readQueue(NOW);
  const [, query, projection] = calls[0];
  assert.equal(query.source, 'fifaaddict-vn');
  assert.equal(query.missedRuns, null);
  assert.deepEqual(query.$or, [{ detailStale: true }, { lastDetailSyncedAt: null }, { lastDetailSyncedAt: { $lt: NOW } }]);
  assert.equal(projection.attributes, undefined);
});

test('details and failures are written', async () => {
  const { store, calls } = setup();
  await store.writeDetails([{ _id: 1, payload: { nation: 'Spain' } }], [{ _id: 2, detailFailures: 1, detailRetryAt: NOW }]);
  assert.deepEqual(calls, [
    ['saveCards', [{ _id: 1, payload: { nation: 'Spain' } }]],
    ['bulkWrite', [{ updateOne: { filter: { _id: 2 }, update: { $set: { detailFailures: 1, detailRetryAt: NOW } } } }]],
  ]);
});

test('nothing is written without the lock, or when there is nothing to write', async () => {
  const lost = setup(() => { throw new Error('lock lost'); });
  await assert.rejects(lost.store.writeDetails([{ _id: 1, payload: {} }], []), /lock lost/);
  assert.deepEqual(lost.calls, []);
  const empty = setup();
  await empty.store.writeDetails([], []);
  assert.deepEqual(empty.calls, []);
});
