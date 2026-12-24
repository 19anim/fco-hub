import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRIBUTE_DEFS } from '../../services/cardFormat.js';
import { SourceUnavailableError } from '../sourceClient.js';
import { buildDetailQueue, runDetailStage } from './details.js';

const NOW = new Date('2026-12-24T10:00:00Z');
const daysAgo = (days) => new Date(NOW - days * 86_400_000);
const row = (uid, extra = {}) => ({ _id: `id-${uid}`, sourceUid: uid, displayNameVi: uid, ...extra });
const many = (count, extra) => Array.from({ length: count }, (_, index) => row(`c${index}`, extra));
const uids = (items) => items.map((item) => item.sourceUid);

const detail = (uid, { db = {}, ...rest } = {}) => ({
  attr: Object.fromEntries(ATTRIBUTE_DEFS.map(({ key }) => [key, { value: 70 }])),
  db: {
    uid, name: uid, height: 180, nation_name: 'Spain', reputation: 'Legendary', workrate_att: 'mid', league_name: 'La Liga',
    postlist: { 1: { name: 'st', text: 'ST', value: 70 } }, clubcareer: { 1: { teamname: 'Ajax' } }, ...db,
  },
  ...rest,
});

test('changed cards go first, then the best new cards, then the oldest details', () => {
  const queue = buildDetailQueue([
    row('fresh', { lastDetailSyncedAt: daysAgo(5) }),
    row('old', { lastDetailSyncedAt: daysAgo(40) }),
    row('older', { lastDetailSyncedAt: daysAgo(90) }),
    row('low', { overall: 60 }),
    row('high', { overall: 120 }),
    row('stale', { lastDetailSyncedAt: daysAgo(1), detailStale: true }),
  ], NOW);
  assert.deepEqual(uids(queue.cards), ['stale', 'high', 'low', 'older', 'old']);
  assert.deepEqual(queue.counts, { changed: 1, missing: 2, refresh: 2, waiting: 0 });
});

test('a card that failed waits until its retry time', () => {
  const queue = buildDetailQueue([row('later', { detailRetryAt: daysAgo(-1) }), row('again', { detailRetryAt: daysAgo(1) })], NOW);
  assert.deepEqual(uids(queue.cards), ['again']);
  assert.equal(queue.counts.waiting, 1);
});

test('only a limited number of old details is refreshed per run', () => {
  assert.equal(buildDetailQueue(many(3100, { lastDetailSyncedAt: daysAgo(40) }), NOW).cards.length, 3000);
  assert.equal(buildDetailQueue(many(3100, { lastDetailSyncedAt: daysAgo(40) }), NOW, 3050).cards.length, 3050);
});

async function run(rows, reply, options = {}) {
  const batches = [];
  const fetched = [];
  const report = await runDetailStage({
    client: {
      fetchCard: async (uid) => {
        fetched.push(uid);
        const answer = reply(uid);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    store: { readQueue: async () => rows, writeDetails: async (saved, failed) => { batches.push({ saved, failed }); } },
    now: () => NOW,
    ...options,
  });
  return { report, batches, fetched };
}

test('details are written in batches', async () => {
  const { report, batches } = await run(many(120), (uid) => detail(uid));
  assert.deepEqual(batches.map((batch) => batch.saved.length), [50, 50, 20]);
  assert.equal(batches[0].saved[0]._id, 'id-c0');
  assert.equal(batches[0].saved[0].payload.nation, 'Spain');
  assert.deepEqual(report.totals, { queued: 120, saved: 120, failed: 0, left: 0 });
});

test('a failed card is tried again later, each time after a longer wait', async () => {
  const rows = [row('ok'), row('new'), row('often', { detailFailures: 3 }), row('always', { detailFailures: 40 })];
  const { report, batches } = await run(rows, (uid) => (uid === 'ok' ? detail(uid) : new Error('HTTP 401')));
  assert.deepEqual(new Map(batches[0].failed.map((item) => [item._id, item])), new Map([
    { _id: 'id-new', detailFailures: 1, detailRetryAt: daysAgo(-1) },
    { _id: 'id-often', detailFailures: 4, detailRetryAt: daysAgo(-8) },
    { _id: 'id-always', detailFailures: 41, detailRetryAt: daysAgo(-30) },
  ].map((item) => [item._id, item])));
  assert.equal(report.totals.failed, 3);
  assert.ok(report.failures.some((item) => item.uid === 'new' && item.reason === 'HTTP 401'));
  assert.equal(report.aborted, '');
});

test('a batch that mostly fails stops the run and is not written', async () => {
  const { report, batches, fetched } = await run(many(200), () => new Error('no attributes'));
  assert.match(report.aborted, /50 of 50 details could not be read \(no attributes\)/);
  assert.equal(batches.length, 0);
  assert.equal(fetched.length, 50);
  assert.equal(report.totals.left, 200);
});

test('a batch where a basic field is gone stops the run', async () => {
  const { report, batches } = await run(many(50), (uid) => detail(uid, { db: { nation_name: '' } }));
  assert.match(report.aborted, /50 of 50 details have no nation/);
  assert.equal(batches.length, 0);
});

test('a batch that would erase most traits or club careers stops the run', async () => {
  const known = { lastDetailSyncedAt: daysAgo(40), hiddenTraits: ['A'], clubCareer: [{ team: 'Ajax' }] };
  const { report } = await run(many(50, known), (uid) => detail(uid));
  assert.match(report.aborted, /50 of 50 cards would lose their hiddenTraits/);
  const fine = await run(many(50, { ...known, hiddenTraits: undefined }), (uid) => detail(uid));
  assert.equal(fine.report.aborted, '');
});

test('an unavailable source or a failed write stops the run', async () => {
  const down = await run(many(60), () => new SourceUnavailableError('down'));
  assert.equal(down.report.aborted, 'down');
  assert.equal(down.batches.length, 0);

  const store = { readQueue: async () => many(60), writeDetails: async () => { throw new Error('lock lost'); } };
  const failed = await run([], (uid) => detail(uid), { store });
  assert.equal(failed.report.aborted, 'lock lost');
  assert.equal(failed.report.totals.saved, 0);
});

test('a run out of time leaves the rest for the next run', async () => {
  let batches = 0;
  const { report } = await run(many(120), (uid) => detail(uid), { shouldStop: () => batches > 0, onBatch: () => { batches += 1; } });
  assert.deepEqual(report.totals, { queued: 120, saved: 50, failed: 0, left: 70 });
});

test('a dry run reads one batch and writes nothing', async () => {
  const { report, batches, fetched } = await run(many(120), (uid) => detail(uid), { dryRun: true });
  assert.equal(batches.length, 0);
  assert.equal(fetched.length, 50);
  assert.equal(report.totals.queued, 120);
});
