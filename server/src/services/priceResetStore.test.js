import test from 'node:test';
import assert from 'node:assert/strict';
import { createPriceResetStore } from './priceResetStore.js';

const lean = (value) => ({ lean: async () => value, sort: () => ({ lean: async () => value }) });
const ID = 'a'.repeat(24);

function setup({ hidden = false, perCard = false, reports = [], recent = 0, exists = true, now = () => new Date('2026-12-25T19:57:00+07:00') } = {}) {
  const cards = [0, 1, 2, 3].map((index) => ({ _id: `c${index}`, seasonCode: 'S', uic: `u${index}` }));
  const anchors = [[0, 10], [1, 20], [3, 40]].map(([index, minute]) => ({ uic: `u${index}`, minute, source: 'reference' }));
  const calls = { cards: 0, writes: [], reports: [] };
  const store = createPriceResetStore({
    now,
    Card: { find: () => { calls.cards += 1; return lean(cards); }, exists: async () => exists },
    GameId: { find: () => lean(cards.map(({ uic }, index) => ({ _id: uic, playerId: index + 1 }))) },
    Season: {
      findById: (code) => lean(code === 'S' ? { _id: 'S', anchors, hidden, perCard } : null),
      updateOne: async (...args) => { calls.writes.push(args); },
    },
    Report: {
      find: (query) => { calls.reports.push(query); return lean(reports); },
      countDocuments: async () => recent,
      updateOne: async (...args) => { calls.writes.push(args); },
    },
  });
  return { store, calls, cards };
}

test('cards get their window, and a season is calculated once', async () => {
  const { store, calls, cards } = setup();
  const [, , third] = await store.attach(cards);
  assert.deepEqual(third.priceReset, { start: 30, end: 50, kind: 'estimated' });
  await store.attach(cards);
  assert.equal(calls.cards, 1);
  store.forget('S');
  await store.attach(cards);
  assert.equal(calls.cards, 2);
});

test('reports are only used for cards without a window', async () => {
  const reports = [57, 58, 60].map((minute, index) => ({ card: 'x', reporter: `r${index}`, minute }));
  const { store, calls, cards } = setup({ reports });
  const other = { _id: 'x', seasonCode: 'none', uic: 'zz' };
  const rows = await store.attach([cards[0], other]);
  assert.deepEqual(calls.reports[0], { card: { $in: ['x'] } });
  assert.equal(rows[1].priceReset.kind, 'reported');
});

test('a season without order only shows the cards that were read', async () => {
  const { store, cards } = setup({ perCard: true });
  const rows = await store.attach(cards);
  assert.deepEqual(rows.map((card) => card.priceReset?.kind), ['reference', 'reference', undefined, 'reference']);
});

test('a hidden season shows nothing', async () => {
  const { store, cards } = setup({ hidden: true });
  assert.equal((await store.attach(cards)).some((card) => card.priceReset), false);
});

test('players are still shown when the reset times cannot be read', async (t) => {
  t.mock.method(console, 'error', () => {});
  const store = createPriceResetStore({ Season: { findById: () => { throw new Error('down'); } }, Card: { find: () => lean([]) } });
  const cards = [{ _id: 'c', seasonCode: 'S' }];
  assert.equal(await store.attach(cards), cards);
});

// The windows of this season at 20:15 (minute 15): u0 10-30, u1 20-40, u2 30-50, u3 40-60.
function setupAll({ at = '2026-12-25T20:15:00+07:00', season = {}, reports = [] } = {}) {
  const clock = { now: new Date(at) };
  const calls = { seasons: 0, fail: false };
  const card = (number, seasonCode) => ({ _id: `c${number}`, seasonCode, uic: `u${number}`, overall: 100 + number });
  const cards = [card(0, 'S'), card(1, 'S'), card(2, 'S'), card(3, 'S'), card(8, 'none'), { ...card(9, 'S'), uic: '' }];
  const anchors = [[0, 10], [1, 20], [3, 40]].map(([index, minute]) => ({ uic: `u${index}`, minute, source: 'reference' }));
  const store = createPriceResetStore({
    now: () => clock.now,
    Card: {
      find: ({ _id, seasonCode }) => lean(cards.filter((item) => (_id
        ? _id.$in.includes(item._id) && !seasonCode.$nin.includes(item.seasonCode)
        : seasonCode.$in.includes(item.seasonCode)))),
      exists: async () => true,
    },
    GameId: { find: () => lean([0, 1, 2, 3].map((index) => ({ _id: `u${index}`, playerId: index + 1 }))) },
    Season: {
      find: () => {
        calls.seasons += 1;
        if (calls.fail) throw new Error('down');
        return lean([{ _id: 'S', anchors, ...season }, { _id: 'empty', anchors: [] }]);
      },
      updateOne: async () => {},
    },
    Report: { find: () => lean(reports) },
  });
  return { store, calls, clock };
}

