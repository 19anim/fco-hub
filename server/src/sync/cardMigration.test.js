import test from 'node:test';
import assert from 'node:assert/strict';
import { collectTraits, planCard } from './cardMigration.js';

const old = {
  _id: 1,
  sourceUid: 'abc',
  sourceUrl: 'https://vn.fifaaddict.com/fo4db/pidabc',
  overall: 120,
  club: 'Spartan',
  nation: '',
  detailedStats: [{ key: 'stamina', labelVi: 'Thể lực', value: 113, _id: 'x' }],
  dataQuality: { score: 100 },
};

test('planCard only touches fields that change', () => {
  assert.deepEqual(planCard(old), {
    $set: { attributes: { stamina: 113 } },
    $unset: { sourceUrl: '', nation: '', detailedStats: '', dataQuality: '' },
  });
});

test('planCard keeps the attribute of a card that only has list data', () => {
  const card = { _id: 1, sourceUid: 'abc', stats: [{ key: 'stamina', value: 110 }], detailedStats: [] };
  assert.deepEqual(planCard(card), {
    $set: { attributes: { stamina: 110 } },
    $unset: { stats: '', detailedStats: '' },
  });
});

test('planCard has nothing to do for a compact card', () => {
  assert.equal(planCard({ _id: 1, sourceUid: 'abc', overall: 120, attributes: { stamina: 113 }, traitIds: ['1'], hiddenTraits: ['A'] }), null);
});

test('collectTraits keeps the most recent text of each trait', () => {
  const trait = (description) => ({ id: '55', name: 'Người không phổi', slug: '2heart', description });
  const traits = collectTraits([
    { lastDetailSyncedAt: new Date('2026-08-12'), traitsDescription: [trait('new')] },
    { lastDetailSyncedAt: new Date('2026-07-01'), traitsDescription: [trait('old')] },
    { lastDetailSyncedAt: new Date('2026-07-01'), traitsDescription: [{ ...trait('other'), name: 'Khác' }] },
    {},
  ]);

  assert.deepEqual(traits.map(({ name, description }) => [name, description]), [['Người không phổi', 'new'], ['Khác', 'other']]);
});
