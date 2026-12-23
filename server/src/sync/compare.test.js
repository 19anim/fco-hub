import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCards, compareSeasons } from './compare.js';

const source = (code, extra = {}) => ({ value: `s${code}`, code: String(code), title: `[ S${code} ] Season`, servers: ['vn'], ...extra });
const stored = (code, extra = {}) => ({
  value: `s${code}`, className: `badgedss y${code}`, title: `[ S${code} ] Season`, isActive: true,
  spriteUrl: 'https://x.test/a.png', backgroundPosition: '0px 0px', backgroundSize: '1800% 1200%', ...extra,
});
const sheet = (codes) => ({
  imageUrl: 'https://x.test/a.png',
  positions: new Map(codes.map((code) => [String(code), { position: '0 0', size: '1800% 1200%' }])),
});

test('compareSeasons matches by numeric code, not by filter value', () => {
  const result = compareSeasons([source(1, { value: 'renamed' })], [stored(1)], sheet([1]));
  assert.deepEqual(result, { added: [], removed: [], renamed: [], spriteChanged: [] });
});

test('compareSeasons lists new, removed, renamed and re-drawn seasons', () => {
  const result = compareSeasons(
    [source(1), source(2, { title: '[ S2 ] New name' }), source(3)],
    [stored(1, { backgroundSize: '1800% 1100%' }), stored(2), stored(9), stored(8, { isActive: false })],
    sheet([1, 2, 3])
  );
  assert.deepEqual(result.added.map((item) => item.code), ['3']);
  assert.deepEqual(result.removed.map((item) => item.code), ['9']);
  assert.deepEqual(result.renamed.map((item) => item.code), ['2']);
  assert.deepEqual(result.spriteChanged.map((item) => item.code), ['1']);
});

test('an inactive season that is on the source again counts as added', () => {
  const result = compareSeasons([source(1)], [stored(1, { isActive: false })], sheet([1]));
  assert.deepEqual(result.added.map((item) => item.code), ['1']);
});

const card = (uid, extra = {}) => ({
  uid, name: 'A', overall: 80, salary: 10, skillMoves: 3, price: 100, club: 'C', positions: [{ position: 'ST', overall: 80 }], ...extra,
});
const row = (uid, extra = {}) => ({
  sourceUid: uid, displayNameVi: 'A', overall: 80, salary: 10, skillMoves: 3, price: 100, club: 'C', positions: [{ position: 'ST', overall: 80 }], ...extra,
});

test('compareCards finds new, unchanged and missing cards', () => {
  const result = compareCards([card('a'), card('b')], [row('a'), row('z')]);
  assert.deepEqual(result.added, ['b']);
  assert.deepEqual(result.missing, ['z']);
  assert.equal(result.unchanged, 1);
  assert.deepEqual(result.changed, []);
});

test('compareCards names the fields that changed', () => {
  const result = compareCards(
    [card('a', { overall: 82, positions: [{ position: 'ST', overall: 82 }] }), card('b', { price: 5 })],
    [row('a'), row('b')]
  );
  assert.deepEqual(result.changed, [
    { uid: 'a', fields: { overall: [80, 82], positions: ['ST80', 'ST82'] } },
    { uid: 'b', fields: { price: [100, 5] } },
  ]);
});

test('compareCards treats null, undefined and empty text as the same', () => {
  assert.equal(compareCards([card('a', { price: null, club: '' })], [row('a', { price: undefined, club: undefined })]).unchanged, 1);
});

test('compareCards ignores the order of positions', () => {
  const positions = [{ position: 'ST', overall: 80 }, { position: 'CF', overall: 79 }];
  assert.equal(compareCards([card('a', { positions })], [row('a', { positions: [...positions].reverse() })]).unchanged, 1);
});
