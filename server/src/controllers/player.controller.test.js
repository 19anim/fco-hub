import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import FifaAddictTrait from '../models/FifaAddictTrait.js';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import { priceResets } from '../services/priceResetStore.js';
import { buildEnrichmentSearchQuery, findCardPage, findCardsOfPlayer, findSoonestPage, getPlayers } from './player.controller.js';

test('careerClub filter targets club career teams only', () => {
  assert.deepEqual(
    buildEnrichmentSearchQuery('', '', { careerClub: 'Manchester United' }),
    {
      source: 'fifaaddict-vn',
      'clubCareer.team': { $regex: 'Manchester United', $options: 'i' },
    }
  );
});

test('careerClub filter does not constrain current league', () => {
  assert.deepEqual(
    buildEnrichmentSearchQuery('', '', { league: 'Spain La Liga', careerClub: 'Real Madrid' }),
    {
      source: 'fifaaddict-vn',
      'clubCareer.team': { $regex: 'Real Madrid', $options: 'i' },
    }
  );
});

test('ignores one-character player search text', () => {
  assert.deepEqual(
    buildEnrichmentSearchQuery(' m ', '', {}),
    { source: 'fifaaddict-vn' }
  );
});

test('escapes player search regex metacharacters', () => {
  assert.deepEqual(
    buildEnrichmentSearchQuery('Ronaldo.*', '', {}),
    {
      source: 'fifaaddict-vn',
      $and: [{ searchKey: { $regex: 'ronaldo\\.\\*', $options: 'i' } }],
    }
  );
});

test('height and weight filters use the stored field names', () => {
  assert.deepEqual(
    buildEnrichmentSearchQuery('', '', { minHeight: '190', maxWeight: '80' }),
    { source: 'fifaaddict-vn', heightCm: { $gte: 190 }, weightKg: { $lte: 80 } }
  );
});

test('findCardPage sorts small documents and keeps the order of the page', async () => {
  let pipeline;
  const Card = {
    aggregate: async (stages) => { pipeline = stages; return [{ _id: 'b' }, { _id: 'gone' }, { _id: 'a' }]; },
    find: () => ({ lean: async () => [{ _id: 'a', name: 'A' }, { _id: 'b', name: 'B' }] }),
  };
  const cards = await findCardPage(Card, { query: { source: 'x' }, sort: { price: -1 }, skip: 24, limit: 12 });

  assert.deepEqual(cards.map((card) => card.name), ['B', 'A']);
  assert.deepEqual(pipeline, [
    { $match: { source: 'x' } }, { $project: { price: 1 } }, { $sort: { price: -1, _id: 1 } }, { $skip: 24 }, { $limit: 12 }, { $project: { _id: 1 } },
  ]);
});

function fakeCards(rows) {
  const queries = [];
  const chain = { sort: () => chain, limit: () => chain, lean: async () => rows };
  return { queries, find: (query) => { queries.push(query); return chain; } };
}

test('the cards of a player are found by UIC, whatever birth date they have', async () => {
  const rows = [{ birthDateText: '23.3.1991' }, { birthDateText: '29.3.1991' }];
  const Card = fakeCards(rows);
  assert.deepEqual(await findCardsOfPlayer(Card, { uic: 'ooevjx', displayNameVi: 'F. Borini', birthDateText: '23.3.1991' }), rows);
  assert.deepEqual(Card.queries, [{ source: 'fifaaddict-vn', uic: 'ooevjx' }]);
});

test('without a UIC, name and birth date decide', async () => {
  const roy = { birthDateText: '10.8.1971' };
  const robbie = { birthDateText: '8.7.1980' };
  const unknown = {};
  const Card = fakeCards([roy, robbie, unknown]);
  assert.deepEqual(await findCardsOfPlayer(Card, { displayNameVi: 'R. Keane', birthDateText: '10.8.1971' }), [roy, unknown]);
  assert.deepEqual(await findCardsOfPlayer(Card, { displayNameVi: 'R. Keane' }), [roy, robbie, unknown]);
  assert.equal(String(Card.queries[0].displayNameVi), '/^R\\. Keane$/i');
});

const cardId = (number) => number.toString(16).padStart(24, '0');

async function requestPlayers(t, query) {
  const matches = [];
  t.mock.method(PlayerEnrichment, 'aggregate', async (stages) => { matches.push(stages[0].$match); return []; });
  t.mock.method(PlayerEnrichment, 'find', () => ({ lean: async () => [] }));
  t.mock.method(PlayerEnrichment, 'countDocuments', async () => 0);
  t.mock.method(FifaAddictTrait, 'find', () => ({ lean: async () => [] }));
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
  await getPlayers({ query }, res);
  return { res, matches };
}

