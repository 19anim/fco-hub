// Runs a job under a lock and keeps a record of it in SyncRun.
import crypto from 'node:crypto';

export const JOB = 'player-sync';
const LOCK_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;
const MAX_ERRORS = 50;

// The page of the current run on GitHub Actions, empty on any other machine.
function runUrl({ GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env) {
  return GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : '';
}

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

// `work` gets the lock and `progress(fields)`, which updates the record of the run while it is running.
// It returns { message, processed, inserted, updated, failed, errors }; `failed` marks the run as failed.
export async function runSession({ Lock, Run, job = JOB }, work) {
  const lock = await acquireLock({ Lock, name: job });
  let run;
  try {
    // We hold the lock, so any other run that still says "running" was killed.
    await Run.updateMany(
      { source: job, status: 'running' },
      { $set: { status: 'failed', finishedAt: new Date(), message: 'Stopped before it finished' } }
    );
    run = await Run.create({ source: job, status: 'running', message: 'Sync started', url: runUrl() });
    // Progress is only information: a failed write must not stop the work, a late one must not change the result.
    const progress = (fields) => Run.updateOne({ _id: run._id, status: 'running' }, { $set: fields }).catch(() => {});
    const { ok, errors = [], ...summary } = await work(lock, progress);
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
