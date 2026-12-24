import test from 'node:test';
import assert from 'node:assert/strict';
import { planSeasons, runSeasonStage } from './seasons.js';

const season = (code, extra = {}) => ({
  value: `s${code}`, code: String(code), shortName: `S${code}`, name: `Season ${code}`, title: `[ S${code} ] Season ${code}`, servers: ['vn'], sortOrder: code, ...extra,
});
const sprite = (codes, extra = {}) => ({
  sourceUrl: 'https://fifaaddict.com/a.png', imageUrl: 'https://cdn.test/a.png', hash: 'h1',
  positions: new Map(codes.map((code) => [String(code), { position: `${code}% 0`, size: '1800% 1200%' }])), ...extra,
});
const legacy = (code, extra = {}) => ({
  _id: `id${code}`, value: `s${code}`, title: `[ S${code} ] Season ${code}`, className: `badgedss y${code}`, isActive: true, servers: ['vn'], sortOrder: code,
  spriteUrl: 'https://fifaaddict.com/old.png', backgroundPosition: '9% 9%', backgroundSize: '1800% 1100%', width: 30, height: 24, ...extra,
});
const applied = (plan, id) => ({ _id: id, ...plan.updates[0].set });

test('a new season gets its names, order and sprite in one update', () => {
  const plan = planSeasons({ seasons: [season(881)], sprite: sprite([881]), storedSeasons: [] });
  assert.deepEqual(plan.updates, [{
    _id: null,
    code: '881',
    set: {
      code: '881', value: 's881', shortName: 'S881', name: 'Season 881', title: '[ S881 ] Season 881', servers: ['vn'], sortOrder: 881,
      className: 'badgedss y881', isActive: true, missedRuns: 0,
      spriteUrl: 'https://fifaaddict.com/a.png', spriteImageSource: 'https://fifaaddict.com/a.png', spriteImageUrl: 'https://cdn.test/a.png', spriteHash: 'h1',
      backgroundPosition: '881% 0', backgroundSize: '1800% 1200%', width: 30, height: 24,
    },
  }]);
});

test('a season stored by the old job is found by its class name', () => {
  const plan = planSeasons({ seasons: [season(5)], sprite: sprite([5]), storedSeasons: [legacy(5)] });
  assert.equal(plan.updates[0]._id, 'id5');
});

test('nothing is written when nothing changed', () => {
  const first = planSeasons({ seasons: [season(5)], sprite: sprite([5]), storedSeasons: [] });
  const again = planSeasons({ seasons: [season(5)], sprite: sprite([5]), storedSeasons: [applied(first, 'x')] });
  assert.deepEqual(again, { release: [], updates: [], missed: [] });
});

test('without a usable sprite the stored sprite stays untouched', () => {
  const plan = planSeasons({ seasons: [season(5)], sprite: null, storedSeasons: [legacy(5)] });
  assert.ok(!Object.keys(plan.updates[0].set).some((key) => /sprite|background|width|height/.test(key)));
});

test('a missing season is hidden only after three runs and returns at once', () => {
  const missed = (missedRuns) => planSeasons({ seasons: [], sprite: null, storedSeasons: [legacy(5, { missedRuns })] }).missed;
  assert.deepEqual(missed(undefined), [{ _id: 'id5', code: '5', set: { missedRuns: 1, isActive: true } }]);
  assert.deepEqual(missed(2), [{ _id: 'id5', code: '5', set: { missedRuns: 3, isActive: false } }]);
  assert.deepEqual(planSeasons({ seasons: [], sprite: null, storedSeasons: [legacy(5, { isActive: false })] }).missed, []);

  const back = planSeasons({ seasons: [season(5)], sprite: null, storedSeasons: [legacy(5, { isActive: false, missedRuns: 3 })] });
  assert.equal(back.updates[0].set.isActive, true);
  assert.equal(back.updates[0].set.missedRuns, 0);
});

test('a filter value taken over by another season is released first', () => {
  const plan = planSeasons({ seasons: [season(7, { value: 's5' })], sprite: null, storedSeasons: [legacy(5)] });
  assert.deepEqual(plan.release, [{ _id: 'id5', value: 's5:5' }]);
  assert.equal(plan.updates[0]._id, null);
  assert.equal(plan.updates[0].set.value, 's5');
});

test('two seasons that swap their values are both released first', () => {
  const plan = planSeasons({ seasons: [season(1, { value: 's2' }), season(2, { value: 's1' })], sprite: null, storedSeasons: [legacy(1), legacy(2)] });
  assert.equal(plan.release.length, 2);
  assert.deepEqual(plan.updates.map((item) => item.set.value), ['s2', 's1']);
});

const PNG = (width = 540, height = 288, tail = 'a') => {
  const png = Buffer.alloc(24 + tail.length);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  png.write(tail, 24);
  return png;
};

function setup({ codes = [5], stored = [], assets = {}, backgrounds = {}, css } = {}) {
  const log = [];
  const html = `<link rel="stylesheet" href="/app.css">${codes.map((code) => `<label server="vn" title="[ S${code} ] Season ${code}"><input name="season" value="s${code}"><i class="y${code}"></i></label>`).join('')}`;
  const sheet = css ?? `.badgedss{background-image:url(/sheet.png)}${codes.map((code) => `.badgedss.y${code}{background-position:0 0;background-size:1800% 1200%}`).join('')}`;
  const client = {
    fetchText: async (path) => (path.startsWith('/fo4db') ? html : path.endsWith('app.css') ? sheet : ''),
    fetchImage: async () => PNG(),
    fetchImageIfChanged: async (path, etag) => {
      const code = path.match(/c(\d+)\.png/)[1];
      log.push(['fetch', code, etag]);
      const image = backgrounds[code] ?? { etag: 'e1', buffer: PNG(210, 336) };
      if (image instanceof Error) throw image;
      return image.etag === etag ? { changed: false } : { changed: true, ...image };
    },
  };
  const store = {
    readSeasons: async () => stored,
    readBackgroundAssets: async () => new Map(Object.entries(assets)),
    writeSeasons: async (plan) => log.push(['seasons', plan]),
    uploadSprite: async (buffer, hash) => { log.push(['sprite', hash]); return `https://cdn.test/${hash}.png`; },
    createBackground: async (code) => log.push(['create', code]),
    replaceBackground: async (code) => log.push(['replace', code]),
    saveBackgroundState: async (code, state) => log.push(['state', code, state.etag]),
  };
  const names = (name) => log.filter((entry) => entry[0] === name);
  return { client, store, log, names };
}