test('ids limits the list to those cards, as ObjectIds because aggregate does not cast', async (t) => {
  const { res, matches } = await requestPlayers(t, { ids: `${cardId(1)}, ${cardId(2)},${cardId(1)}` });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(matches[0]._id.$in.map(String), [cardId(1), cardId(2)]);
  assert.ok(matches[0]._id.$in.every((id) => id instanceof mongoose.Types.ObjectId));
});

test('malformed ids are skipped and never widen the list to every card', async (t) => {
  for (const ids of ['abc', '', '123456789012', { $ne: '' }]) {
    const { res, matches } = await requestPlayers(t, { ids });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(matches[0]._id, { $in: [] });
    t.mock.restoreAll();
  }
  const { matches } = await requestPlayers(t, { ids: ['abc', cardId(7)] });
  assert.deepEqual(matches[0]._id.$in.map(String), [cardId(7)]);
});

test('more than 100 ids are refused instead of cut off', async (t) => {
  const ids = Array.from({ length: 101 }, (_, index) => cardId(index + 1));
  const refused = await requestPlayers(t, { ids: ids.join(',') });
  assert.equal(refused.res.statusCode, 400);
  assert.equal(refused.matches.length, 0);
  t.mock.restoreAll();
  const accepted = await requestPlayers(t, { ids: ids.slice(1).join(',') });
  assert.equal(accepted.res.statusCode, 200);
});

test('a reset filter limits the list to those cards, next to the other filters', async (t) => {
  const asked = [];
  t.mock.method(priceResets, 'soonest', async (filter) => { asked.push(filter); return [cardId(3), cardId(1)]; });
  const { matches } = await requestPlayers(t, { resetAhead: '15', minOverall: '110' });
  assert.deepEqual(asked, [{ ahead: 15 }]);
  assert.deepEqual(matches[0]._id.$in.map(String), [cardId(3), cardId(1)]);
  assert.deepEqual(matches[0].overall, { $gte: 110 });
});

test('a reset filter never adds cards to the asked ids', async (t) => {
  t.mock.method(priceResets, 'soonest', async () => [cardId(3), cardId(1)]);
  const { matches } = await requestPlayers(t, { resetFrom: '93', resetTo: '10', ids: `${cardId(1)},${cardId(2)}` });
  assert.deepEqual(matches[0]._id.$in.map(String), [cardId(1)]);
});

test('a malformed reset filter is refused', async (t) => {
  const bad = ['', 'soon', '-5', '120', { $gt: '' }].map((resetAhead) => ({ resetAhead }));
  for (const query of [...bad, { resetFrom: '5' }, { resetTo: '5' }, { resetFrom: '5', resetTo: '200' }]) {
    const { res } = await requestPlayers(t, query);
    assert.equal(res.statusCode, 400);
    t.mock.restoreAll();
  }
});

test('sort=reset pages through the cards in the order of their reset time', async (t) => {
  t.mock.method(priceResets, 'soonest', async () => [cardId(3), cardId(1), cardId(2)]);
  const { res, matches } = await requestPlayers(t, { sort: 'reset', limit: '2' });
  assert.equal(res.body.total, 3);
  assert.equal(res.body.totalPages, 2);
  assert.equal(matches.length, 0);
});

test('findSoonestPage keeps the order and only the cards that match', async () => {
  const queries = [];
  const all = ['a', 'b', 'c', 'd'].map((_id) => ({ _id }));
  const Card = {
    find: (query) => {
      queries.push(query);
      return { lean: async () => (query.nation ? all.filter(({ _id }) => _id !== 'c') : all.filter(({ _id }) => query._id.$in.includes(_id))) };
    },
  };
  const ids = ['d', 'c', 'b', 'a'];
  const filtered = await findSoonestPage(Card, { query: { nation: 'x' }, ids, skip: 1, limit: 2 });
  assert.deepEqual(filtered, { cards: [{ _id: 'b' }, { _id: 'a' }], total: 3 });
  const everything = await findSoonestPage(Card, { query: false, ids, skip: 0, limit: 2 });
  assert.deepEqual(everything, { cards: [{ _id: 'd' }, { _id: 'c' }], total: 4 });
  assert.equal(queries.length, 3);
});

test('without ids the list is not limited to certain cards', async (t) => {
  const { matches } = await requestPlayers(t, {});
  assert.equal('_id' in matches[0], false);
});
