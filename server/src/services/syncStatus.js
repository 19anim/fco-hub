// What the Data Ops page shows about the sync jobs, and how it starts one.
// The jobs themselves run on GitHub Actions, see .github/workflows/.
export const REPOSITORY = '19anim/fco-hub';

// `source` is the name of the job in SyncRun and SyncLock.
export const JOBS = {
  players: { source: 'player-sync', workflow: 'sync-players.yml', overdueHours: 36 },
  events: { source: 'event-scan', workflow: 'sync-events.yml', overdueHours: 6 },
};

export function describeRun(run, locked) {
  // A run that was killed can never write that it ended, but its lock expires.
  const status = run.status === 'running' && !locked ? 'stopped' : run.status;
  const { source, startedAt, finishedAt, message, errors = [], url = '' } = run;
  return { id: String(run._id ?? ''), source, status, startedAt, finishedAt, message, errors, url };
}

// `runs` are sorted from new to old; `locks` holds the sources that are running now.
export function describeJob(name, runs, now = new Date(), locks = new Set()) {
  const { source, workflow, overdueHours } = JOBS[name];
  const own = runs.filter((run) => run.source === source);
  const lastSuccessAt = own.find((run) => run.status === 'success')?.finishedAt ?? null;
  return {
    name,
    running: locks.has(source),
    latest: own[0] ? describeRun(own[0], locks.has(source)) : null,
    lastSuccessAt,
    overdue: !lastSuccessAt || now - lastSuccessAt > overdueHours * 3600_000,
    workflowUrl: `https://github.com/${REPOSITORY}/actions/workflows/${workflow}`,
  };
}

export const COVERAGE_PIPELINE = [
  { $match: { source: 'fifaaddict-vn' } },
  {
    $group: {
      _id: '$seasonCode',
      cards: { $sum: 1 },
      details: { $sum: { $cond: [{ $gt: ['$lastDetailSyncedAt', null] }, 1, 0] } },
      failed: { $sum: { $cond: [{ $gt: ['$detailFailures', 0] }, 1, 0] } },
      uic: { $sum: { $cond: [{ $gt: ['$uic', ''] }, 1, 0] } },
    },
  },
];

// Seasons that the source dropped are not listed: the season stage hides them after a few runs.
export function describeSeasons(seasons, counts) {
  const bySeason = new Map(counts.map((item) => [item._id, item]));
  const rows = seasons.filter((season) => season.isActive && !season.missedRuns).map((season) => {
    const { cards = 0, details = 0, uic = 0 } = bySeason.get(season.code) || {};
    return {
      code: season.code,
      name: season.shortName || season.value,
      cards,
      details,
      uic,
      scannedAt: season.cardList?.syncedAt ?? null,
      complete: Boolean(season.cardList?.complete),
      hasSprite: Boolean(season.spriteImageUrl),
    };
  });
  const share = (row) => (row.complete && row.cards ? row.details / row.cards : -1);
  const sum = (field) => counts.reduce((total, item) => total + (item[field] || 0), 0);
  return {
    seasons: rows.sort((a, b) => share(a) - share(b) || b.cards - a.cards),
    totals: {
      seasons: rows.length,
      cards: sum('cards'),
      details: sum('details'),
      failed: sum('failed'),
      uic: sum('uic'),
      incompleteSeasons: rows.filter((row) => !row.complete).length,
      withoutSprite: rows.filter((row) => !row.hasSprite).length,
    },
  };
}

const failure = (status, message) => Object.assign(new Error(message), { status });

export async function startWorkflow(name, { token = process.env.GITHUB_ACTIONS_TOKEN, fetch = globalThis.fetch } = {}) {
  if (!Object.hasOwn(JOBS, name)) throw failure(404, `Unknown job: ${name}`);
  if (!token) throw failure(503, 'GITHUB_ACTIONS_TOKEN is not set on the server. Start the job on GitHub instead.');
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/actions/workflows/${JOBS[name].workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'data-ops',
    },
    body: JSON.stringify({ ref: 'master' }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw failure(502, `GitHub refused to start the job (HTTP ${response.status})`);
}
