import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireLock, runSession } from './syncSession.js';

// Behaves like one MongoDB document with a unique _id.
function fakeLock() {
  let doc = null;
  return {
    get: () => doc,
    steal: () => { doc = { ...doc, owner: 'someone else' }; },
    findOneAndUpdate: async ({ _id, expiresAt }, { $set }) => {
      if (doc && !(doc.expiresAt < expiresAt.$lt)) throw Object.assign(new Error('duplicate key'), { code: 11000 });
      doc = { _id, ...$set };
    },
    updateOne: async ({ owner }, { $set }) => {
      if (doc?.owner !== owner) return { matchedCount: 0 };
      doc = { ...doc, ...$set };
      return { matchedCount: 1 };
    },
    deleteOne: async ({ owner }) => { if (doc?.owner === owner) doc = null; },
  };
}

function fakeRun() {
  const updates = [];
  return {
    updates,
    updateMany: async (filter, { $set }) => updates.push(['old', $set.status]),
    create: async (doc) => ({ _id: 'run', ...doc }),
    updateOne: async (_, { $set }) => updates.push([$set.status, $set.message, $set.errors]),
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a second run is refused while the lock is held', async () => {
  const Lock = fakeLock();
  const lock = await acquireLock({ Lock });
  await assert.rejects(acquireLock({ Lock }), /already running/);
  await lock.release();
  await (await acquireLock({ Lock })).release();
});

test('an expired lock can be taken over, and the old holder notices', async () => {
  const Lock = fakeLock();
  let time = 1_000_000;
  const old = await acquireLock({ Lock, now: () => time });
  old.assertHeld();
  time += 6 * 60 * 1000;
  assert.throws(() => old.assertHeld(), /lock was lost/);
  const next = await acquireLock({ Lock, now: () => time });
  await old.release();
  assert.ok(Lock.get(), 'the old holder must not remove the new lock');
  await next.release();
});

test('the heartbeat extends the lock and notices when it is gone', async () => {
  const Lock = fakeLock();
  let time = 1_000_000;
  const lock = await acquireLock({ Lock, now: () => time, heartbeatMs: 5 });
  time += 4 * 60 * 1000;
  await wait(20);
  time += 4 * 60 * 1000;
  lock.assertHeld();
  Lock.steal();
  await wait(20);
  assert.throws(() => lock.assertHeld(), /lock was lost/);
  await lock.release();
});

test('a session shows its progress and keeps running when that cannot be written', async () => {
  const Run = fakeRun();
  await runSession({ Lock: fakeLock(), Run }, async (lock, progress) => {
    await progress({ message: 'half way' });
    return { ok: true, message: 'fine' };
  });
  assert.deepEqual(Run.updates.filter(([status]) => status !== 'old').map(([, message]) => message), ['half way', 'fine']);

  let broken = true;
  const flaky = { ...fakeRun(), updateOne: async () => { if (broken) { broken = false; throw new Error('no answer'); } } };
  await runSession({ Lock: fakeLock(), Run: flaky }, async (lock, progress) => { await progress({}); return { ok: true }; });
});

test('a session records success and problems, and always releases the lock', async () => {
  const Lock = fakeLock();
  const Run = fakeRun();
  await runSession({ Lock, Run }, async () => ({ ok: true, message: 'fine' }));
  await runSession({ Lock, Run }, async () => ({ ok: false, message: 'partly', errors: ['x'] }));
  await assert.rejects(runSession({ Lock, Run }, async () => { throw new Error('boom'); }), /boom/);

  assert.deepEqual(Run.updates.filter(([status]) => status !== 'old'), [
    ['success', 'fine', []], ['failed', 'partly', ['x']], ['failed', 'boom', ['boom']],
  ]);
  assert.equal(Lock.get(), null);
});
