import test from 'node:test';
import assert from 'node:assert/strict';
import { POSITIONS, walkSeason } from './seasonWalker.js';

const between = (value, range) => !range || (value !== null && value >= range[0] && value <= range[1]);

// Behaves like the real source: at most 100 rows, sorted by displayed OVR, no sign that rows were cut off.
// `base` is what the OVR filter uses; live seasons show a different `attrB`.
function fakeSource(cards, { sorted = true } = {}) {
  let queries = 0;
  return {
    queries: () => queries,
    listCards: async ({ ovr, height, pos }) => {
      queries += 1;
      const rows = cards.filter((card) => between(card.base, ovr) && between(card.height, height) && (!pos || card.pos === pos));
      if (sorted) rows.sort((a, b) => b.attrB - a.attrB);
      return rows.slice(0, 100).map(({ uid, attrB }) => ({ uid, attrB }));
    },
  };
}

// Small seeded generator, so a failure can be repeated.
function randomizer(seed) {
  let state = seed;
  return (min, max) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return min + Math.floor((state / 2147483648) * (max - min + 1));
  };
}

function makeCards(count, { seed = 1, ovr = [45, 77], boost = 0, height = [160, 205] } = {}) {
  const random = randomizer(seed);
  return Array.from({ length: count }, (_, index) => {
    const base = random(...ovr);
    return { uid: `c${index}`, base, attrB: base + random(-boost, boost), height: random(...height), pos: POSITIONS[random(0, POSITIONS.length - 1)] };
  });
}

const walk = (source) => walkSeason({ listCards: source.listCards, season: 'x' });
const missing = (cards, result) => cards.filter((card) => !result.rows.has(card.uid)).length;

test('a small season needs one request', async () => {
  const source = fakeSource(makeCards(99));
  const result = await walk(source);
  assert.equal(result.rows.size, 99);
  assert.equal(source.queries(), 1);
});

test('exactly 100 rows are treated as possibly cut off', async () => {
  const source = fakeSource(makeCards(100));
  const result = await walk(source);
  assert.equal(result.rows.size, 100);
  assert.ok(source.queries() > 1);
});

test('an empty season is complete', async () => {
  const result = await walk(fakeSource([]));
  assert.deepEqual([result.rows.size, result.overflows.length, result.inconsistencies.length], [0, 0, 0]);
});

test('every card of a large season is found at a reasonable cost', async () => {
  const cards = makeCards(5000);
  const source = fakeSource(cards);
  const result = await walk(source);
  assert.equal(missing(cards, result), 0);
  assert.deepEqual(result.overflows, []);
  assert.deepEqual(result.inconsistencies, []);
  assert.ok(source.queries() < 260, `used ${source.queries()} requests`);
});

test('live seasons, where the shown OVR differs from the filtered one, are complete too', async () => {
  for (const sorted of [true, false]) {
    const cards = makeCards(3000, { seed: 7, boost: 10, ovr: [55, 80] });
    const result = await walk(fakeSource(cards, { sorted }));
    assert.equal(missing(cards, result), 0);
    assert.deepEqual(result.overflows, []);
  }
});

test('one crowded OVR and height is split by position', async () => {
  const cards = makeCards(900, { ovr: [60, 60], height: [180, 180] });
  const result = await walk(fakeSource(cards));
  assert.equal(missing(cards, result), 0);
  assert.deepEqual(result.overflows, []);
});

test('cards without a height are found through their position', async () => {
  const cards = makeCards(400, { ovr: [60, 60] }).map((card, index) => (index % 4 ? card : { ...card, height: null, attrB: 61 }));
  const result = await walk(fakeSource(cards));
  assert.equal(missing(cards, result), 0);
});

test('a group that cannot be split further is reported, never dropped silently', async () => {
  const cards = makeCards(150, { ovr: [60, 60], height: [180, 180] }).map((card) => ({ ...card, pos: 'st' }));
  const result = await walk(fakeSource(cards));
  assert.equal(result.rows.size, 100);
  assert.deepEqual(result.overflows, [{ ovr: [60, 60], height: [180, 180], pos: 'st' }]);
});

test('a row that disappears when the range is narrowed is kept and reported', async () => {
  const cards = makeCards(300);
  const source = fakeSource(cards);
  const listCards = async (filters) => {
    const rows = await source.listCards(filters);
    return filters.ovr[0] === 1 && filters.ovr[1] === 200 ? [{ uid: 'ghost', attrB: 99 }, ...rows.slice(1)] : rows;
  };
  const result = await walkSeason({ listCards, season: 'x' });
  assert.ok(result.rows.has('ghost'));
  assert.equal(result.inconsistencies.length, 1);
  assert.deepEqual(result.inconsistencies[0].uids, ['ghost']);
});

test('a failed request fails the season instead of returning part of it', async () => {
  const source = fakeSource(makeCards(300));
  let calls = 0;
  const listCards = async (filters) => {
    calls += 1;
    if (calls === 3) throw new Error('boom');
    return source.listCards(filters);
  };
  await assert.rejects(walkSeason({ listCards, season: 'x' }), /boom/);
});
