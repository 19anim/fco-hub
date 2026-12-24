import test from 'node:test';
import assert from 'node:assert/strict';
import { createCardStore } from './cardStore.js';

const TRAIT = {
  name: 'Lãnh đạo',
  description: 'Thủ lĩnh',
  id: '10',
  slug: 'leadership',
  iconUrl: 'https://s1.fifaaddict.com/fo4/traits/trait_icon_10.png',
};

function fakeModels({ traits = [], stored = null } = {}) {
  const calls = { reads: 0, traitWrites: [], updates: [] };
  return {
    calls,
    Trait: {
      find: () => ({ lean: async () => { calls.reads += 1; return traits; } }),
      bulkWrite: async (operations) => { calls.traitWrites.push(...operations); },
    },
    Card: {
      findOneAndUpdate: (filter, update, options) => ({
        lean: async () => { calls.updates.push({ filter, update, options }); return stored; },
      }),
    },
  };
}

test('expandCards fills in trait texts and reads the catalog once', async () => {
  const { calls, ...models } = fakeModels({
    traits: [{ _id: '10|Lãnh đạo', id: '10', name: 'Lãnh đạo', description: 'Thủ lĩnh', slug: 'leadership' }],
  });
  const store = createCardStore(models);

  const [card] = await store.expandCards([{ sourceUid: 'a', hiddenTraits: ['Lãnh đạo'], traitIds: ['10'] }]);
  await store.expandCards([{ sourceUid: 'b' }]);

  assert.deepEqual(card.traitsDescription, [TRAIT]);
  assert.equal(calls.reads, 1);
});

test('a trait missing from the catalog triggers a new read, but not on every request', async () => {
  const traits = [];
  const { calls, ...models } = fakeModels({ traits });
  let time = 0;
  const store = createCardStore({ ...models, now: () => time });
  const card = { sourceUid: 'a', hiddenTraits: ['Lãnh đạo'], traitIds: ['10'] };

  await store.expandCards([card]);
  await store.expandCards([card]);
  assert.equal(calls.reads, 1);

  traits.push({ id: '10', name: 'Lãnh đạo', description: 'Thủ lĩnh', slug: 'leadership' });
  time = 31_000;
  const [expanded] = await store.expandCards([card]);
  assert.deepEqual(expanded.traitsDescription, [TRAIT]);

  time = 90_000;
  await store.expandCards([card]);
  assert.equal(calls.reads, 2);
});

test('the catalog is read again after a failed read', async () => {
  let fail = true;
  const store = createCardStore({
    Card: {},
    Trait: { find: () => ({ lean: async () => { if (fail) throw new Error('down'); return []; } }) },
  });

  await assert.rejects(store.expandCards([{ sourceUid: 'a' }]), /down/);
  fail = false;
  assert.equal((await store.expandCards([{ sourceUid: 'a' }])).length, 1);
});

test('saveCard writes new trait texts, and only once', async () => {
  const { calls, ...models } = fakeModels({ stored: { sourceUid: 'a' } });
  const store = createCardStore(models);
  const payload = { hiddenTraits: ['Lãnh đạo'], traitsDescription: [TRAIT] };

  const saved = await store.saveCard({ sourceUid: 'a' }, payload, { upsert: true });
  await store.saveCard({ sourceUid: 'b' }, payload);

  assert.deepEqual(saved, { sourceUid: 'a' });
  assert.deepEqual(calls.traitWrites, [{
    updateOne: {
      filter: { _id: '10|Lãnh đạo' },
      update: { $set: { id: '10', name: 'Lãnh đạo', slug: 'leadership', description: 'Thủ lĩnh' } },
      upsert: true,
    },
  }]);
  assert.deepEqual(calls.updates[0].update.$set, { hiddenTraits: ['Lãnh đạo'], traitIds: ['10'] });
  assert.equal(calls.updates[0].options.upsert, true);
  assert.equal(calls.updates[1].options.upsert, false);
});

test('saveCards writes many cards at once, trait texts first', async () => {
  const { calls, ...models } = fakeModels();
  const order = [];
  models.Trait.bulkWrite = async (operations) => { order.push('traits'); calls.traitWrites.push(...operations); };
  models.Card.bulkWrite = async (operations, options) => { order.push('cards'); calls.updates.push({ operations, options }); };
  const payload = { nation: 'Spain', detailStale: null, traitsDescription: [TRAIT] };

  await createCardStore(models).saveCards([{ _id: 1, payload }, { _id: 2, payload }]);

  assert.deepEqual(order, ['traits', 'cards']);
  assert.equal(calls.traitWrites.length, 1);
  const { operations, options } = calls.updates[0];
  assert.deepEqual(options, { ordered: false });
  assert.deepEqual(operations.map((item) => item.updateOne.filter), [{ _id: 1 }, { _id: 2 }]);
  assert.deepEqual(operations[0].updateOne.update.$set, { nation: 'Spain', hiddenTraits: ['Lãnh đạo'], traitIds: ['10'] });
  assert.ok('detailStale' in operations[0].updateOne.update.$unset);
});
