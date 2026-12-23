import test from 'node:test';
import assert from 'node:assert/strict';
import { runDryRun } from './dryRun.js';
import { loadSeasons } from './seasonSource.js';
import { SourceUnavailableError } from './sourceClient.js';

const PNG = Buffer.alloc(24);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(PNG);
PNG.writeUInt32BE(540, 16);
PNG.writeUInt32BE(288, 20);

const option = (value, code, servers = 'vn kr') =>
  `<label server="${servers}" title="[ ${value.toUpperCase()} ] ${value}"><input name="season" value="${value}"><img class="badgedss y${code}"></label>`;
const css = (codes, name = 'badgedss') =>
  `.${name}{background-image:url(/sheet.png)}${codes.map((code) => `.${name}.y${code}{background-position:0 0;background-size:1800% 1200%}`).join('')}`;
const cardRow = (uid, year, extra = {}) => ({ uid, year, name: uid, year_short: 'X', pos: 'ST', pos1: 'ST', pos1val: 70, attrA: 10, attrB: 70, attrC: 60, skill_level: 3, pricekr: '5', team_name: 'T', ...extra });
const dbCard = (sourceUid, seasonCode, extra = {}) => ({ sourceUid, seasonCode, displayNameVi: sourceUid, overall: 70, salary: 10, skillMoves: 3, price: 5, club: 'T', positions: [{ position: 'ST', overall: 70 }], ...extra });

function fakeClient({ options, cards = {}, pageCss = css([1, 2, 3]), fallbackCss = '', image = PNG }) {
  const fetched = [];
  return {
    fetched,
    fetchText: async (path) => {
      fetched.push(path);
      if (path.startsWith('/fo4db')) return `<link rel="stylesheet" href="/lib.css"><link rel="stylesheet" href="/app.css">${options}`;
      if (path.endsWith('/app.css')) return pageCss;
      if (path.endsWith('badged.css')) return fallbackCss;
      return 'a{}';
    },
    fetchImage: async () => image,
    listCards: async ({ season }) => {
      if (cards[season] instanceof Error) throw cards[season];
      return cards[season] || [];
    },
    stats: () => ({ requests: 1, retries: 0, throttled: false }),
  };
}

test('loadSeasons keeps only VN seasons and finds the sprite CSS linked in the page', async () => {
  const client = fakeClient({ options: option('one', 1) + option('two', 2, 'kr cn') });
  const result = await loadSeasons(client);
  assert.deepEqual(result.seasons.map((item) => item.value), ['one']);
  assert.equal(result.sheet.imageUrl, 'https://fifaaddict.com/sheet.png');
  assert.deepEqual(result.imageSize, { width: 540, height: 288 });
  assert.deepEqual(result.errors, []);
});

test('loadSeasons uses the second CSS source when the page CSS lacks a season', async () => {
  const client = fakeClient({ options: option('one', 1) + option('new', 9), pageCss: css([1]), fallbackCss: css([1, 9], 'badged') });
  const result = await loadSeasons(client);
  assert.deepEqual(result.errors, []);
  assert.ok(result.sheet.positions.has('9'));
});

test('loadSeasons reports sprite problems when no source covers every season', async () => {
  const result = await loadSeasons(fakeClient({ options: option('one', 1) + option('new', 9), pageCss: css([1]) }));
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /9/);
});

test('the report counts new, changed, unchanged and missing cards', async () => {
  const client = fakeClient({
    options: option('one', 1) + option('two', 2),
    cards: { one: [cardRow('a', '1'), cardRow('b', '1', { attrB: 71 })], two: [cardRow('c', '2')] },
  });
  const report = await runDryRun({
    client,
    storedSeasons: [],
    storedCards: [dbCard('a', '1'), dbCard('b', '1'), dbCard('gone', '1'), dbCard('old', '77')],
  });

  assert.deepEqual(report.totals, {
    seasons: 2, cards: 3, added: 1, changed: 1, unchanged: 1, missing: 1, inRemovedSeasons: 1, notChecked: 0, rejected: 0,
  });
  assert.deepEqual(report.changedFields, { overall: 1 });
  assert.equal(report.perSeason[0].season, 'one');
  assert.deepEqual(report.problems, []);
});

test('a season that fails is a problem and its stored cards are not called missing', async () => {
  const client = fakeClient({ options: option('one', 1) + option('two', 2), cards: { one: new Error('boom'), two: [cardRow('c', '2')] } });
  const report = await runDryRun({ client, storedSeasons: [], storedCards: [dbCard('a', '1')] });
  assert.equal(report.totals.missing, 0);
  assert.equal(report.totals.notChecked, 1);
  assert.equal(report.totals.cards, 1);
  assert.match(report.problems[0], /one.*boom/);
});

test('an empty season and rejected rows are problems', async () => {
  const client = fakeClient({ options: option('one', 1) + option('two', 2), cards: { two: [cardRow('c', '2'), cardRow('d', '3')] } });
  const report = await runDryRun({ client, storedSeasons: [], storedCards: [dbCard('a', '1')] });
  assert.equal(report.totals.rejected, 1);
  assert.equal(report.totals.missing, 0);
  assert.equal(report.totals.notChecked, 1);
  assert.match(report.problems.join('\n'), /one.*no cards/);
  assert.match(report.problems.join('\n'), /two.*rejected/);
});

test('the run stops when the source is unavailable', async () => {
  const client = fakeClient({ options: option('one', 1), cards: { one: new SourceUnavailableError('down') } });
  await assert.rejects(runDryRun({ client, storedSeasons: [], storedCards: [] }), { name: 'SourceUnavailableError' });
});

test('an invalid season list stops the run before any card is requested', async () => {
  const client = fakeClient({ options: option('one', 1) });
  const storedSeasons = Array.from({ length: 10 }, (_, index) => ({ value: `s${index}`, className: `badgedss y${index}`, isActive: true }));
  await assert.rejects(runDryRun({ client, storedSeasons, storedCards: [] }), /Only 1 seasons/);
});

test('only the requested seasons are scanned', async () => {
  const client = fakeClient({ options: option('one', 1) + option('two', 2), cards: { two: [cardRow('c', '2')] } });
  const report = await runDryRun({ client, storedSeasons: [], storedCards: [dbCard('a', '1')], onlySeasons: ['two'] });
  assert.equal(report.totals.seasons, 1);
  assert.equal(report.totals.missing, 0);
  assert.equal(report.totals.notChecked, 1);
  await assert.rejects(runDryRun({ client, storedSeasons: [], storedCards: [], onlySeasons: ['nope'] }), /nope/);
});
