import test from 'node:test';
import assert from 'node:assert/strict';
import { createUicStore } from './uicStore.js';

function setup(assertHeld) {
  const calls = [];
  const store = createUicStore({
    Card: {
      find: (query) => ({ lean: async () => { calls.push(['find', query]); return []; } }),
      bulkWrite: async (operations) => { calls.push(['bulkWrite', operations.length, operations[0]]); },
    },
    assertHeld,
  });
  return { store, calls };
}

test('only visible cards that are still on the source are asked for', async () => {
  const { store, calls } = setup();
  await store.readTargets(false);
  await store.readTargets(true);
  assert.deepEqual(calls[0][1], { source: 'fifaaddict-vn', missedRuns: null, uic: { $in: [null, ''] } });
  assert.deepEqual(calls[1][1], { source: 'fifaaddict-vn', missedRuns: null });
});

test('UICs are written in parts, each under the lock', async () => {
  let checks = 0;
  const { store, calls } = setup(() => { checks += 1; });
  await store.writeUics(Array.from({ length: 1200 }, (_, index) => ({ _id: index, uic: `u${index}` })));
  assert.deepEqual(calls.map(([, count]) => count), [500, 500, 200]);
  assert.deepEqual(calls[0][2], { updateOne: { filter: { _id: 0 }, update: { $set: { uic: 'u0' } } } });
  assert.equal(checks, 3);

  const lost = setup(() => { throw new Error('lock lost'); });
  await assert.rejects(lost.store.writeUics([{ _id: 1, uic: 'x' }]), /lock lost/);
  assert.deepEqual(lost.calls, []);
});
