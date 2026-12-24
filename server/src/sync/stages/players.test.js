import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceUnavailableError } from '../sourceClient.js';
import { planCards, runPlayerStage } from './players.js';

const NOW = new Date('2026-12-24T12:00:00Z');
const hoursAgo = (hours) => new Date(NOW - hours * 3600_000);

const row = (uid, year = '1', extra = {}) => ({
  uid, year, name: uid, year_short: 'X', pos: 'ST', pos1: 'ST', pos1val: 70, attrA: 10, attrB: 70, attrC: 60, skill_level: 3, foot_pref: 'left', foot_left: 5, foot_right: '3', pricekr: '5M', team_name: 'T', ...extra,
});
const card = (uid, extra = {}) => ({
  uid, seasonCode: '1', name: uid, seasonName: 'X', positions: [{ position: 'ST', overall: 70 }], bestPosition: 'ST',
  overall: 70, salary: 10, stamina: 60, skillMoves: 3, preferredFoot: 'left', weakFoot: 3, price: 5e6, priceText: '5M', club: 'T', ...extra,
});
const stored = (uid, extra = {}) => ({
  _id: `id-${uid}`, source: 'fifaaddict-vn', sourceUid: uid, seasonCode: '1', seasonName: 'X', displayNameVi: uid,
  positions: [{ position: 'ST', overall: 70 }], bestPosition: 'ST', overall: 70, salary: 10, skillMoves: 3, preferredFoot: 'left', weakFoot: 3,
  price: 5e6, priceText: '5M', club: 'T', lastDetailSyncedAt: NOW, ...extra,
});
const plan = (cards, storedCards, extra = {}) => planCards({ cards, storedCards, complete: true, now: NOW, ...extra });

test('a new card starts with its list data and the season name and image of its season', () => {
  const { inserts, updates } = plan([card('new')], [stored('gone', { seasonName: '24 LIVE', seasonImg: 'https://x.test/24.png' })]);

  assert.deepEqual(updates, []);
  assert.deepEqual(inserts, [{
    uid: 'new',
    set: {
      displayNameVi: 'new', seasonCode: '1', seasonName: '24 LIVE', seasonImg: 'https://x.test/24.png', searchKey: 'new',
      positions: [{ position: 'ST', overall: 70 }], bestPosition: 'ST', overall: 70, salary: 10, skillMoves: 3, preferredFoot: 'left', weakFoot: 3,
      price: 5e6, priceText: '5M', club: 'T', syncedAt: NOW,
    },
    setOnInsert: { attributes: { stamina: 60 } },
  }]);
});

test('an equal card is not written', () => {
  const result = plan([card('a')], [stored('a')]);
  assert.equal(result.unchanged, 1);
  assert.deepEqual([result.inserts, result.updates, result.missing], [[], [], []]);
});

test('a price change does not ask for new details', () => {
  const { updates } = plan([card('a', { price: 6e6, priceText: '6M' })], [stored('a')]);
  assert.deepEqual(updates, [{ _id: 'id-a', fields: ['price', 'priceText'], set: { price: 6e6, priceText: '6M', syncedAt: NOW }, unset: {} }]);
});

test('a rating change marks the details as stale, but only when there are details', () => {
  const next = card('a', { overall: 71, positions: [{ position: 'ST', overall: 71 }] });
  assert.equal(plan([next], [stored('a')]).updates[0].set.detailStale, true);
  assert.equal('detailStale' in plan([next], [stored('a', { lastDetailSyncedAt: undefined })]).updates[0].set, false);
});

test('a new name also updates the search text', () => {
  const { updates } = plan([card('a', { name: 'Leroy Sané' })], [stored('a', { displayNameVi: 'L. Sané', displayNameEn: 'L. Sane', fullNameVi: 'Leroy Aziz Sané' })]);
  assert.equal(updates[0].set.displayNameVi, 'Leroy Sané');
  assert.equal(updates[0].set.searchKey, 'leroy sane leroy aziz sane');
  assert.deepEqual(updates[0].unset, { displayNameEn: '' });
});

test('a value the source no longer has is removed', () => {
  const { updates } = plan([card('a', { price: null, priceText: '0' })], [stored('a')]);
  assert.deepEqual(updates[0].unset, { price: '', priceText: '' });
});

test('a card is hidden after three full scans without it, and shown again when it returns', () => {
  const missing = (extra, complete = true) => plan([card('a')], [stored('a'), stored('b', extra)], { complete }).missing;
  assert.deepEqual(missing({}), [{ _id: 'id-b', uid: 'b', missedRuns: 1, hide: false }]);
  assert.deepEqual(missing({ missedRuns: 2 }), [{ _id: 'id-b', uid: 'b', missedRuns: 3, hide: true }]);
  assert.deepEqual(missing({ missedRuns: 2 }, false), []);
  assert.deepEqual(missing({ missedRuns: 3, source: 'fifaaddict-vn:hidden' }), []);

  const [back] = plan([card('a')], [stored('a', { missedRuns: 3, source: 'fifaaddict-vn:hidden' })]).updates;
  assert.equal(back.set.source, 'fifaaddict-vn');
  assert.deepEqual(back.unset, { missedRuns: '' });
});

test('a season where most cards lose a field, or most cards vanish, is refused', () => {
  const uids = Array.from({ length: 30 }, (_, index) => `c${index}`);
  const old = uids.map((uid) => stored(uid));
  assert.match(plan(uids.map((uid) => card(uid, { price: null })), old).refused, /30 of 30 cards lost their price/);
  assert.match(plan([card('c0')], old).refused, /1 of 30 stored cards/);
  assert.equal(plan(uids.map((uid) => card(uid)), old).refused, '');
});

