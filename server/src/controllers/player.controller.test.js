import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEnrichmentSearchQuery, findCardPage, findCardsOfPlayer } from './player.controller.js';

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