test('the stage uploads the sprite before it writes seasons that use it', async () => {
  const { client, store, log } = setup();
  const report = await runSeasonStage({ client, store });
  const order = log.map((entry) => entry[0]);
  assert.ok(order.indexOf('sprite') < order.indexOf('seasons'));
  const { set } = log.find((entry) => entry[0] === 'seasons')[1].updates[0];
  assert.match(set.spriteImageUrl, /^https:\/\/cdn\.test\/[0-9a-f]+\.png$/);
  assert.deepEqual(report.problems, []);
  assert.equal(report.spriteUploaded, true);
});

test('an unchanged sprite is not uploaded again', async () => {
  const first = setup();
  await runSeasonStage(first);
  const set = first.names('seasons')[0][1].updates[0].set;
  const second = setup({ stored: [{ _id: 'x', ...set }] });
  const report = await runSeasonStage(second);
  assert.equal(second.names('sprite').length, 0);
  assert.equal(report.spriteUploaded, false);
  assert.equal(report.updated.length, 0);
});

test('a broken sprite keeps the old one and is reported, seasons still update', async () => {
  const context = setup({ codes: [5, 6], css: '.none{}', stored: [legacy(5)] });
  const report = await runSeasonStage(context);
  assert.equal(context.names('sprite').length, 0);
  assert.equal(report.problems.length, 1);
  assert.deepEqual(report.added, ['s6']);
});

test('an unusable season list stops the stage before anything is written', async () => {
  const context = setup({ codes: [], stored: [legacy(5)] });
  await assert.rejects(runSeasonStage(context), /no seasons/);
  assert.deepEqual(context.log, []);
});

const backgroundCase = async (options) => {
  const context = setup(options);
  const report = await runSeasonStage(context);
  return { context, report, actions: context.log.filter((entry) => ['create', 'replace'].includes(entry[0])).map((entry) => entry.slice(0, 2).join(' ')) };
};
const size = PNG(210, 336).length;

test('a season without a background gets one', async () => {
  const { actions, report, context } = await backgroundCase();
  assert.deepEqual(actions, ['create 5']);
  assert.deepEqual(report.backgrounds, { created: ['5'], replaced: [], kept: [] });
  assert.equal(context.names('state')[0][2], 'e1');
});

test('a migrated background is kept when it equals the source and replaced when it does not', async () => {
  assert.deepEqual((await backgroundCase({ assets: { 5: { source: 'migration', bytes: size } } })).actions, []);
  assert.deepEqual((await backgroundCase({ assets: { 5: { source: 'migration', bytes: 1 } } })).actions, ['replace 5']);
});

test('a background chosen by an admin is never replaced', async () => {
  const { actions, report } = await backgroundCase({
    stored: [legacy(5, { cardBackground: { etag: 'old', hash: 'old' } })], assets: { 5: { source: 'admin', bytes: 1 } },
  });
  assert.deepEqual(actions, []);
  assert.deepEqual(report.backgrounds.kept, ['5']);
});

test('the stored etag avoids a download, and a new image replaces the old one', async () => {
  const stored = [legacy(5, { cardBackground: { etag: 'e1', hash: 'x' } })];
  const assets = { 5: { source: 'sync', bytes: size } };
  const unchanged = await backgroundCase({ stored, assets });
  assert.deepEqual(unchanged.context.names('fetch')[0], ['fetch', '5', 'e1']);
  assert.deepEqual(unchanged.actions, []);

  const changed = await backgroundCase({ stored, assets, backgrounds: { 5: { etag: 'e2', buffer: PNG(210, 336, 'b') } } });
  assert.deepEqual(changed.actions, ['replace 5']);
});

test('the etag is not used when our copy is gone', async () => {
  const { actions } = await backgroundCase({ stored: [legacy(5, { cardBackground: { etag: 'e1', hash: 'x' } })] });
  assert.deepEqual(actions, ['create 5']);
});

test('seasons that share the background of another season are skipped', async () => {
  const { context } = await backgroundCase({ codes: [210, 215, 865] });
  assert.deepEqual(context.names('fetch').map((entry) => entry[1]), ['865']);
});

test('one bad background is reported and does not stop the others', async () => {
  const { actions, report } = await backgroundCase({
    codes: [5, 6, 7], backgrounds: { 5: new Error('HTTP 404'), 6: { etag: 'e', buffer: Buffer.from('<html>') } },
  });
  assert.deepEqual(actions, ['create 7']);
  assert.equal(report.problems.length, 2);
});

test('a dry run reports the same work without writing or uploading', async () => {
  const context = setup();
  const report = await runSeasonStage({ ...context, dryRun: true });
  assert.deepEqual(report.added, ['s5']);
  assert.deepEqual(report.backgrounds.created, ['5']);
  assert.equal(report.spriteUploaded, true);
  assert.deepEqual(context.log.filter((entry) => entry[0] !== 'fetch'), []);
});