function setup({ seasons, rows, storedCards = {} }) {
  const written = [];
  return {
    written,
    now: () => NOW,
    client: {
      listCards: async ({ season }) => {
        if (rows[season] instanceof Error) throw rows[season];
        return rows[season] || [];
      },
    },
    store: {
      readSeasons: async () => seasons.map((season) => ({ value: `s${season.code}`, missedRuns: 0, sortOrder: Number(season.code), ...season })),
      readCards: async (code) => storedCards[code] || [],
      writeSeason: async (code, result) => written.push([code, result.inserts.length, result.updates.length, result.missing.length, result.complete]),
      hideRemovedSeasons: async () => 2,
    },
  };
}

test('the stage writes every season and reports the totals', async () => {
  const context = setup({
    seasons: [{ code: '1' }, { code: '2' }],
    rows: { s1: [row('a'), row('b', '1', { attrB: 71 })], s2: [row('c', '2')] },
    storedCards: { 1: [stored('a'), stored('b'), stored('gone')] },
  });
  const report = await runPlayerStage(context);

  assert.deepEqual(context.written, [['1', 0, 1, 1, true], ['2', 1, 0, 0, true]]);
  assert.deepEqual(report.totals, { seasons: 2, cards: 3, added: 1, changed: 1, unchanged: 1, missing: 1, hidden: 2, rejected: 0 });
  assert.deepEqual(report.changedFields, { overall: 1 });
  assert.deepEqual([report.problems, report.pending], [[], []]);
});

test('a dry run writes nothing but reports the same changes', async () => {
  const context = setup({ seasons: [{ code: '1' }], rows: { s1: [row('a')] } });
  const report = await runPlayerStage({ ...context, dryRun: true });
  assert.deepEqual(context.written, []);
  assert.equal(report.totals.added, 1);
});

test('failed, empty and suspicious seasons are problems and are not written', async () => {
  const uids = Array.from({ length: 30 }, (_, index) => `c${index}`);
  const context = setup({
    seasons: [{ code: '1' }, { code: '2' }, { code: '3' }, { code: '4' }],
    rows: { s1: new Error('boom'), s3: uids.map((uid) => row(uid, '3', { pricekr: 0 })), s4: [row('x', '4'), row('y', '5')] },
    storedCards: { 3: uids.map((uid) => stored(uid, { seasonCode: '3' })) },
  });
  const report = await runPlayerStage(context);

  assert.deepEqual(context.written.map(([code]) => code), ['4']);
  assert.equal(report.totals.rejected, 1);
  const problems = report.problems.join('\n');
  for (const expected of [/s1.*boom/, /s2.*no cards/, /s3.*lost their price/, /s4.*1 rows rejected/]) assert.match(problems, expected);
  assert.deepEqual(report.pending, ['s1', 's2', 's3']);
});

test('rejected rows are never counted as missing cards', async () => {
  const context = setup({ seasons: [{ code: '1' }], rows: { s1: [row('a'), row('b', '1', { attrA: '' })] }, storedCards: { 1: [stored('a'), stored('b')] } });
  assert.equal((await runPlayerStage(context)).totals.missing, 0);
});

test('seasons that were scanned recently are skipped and the oldest go first', async () => {
  const context = setup({
    seasons: [
      { code: '1', cardList: { syncedAt: hoursAgo(1) } }, { code: '2', cardList: { syncedAt: hoursAgo(20) } },
      { code: '3', cardList: { syncedAt: hoursAgo(40) } }, { code: '4' }, { code: '5', missedRuns: 1 },
    ],
    rows: Object.fromEntries(['1', '2', '3', '4', '5'].map((code) => [`s${code}`, [row(`c${code}`, code)]])),
  });
  await runPlayerStage({ ...context, parallel: 1 });
  assert.deepEqual(context.written.map(([code]) => code), ['4', '3', '2']);

  context.written.length = 0;
  await runPlayerStage({ ...context, parallel: 1, onlySeasons: ['s1'] });
  assert.deepEqual(context.written.map(([code]) => code), ['1']);
  await assert.rejects(runPlayerStage({ ...context, onlySeasons: ['nope'] }), /nope/);
});

test('a run out of time leaves the other seasons for the next run', async () => {
  const context = setup({ seasons: [{ code: '1' }, { code: '2' }], rows: { s1: [row('a')], s2: [row('b', '2')] } });
  const report = await runPlayerStage({ ...context, parallel: 1, shouldStop: () => context.written.length > 0 });
  assert.deepEqual(context.written.map(([code]) => code), ['1']);
  assert.deepEqual(report.pending, ['s2']);
  assert.deepEqual(report.problems, []);
});

test('an unavailable source stops the run but keeps the report', async () => {
  const context = setup({ seasons: [{ code: '1' }, { code: '2' }], rows: { s1: [row('a')], s2: new SourceUnavailableError('down') } });
  const report = await runPlayerStage({ ...context, parallel: 1 });
  assert.equal(report.aborted, 'down');
  assert.equal(report.totals.added, 1);
  assert.deepEqual(report.pending, ['s2']);
});

test('a failed write stops the run', async () => {
  const context = setup({ seasons: [{ code: '1' }, { code: '2' }], rows: { s1: [row('a')], s2: [row('b', '2')] } });
  context.store.writeSeason = async () => { throw new Error('lock lost'); };
  const report = await runPlayerStage({ ...context, parallel: 1 });
  assert.equal(report.aborted, 'lock lost');
  assert.deepEqual(report.pending, ['s1', 's2']);
});
