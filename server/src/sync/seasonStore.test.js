import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeasonStore } from './seasonStore.js';

function fakeSdk() {
  const uploads = [];
  return {
    uploads,
    uploader: {
      upload_stream: (options, done) => ({
        end: (buffer) => {
          uploads.push({ options, buffer });
          done(null, { secure_url: `https://cdn.test/${options.folder}/${options.public_id}.png`, public_id: options.public_id, width: 1, height: 1, format: 'png', bytes: buffer.length });
        },
      }),
    },
  };
}

test('writeSeasons releases values first, then updates, then marks missing seasons', async () => {
  let written;
  const Season = { bulkWrite: async (operations, options) => { written = { operations, options }; } };
  await createSeasonStore({ Season }).writeSeasons({
    release: [{ _id: 1, value: 'a:5' }],
    updates: [{ _id: 2, code: '6', set: { value: 'b' } }, { _id: null, code: '7', set: { code: '7', value: 'a' } }],
    missed: [{ _id: 3, code: '8', set: { missedRuns: 1, isActive: true } }],
  });
  assert.deepEqual(written.options, { ordered: true });
  assert.deepEqual(written.operations.map((item) => item.updateOne), [
    { filter: { _id: 1 }, update: { $set: { value: 'a:5' } } },
    { filter: { _id: 2 }, update: { $set: { value: 'b' } } },
    { filter: { code: '7' }, update: { $set: { code: '7', value: 'a' } }, upsert: true },
    { filter: { _id: 3 }, update: { $set: { missedRuns: 1, isActive: true } } },
  ]);
});

test('writeSeasons does nothing for an empty plan', async () => {
  const Season = { bulkWrite: async () => assert.fail('no write expected') };
  await createSeasonStore({ Season }).writeSeasons({ release: [], updates: [], missed: [] });
});

test('uploadSprite names the file by its content, so the same image is stored once', async () => {
  const sdk = fakeSdk();
  const url = await createSeasonStore({ sdk }).uploadSprite(Buffer.from('x'), 'abc');
  assert.equal(url, 'https://cdn.test/Fco-hub/season-sprites/fifaaddict-abc.png');
  assert.equal(sdk.uploads[0].options.overwrite, false);
});

test('readBackgroundAssets describes the active version of each background', async () => {
  const docs = [
    { key: '5', status: 'active', activeVersion: 2, versions: [{ version: 1, source: 'migration', bytes: 1 }, { version: 2, source: 'admin', bytes: 9 }] },
    { key: '6', status: 'archived', activeVersion: 1, versions: [{ version: 1, source: 'sync', bytes: 3 }] },
  ];
  const Asset = { find: (filter) => { assert.deepEqual(filter, { category: 'cardTheme' }); return { lean: async () => docs }; } };
  const assets = await createSeasonStore({ Asset }).readBackgroundAssets();
  assert.deepEqual(assets.get('5'), { source: 'admin', bytes: 9, archived: false });
  assert.deepEqual(assets.get('6'), { source: 'sync', bytes: 3, archived: true });
});

test('backgrounds are stored as versioned assets marked as synced', async () => {
  const sdk = fakeSdk();
  const saved = [];
  const Asset = {
    create: async (doc) => { saved.push(doc); return { _id: 'a', ...doc }; },
  };
  await createSeasonStore({ Asset, sdk }).createBackground('881', Buffer.from('png'));
  assert.equal(saved[0].category, 'cardTheme');
  assert.equal(saved[0].key, '881');
  assert.equal(saved[0].versions[0].source, 'sync');
  assert.equal(sdk.uploads[0].options.public_id, '881-v1');
});
