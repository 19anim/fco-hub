import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceUnavailableError } from '../sourceClient.js';
import { ovrRanges, runUicStage } from './uic.js';

const inside = (value, [low, high]) => value >= low && value <= high;

// `source` holds the cards of the search page, `cards` the stored ones: { sourceUid, seasonCode, overall, uic }.
function setup({ source = [], cards = [], fail = () => {} }) {
  const searches = [];
  const writes = [];
  return {
    searches,
    writes,
    client: {
      async searchCards({ season, ovr }) {
        searches.push([season, ...ovr]);
        fail(season);
        return source.filter((card) => card.season === season && inside(card.ovr, ovr))
          .map(({ uid, uic, ovr: attrB }) => ({ uid, uic, attrB }))
          .sort((a, b) => b.attrB - a.attrB)
          .slice(0, 99);
      },
    },
    store: {
      readTargets: async (all) => cards.filter((card) => all || !card.uic).map(({ seasonCode, overall }) => ({ seasonCode, overall })),
      readCards: async (code) => cards.filter((card) => card.seasonCode === code).map((card) => ({ _id: `id-${card.sourceUid}`, ...card })),
      writeUics: async (items) => { writes.push(...items); },
    },
  };
}

const card = (sourceUid, overall, uic, seasonCode = '100') => ({ sourceUid, overall, uic, seasonCode });
const found = (uid, ovr, uic, season = '100') => ({ uid, ovr, uic, season });

test('ranges cover every OVR that is asked for and nothing far away from it', () => {
  assert.deepEqual(ovrRanges([71, 70, 71, 90]), [[70, 71], [90, 90]]);
  assert.deepEqual(ovrRanges([70, 72, 75]), [[70, 75]]);
  assert.deepEqual(ovrRanges([]), []);
});

test('only the seasons and the OVRs with a card without UIC are read', async () => {
  const { client, store, searches, writes } = setup({
    source: [found('a', 100, 'pele'), found('b', 110, 'cruyff'), found('c', 90, 'messi', '200')],
    cards: [card('a', 100), card('b', 110, 'cruyff'), card('c', 90, 'messi', '200')],
  });
  const { totals } = await runUicStage({ client, store });
  assert.deepEqual(searches, [['100', 100, 100]]);
  assert.deepEqual(writes, [{ _id: 'id-a', uic: 'pele' }]);
  assert.deepEqual(totals, { missing: 1, saved: 1, corrected: 0, left: 0 });
});

test('a wrong UIC is corrected, a card that the search does not know stays in the queue', async () => {
  const { client, store, writes } = setup({
    source: [found('a', 100, 'pele'), found('other', 100, 'x')],
    cards: [card('a', 100, 'wrong'), card('b', 100)],
  });
  const { totals } = await runUicStage({ client, store });
  assert.deepEqual(writes, [{ _id: 'id-a', uic: 'pele' }]);
  assert.deepEqual(totals, { missing: 1, saved: 0, corrected: 1, left: 1 });
});

test('all cards can be checked, also those with a UIC', async () => {
  const { client, store, searches, writes } = setup({
    source: [found('a', 100, 'pele'), found('b', 101, 'cruyff')],
    cards: [card('a', 100, 'pele'), card('b', 101, 'wrong')],
  });
  const { totals } = await runUicStage({ client, store, all: true });
  assert.deepEqual(searches, [['100', 100, 101]]);
  assert.deepEqual(writes, [{ _id: 'id-b', uic: 'cruyff' }]);
  assert.deepEqual(totals, { missing: 0, saved: 0, corrected: 1, left: 0 });
});

test('a season in which most stored UICs differ is not written', async () => {
  const source = Array.from({ length: 30 }, (_, index) => found(`c${index}`, 100, `new${index}`));
  const cards = source.map(({ uid }, index) => card(uid, 100, index ? `old${index}` : ''));
  const { client, store, writes } = setup({ source, cards });
  const { problems, totals } = await runUicStage({ client, store });
  assert.deepEqual(writes, []);
  assert.equal(totals.left, 1);
  assert.match(problems[0], /Season 100: UICs not written, 29 of 29 stored ones differ/);
});

test('more cards than one page holds are found by narrowing', async () => {
  const source = Array.from({ length: 400 }, (_, index) => found(`c${index}`, 60 + (index % 20), `u${index}`));
  const { client, store, writes } = setup({ source, cards: source.map(({ uid, ovr }) => card(uid, ovr)) });
  const { totals } = await runUicStage({ client, store });
  assert.equal(writes.length, 400);
  assert.equal(totals.left, 0);
});

test('a dry run writes nothing', async () => {
  const { client, store, writes } = setup({ source: [found('a', 100, 'pele')], cards: [card('a', 100)] });
  const { totals } = await runUicStage({ client, store, dryRun: true });
  assert.equal(totals.saved, 1);
  assert.deepEqual(writes, []);
});

test('one bad season does not stop the others, an unavailable source does', async () => {
  const data = {
    source: [found('a', 100, 'pele'), found('c', 90, 'messi', '200')],
    cards: [card('a', 100), card('c', 90, '', '200')],
  };
  const bad = setup({ ...data, fail: (season) => { if (season === '100') throw new Error('odd answer'); } });
  const report = await runUicStage(bad);
  assert.deepEqual(report.problems, ['Season 100: odd answer']);
  assert.deepEqual(bad.writes, [{ _id: 'id-c', uic: 'messi' }]);
  assert.equal(report.totals.left, 1);

  const down = setup({ ...data, fail: () => { throw new SourceUnavailableError('down'); } });
  const stopped = await runUicStage({ ...down, parallel: 1 });
  assert.equal(stopped.aborted, 'down');
  assert.equal(down.searches.length, 1);
  assert.equal(stopped.totals.left, 2);
});

test('a failed write stops the stage', async () => {
  const { client, store } = setup({ source: [found('a', 100, 'pele')], cards: [card('a', 100)] });
  store.writeUics = async () => { throw new Error('lock lost'); };
  const { aborted, totals } = await runUicStage({ client, store });
  assert.equal(aborted, 'lock lost');
  assert.deepEqual([totals.saved, totals.left], [0, 1]);
});

test('nothing new starts when the time is up', async () => {
  const { client, store, searches } = setup({ source: [], cards: [card('a', 100)] });
  const { totals } = await runUicStage({ client, store, shouldStop: () => true });
  assert.deepEqual(searches, []);
  assert.equal(totals.left, 1);
});
