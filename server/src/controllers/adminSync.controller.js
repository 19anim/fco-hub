import FifaAddictSeason from '../models/FifaAddictSeason.js';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import SyncLock from '../models/SyncLock.js';
import SyncRun from '../models/SyncRun.js';
import { createAuditLog } from '../services/auditLog.js';
import { COVERAGE_PIPELINE, JOBS, describeJob, describeRun, describeSeasons, startWorkflow } from '../services/syncStatus.js';

const RUNS_SHOWN = 10;

// GET /api/admin/sync
export async function getSyncStatus(req, res) {
  try {
    const now = new Date();
    const sources = Object.values(JOBS).map((job) => job.source);
    const newest = (filter, limit) => SyncRun.find(filter).sort({ startedAt: -1 }).limit(limit).lean();
    const [seasons, counts, held, runs, ...perJob] = await Promise.all([
      FifaAddictSeason.find({}, { code: 1, value: 1, shortName: 1, isActive: 1, missedRuns: 1, cardList: 1, spriteImageUrl: 1 }).lean(),
      PlayerEnrichment.aggregate(COVERAGE_PIPELINE),
      SyncLock.find({ expiresAt: { $gt: now } }).lean(),
      newest({ source: { $in: sources } }, RUNS_SHOWN),
      // Events run far more often than players, so the latest runs of all jobs may not contain both.
      ...sources.flatMap((source) => [newest({ source }, 1), newest({ source, status: 'success' }, 1)]),
    ]);
    const locks = new Set(held.map((lock) => lock._id));
    const ownRuns = perJob.flat();
    res.json({
      success: true,
      data: {
        jobs: Object.keys(JOBS).map((name) => describeJob(name, ownRuns, now, locks)),
        runs: runs.map((run, index) => describeRun(run, locks.has(run.source) && runs.findIndex((item) => item.source === run.source) === index)),
        canStart: Boolean(process.env.GITHUB_ACTIONS_TOKEN),
        ...describeSeasons(seasons, counts),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error reading the sync status', error: error.message });
  }
}

// POST /api/admin/sync/:job/run
export async function startSync(req, res) {
  const { job } = req.params;
  try {
    await startWorkflow(job);
    await createAuditLog({
      actorUserId: req.session?.adminUser?.id,
      actorEmail: req.session?.adminUser?.email,
      action: 'dataOps.run',
      resourceType: 'DataOps',
      after: { job },
      req,
    });
    res.status(202).json({ success: true, message: 'Started. The run appears here in about a minute.' });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, message: error.message });
  }
}
