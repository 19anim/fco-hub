import test from 'node:test';
import assert from 'node:assert/strict';
import { describeJob, describeSeasons, startWorkflow } from './syncStatus.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const hoursAgo = (hours) => new Date(NOW - hours * 3600_000);
const run = (status, hours, rest = {}) => ({
  source: 'player-sync', status, startedAt: hoursAgo(hours + 1), finishedAt: status === 'running' ? undefined : hoursAgo(hours), ...rest,
});

test('a job is overdue when its last success is too old', () => {
  const fresh = describeJob('players', [run('success', 35)], NOW);
  assert.equal(fresh.overdue, false);
  assert.deepEqual(fresh.lastSuccessAt, hoursAgo(35));
  assert.equal(describeJob('players', [run('failed', 2), run('success', 37)], NOW).overdue, true);
  assert.equal(describeJob('players', [], NOW).overdue, true);
  assert.equal(describeJob('events', [{ ...run('success', 7), source: 'event-scan' }], NOW).overdue, true);
});

test('a job only sees its own runs', () => {
  const job = describeJob('events', [run('success', 1)], NOW);
  assert.equal(job.latest, null);
  assert.equal(job.lastSuccessAt, null);
});

test('a running job counts as running only while it holds the lock', () => {
  const runs = [run('running', 0)];
  assert.equal(describeJob('players', runs, NOW, new Set(['player-sync'])).running, true);
  const killed = describeJob('players', runs, NOW, new Set());
  assert.equal(killed.running, false);
  assert.equal(killed.latest.status, 'stopped');
});

test('seasons are joined with their card counts, the least complete first', () => {
  const seasons = [
    { code: '1', value: 'a', shortName: 'A', isActive: true, spriteImageUrl: 'x', cardList: { syncedAt: hoursAgo(5), count: 10, complete: true } },
    { code: '2', value: 'b', shortName: 'B', isActive: true, spriteImageUrl: 'x', cardList: { syncedAt: hoursAgo(5), count: 10, complete: true } },
    { code: '3', value: 'c', shortName: 'C', isActive: true, spriteImageUrl: '' },
    { code: '4', value: 'd', shortName: 'D', isActive: false },
    { value: 'gone', isActive: true, missedRuns: 1 }, // the source dropped it; it is hidden after three syncs
  ];
  const counts = [{ _id: '1', cards: 10, details: 10, failed: 0, uic: 9 }, { _id: '2', cards: 10, details: 4, failed: 1, uic: 0 }];
  const result = describeSeasons(seasons, counts);
  assert.deepEqual(result.seasons.map((season) => season.name), ['C', 'B', 'A']);
  assert.deepEqual(result.seasons[1], {
    code: '2', name: 'B', cards: 10, details: 4, uic: 0, scannedAt: hoursAgo(5), complete: true, hasSprite: true,
  });
  assert.deepEqual(result.totals, { seasons: 3, cards: 20, details: 14, failed: 1, uic: 9, incompleteSeasons: 1, withoutSprite: 1 });
});

test('starting a workflow calls GitHub with the token and never returns it', async () => {
  const calls = [];
  const fetch = async (url, options) => { calls.push([url, options]); return { ok: true, status: 204 }; };
  await startWorkflow('events', { token: 'secret', fetch });
  assert.match(calls[0][0], /\/repos\/19anim\/fco-hub\/actions\/workflows\/sync-events\.yml\/dispatches$/);
  assert.equal(calls[0][1].headers.Authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(calls[0][1].body), { ref: 'master' });

  await assert.rejects(startWorkflow('events', { token: 'secret', fetch: async () => ({ ok: false, status: 403 }) }), (error) => {
    assert.equal(error.status, 502);
    assert.match(error.message, /403/);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  await assert.rejects(startWorkflow('events', { token: '', fetch }), { status: 503 });
  await assert.rejects(startWorkflow('../x', { token: 'secret', fetch }), { status: 404 });
  assert.equal(calls.length, 1);
});
