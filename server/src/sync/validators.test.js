import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCards, validateSeasons, validateSprites } from './validators.js';

const season = (code, extra = {}) => ({ value: `s${code}`, code: String(code), name: `Season ${code}`, shortName: `S${code}`, servers: ['vn'], ...extra });
const seasons = (count) => Array.from({ length: count }, (_, index) => season(index + 1));

test('validateSeasons accepts a normal list', () => {
  assert.deepEqual(validateSeasons(seasons(10), { previousCount: 10 }), []);
});

test('validateSeasons rejects a list that shrank below 80% of the previous one', () => {
  assert.deepEqual(validateSeasons(seasons(8), { previousCount: 10 }), []);
  assert.match(validateSeasons(seasons(7), { previousCount: 10 })[0], /7.*10/);
});

test('validateSeasons rejects an empty list even on the first run', () => {
  assert.equal(validateSeasons([], { previousCount: 0 }).length, 1);
});

test('validateSeasons reports missing code, name, servers and duplicate codes', () => {
  const errors = validateSeasons([
    season(1, { code: '' }), season(2, { name: '' }), season(3, { servers: [] }),
    season(4), season(4, { value: 'other' }),
  ], { previousCount: 0 });
  assert.equal(errors.length, 4);
  assert.match(errors.join('\n'), /s1.*code/);
  assert.match(errors.join('\n'), /s2.*name/);
  assert.match(errors.join('\n'), /s3.*server/);
  assert.match(errors.join('\n'), /duplicate.*4/);
});

const sheet = (codes, size = '1800% 1200%') => ({
  imageUrl: 'https://x.test/a.png',
  positions: new Map(codes.map((code) => [String(code), { position: '0 0', size }])),
});

test('validateSprites accepts a sheet that covers all seasons', () => {
  assert.deepEqual(validateSprites(seasons(3), sheet([1, 2, 3]), { width: 540, height: 288 }), []);
});

test('validateSprites reports every season without a sprite', () => {
  const errors = validateSprites(seasons(3), sheet([2]), { width: 540, height: 288 });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /1, 3/);
});

test('validateSprites reports an image that does not match the CSS grid', () => {
  // 12 rows in the CSS but an old 11-row image: every badge would be shifted.
  assert.match(validateSprites(seasons(1), sheet([1]), { width: 540, height: 264 })[0], /540x264/);
});

test('validateSprites reports a missing sheet and a missing image', () => {
  assert.equal(validateSprites(seasons(1), null, null).length, 1);
  assert.equal(validateSprites(seasons(1), sheet([1]), null).length, 1);
});

const card = (extra = {}) => ({ uid: 'a', name: 'A', seasonCode: '24', overall: 80, salary: 10, positions: [{ position: 'ST', overall: 80 }], ...extra });

test('validateCards separates good rows from bad rows and says why', () => {
  const { valid, rejected } = validateCards([
    card(), card({ uid: '' }), card({ uid: 'b', overall: null }), card({ uid: 'c', salary: null }),
    card({ uid: 'd', seasonCode: '25' }), card({ uid: 'e', name: '' }), card({ uid: 'f', positions: [] }),
  ], { seasonCode: '24' });
  assert.deepEqual(valid.map((item) => item.uid), ['a']);
  assert.deepEqual(rejected.map((item) => item.reason), ['uid', 'overall', 'salary', 'season', 'name', 'positions']);
});
