// Runs a job under a lock and keeps a record of it in SyncRun.
import crypto from 'node:crypto';

export const JOB = 'player-sync';
const LOCK_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;
const MAX_ERRORS = 50;

export async function acquireLock({ Lock, name = JOB, now = Date.now, heartbeatMs = HEARTBEAT_MS }) {
  const owner = crypto.randomUUID();
  let expiresAt = now() + LOCK_MS;
  let lost = false;

  try {
    // When a valid lock exists the filter finds nothing, and the insert then fails on the same _id.
    await Lock.findOneAndUpdate(
      { _id: name, expiresAt: { $lt: new Date(now()) } },
      { $set: { owner, expiresAt: new Date(expiresAt) } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code === 11000) throw new Error('Another sync is already running');
    throw error;
  }

  async function extend() {
    const next = now() + LOCK_MS;
    const { matchedCount } = await Lock.updateOne({ _id: name, owner }, { $set: { expiresAt: new Date(next) } });
    if (matchedCount) expiresAt = next;
    else lost = true;
  }
  // A failed heartbeat is not a problem by itself: the next one may work before the lock expires.
  const timer = setInterval(() => extend().catch(() => {}), heartbeatMs);
  timer.unref();

  return {
    assertHeld() {
      if (lost || now() >= expiresAt) throw new Error('The sync lock was lost, another run may have started');
    },
    async release() {
      clearInterval(timer);
      await Lock.deleteOne({ _id: name, owner });
    },
  };
}

// `work` returns { message, processed, inserted, updated, failed, errors }; `failed` marks the run as failed.
export async function runSession({ Lock, Run, job = JOB }, work) {
  const lock = await acquireLock({ Lock, name: job });
  let run;
  try {
    // We hold the lock, so any other run that still says "running" was killed.
    await Run.updateMany(
      { source: job, status: 'running' },
      { $set: { status: 'failed', finishedAt: new Date(), message: 'Stopped before it finished' } }
    );
    run = await Run.create({ source: job, status: 'running', message: 'Sync started' });
    const { ok, errors = [], ...summary } = await work(lock);
    await Run.updateOne({ _id: run._id }, {
      $set: { ...summary, status: ok ? 'success' : 'failed', finishedAt: new Date(), errors: errors.slice(0, MAX_ERRORS) },
    });
  } catch (error) {
    if (run) {
      await Run.updateOne({ _id: run._id }, {
        $set: { status: 'failed', finishedAt: new Date(), message: error.message, errors: [error.message] },
      }).catch(() => {});
    }
    throw error;
  } finally {
    await lock.release().catch(() => {});
  }
}
