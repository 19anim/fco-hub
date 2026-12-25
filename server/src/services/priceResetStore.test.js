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