test('the soonest cards come first and those without a time are left out', async () => {
  const { store, clock } = setupAll();
  assert.deepEqual(await store.soonest(), ['c0', 'c1', 'c2', 'c3']);
  assert.deepEqual(await store.soonest({ ahead: 0 }), ['c0']);
  assert.deepEqual(await store.soonest({ ahead: 15 }), ['c1', 'c2']); // 20:30: c0 has closed
  assert.deepEqual(await store.soonest({ ahead: 90 }), []);
  assert.deepEqual(await store.soonest({ range: { from: 20, to: 50 } }), ['c1', 'c2']);
  clock.now = new Date('2026-12-25T20:41:00+07:00'); // c1 just closed, c2 closes before c3
  assert.deepEqual(await store.soonest(), ['c2', 'c3', 'c0', 'c1']);
});

test('hidden seasons are left out, and reported cards are included', async () => {
  const reports = [57, 58, 60].map((minute, index) => ({ card: 'c8', reporter: `r${index}`, minute }));
  assert.deepEqual(await setupAll({ season: { hidden: true }, reports }).store.soonest(), ['c8']);
  assert.equal((await setupAll({ reports }).store.soonest()).length, 5);
});

test('all seasons are read once, and old times are used until the new ones are there', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { store, calls, clock } = setupAll();
  await Promise.all([store.soonest(), store.soonest()]);
  assert.equal(calls.seasons, 1);
  clock.now = new Date(clock.now.getTime() + 6 * 60_000);
  calls.fail = true;
  assert.equal((await store.soonest()).length, 4);
  assert.equal(calls.seasons, 2);
  await new Promise(setImmediate);
  calls.fail = false;
  await store.setHidden('S', true); // a change by the admin counts at once
  await store.soonest();
  assert.equal(calls.seasons, 3);
});

test('a failed first read is tried again', async () => {
  const { store, calls } = setupAll();
  calls.fail = true;
  await assert.rejects(store.soonest());
  calls.fail = false;
  assert.equal((await store.soonest()).length, 4);
});

test('a report keeps the first minute of the cycle and never the address', async () => {
  const { store, calls } = setup();
  await store.report(ID, '1.2.3.4');
  const [filter, update, options] = calls.writes[0];
  assert.equal(update.$setOnInsert.minute, 117);
  assert.equal(options.upsert, true);
  assert.equal(JSON.stringify(filter).includes('1.2.3.4'), false);

  await assert.rejects(store.report('nope', 'x'), { status: 400 });
  await assert.rejects(store.report({ $gt: '' }, 'x'), { status: 400 });
  await assert.rejects(setup({ exists: null }).store.report(ID, 'x'), { status: 404 });
  await assert.rejects(setup({ recent: 30 }).store.report(ID, 'x'), { status: 429 });
});

test('an anchor of the admin replaces the old one', async () => {
  const { store, calls } = setup();
  await store.setAnchor('S', 'u1', 25);
  assert.deepEqual(calls.writes[0][1], { $pull: { anchors: { uic: 'u1' } } });
  assert.equal(calls.writes[1][1].$push.anchors.source, 'admin');
  await store.setAnchor('S', 'u1', null);
  assert.equal(calls.writes.length, 3);
  for (const minute of [undefined, '5', 1.5, -1, 120]) await assert.rejects(store.setAnchor('S', 'u1', minute), { status: 400 });
  await assert.rejects(setup({ exists: null }).store.setAnchor('S', 'other', 5), { status: 404 });
});
