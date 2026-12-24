import test from 'node:test';
import assert from 'node:assert/strict';
import MonetizationPlacement from '../models/MonetizationPlacement.js';
import { seedPlacements } from './seedPlacements.js';

test('a restart keeps the label and limit that an admin changed', async (t) => {
  const updates = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(MonetizationPlacement, 'deleteMany', async () => {});
  t.mock.method(MonetizationPlacement, 'updateOne', async (filter, update, options) => { updates.push({ filter, update, options }); });

  await seedPlacements();

  const { update, options } = updates.find(({ filter }) => filter.key === 'videos_inline');
  assert.deepEqual(update.$set, { page: 'videos', supportedTypes: ['youtube_video'] });
  assert.deepEqual(update.$setOnInsert, { label: 'Videos – Nội dung chính', defaultLimit: 20 });
  assert.equal(options.upsert, true);
});
