import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameIdClient, createGameIdStore } from '../gameIdStore.js';
import { matchPlayerIds, runGameIdStage } from './gameIds.js';

const card = (uic, seasonCode, displayNameVi, overall, salary) => ({ uic, seasonCode, displayNameVi, overall, salary });
const row = (spid, name, overall, salary) => ({ spid, seasonId: Math.floor(spid / 1e6), name, overall, salary });

test('a player is found by season, name, OVR and salary', () => {
  const cards = [card('a', '100', "S. Eto'o", 124, 33), card('a', '848', "S. Eto'o", 121, 32), card('b', '100', 'D. Forlán', 118, 30)];
  const rows = [row(100009676, "S. Eto'o", 121, 33), row(848009676, "S. Eto'o", 118, 32), row(100001041, 'D. Forlan', 115, 30)];
  assert.deepEqual([...matchPlayerIds(cards, rows)], [['a', 9676], ['b', 1041]]);
});

test('nothing is guessed when two players look the same', () => {
  // Two of our players share the card, or the cards of one player point to two ids.
  assert.equal(matchPlayerIds([card('a', '1', 'Silva', 80, 10), card('b', '1', 'Silva', 80, 10)], [row(1000005, 'Silva', 77, 10)]).size, 0);
  const cards = [card('a', '1', 'Silva', 80, 10), card('a', '2', 'Silva', 81, 10)];
  assert.equal(matchPlayerIds(cards, [row(1000005, 'Silva', 77, 10), row(2000006, 'Silva', 78, 10)]).size, 0);
});

test('found and missing players are both written, so that nobody is asked for every night', async () => {
  const written = [];
  const store = {
    readCardsWithoutId: async () => [card('a', '1', 'Kane', 100, 20), card('b', '1', 'Son', 99, 20)],
    writeIds: async (items) => { written.push(...items); },
  };
  const client = { searchPlayers: async () => [row(1202126, 'x', 1, 1), { ...row(202126, 'Kane', 97, 20), seasonId: 1 }] };
  const { totals } = await runGameIdStage({ client, store });
  assert.deepEqual(totals, { missing: 2, saved: 1, notFound: 1 });
  assert.deepEqual(written, [{ uic: 'a', playerId: 202126 }, { uic: 'b', playerId: undefined }]);

  written.length = 0;
  await runGameIdStage({ client, store, dryRun: true });
  assert.deepEqual(written, []);
});

test('the stage gives up when the site does not answer, and marks nobody as missing', async () => {
  const written = [];
  const cards = Array.from({ length: 50 }, (_, index) => card(`u${index}`, '1', `N${index}`, 90, 10));
  let requests = 0;
  const report = await runGameIdStage({
    client: { searchPlayers: async () => { requests += 1; throw new Error('HTTP 503'); } },
    store: { readCardsWithoutId: async () => cards, writeIds: async (items) => { written.push(...items); } },
  });
  assert.match(report.aborted, /HTTP 503/);
  assert.ok(requests < 10);
  assert.deepEqual(written, []);
});

test('the client refuses an answer that is not a list', async () => {
  const answer = (body, ok = true) => createGameIdClient({ fetch: async () => ({ ok, status: 500, json: async () => body }) });
  assert.deepEqual(await answer([]).searchPlayers('Kane'), []);
  await assert.rejects(answer({}).searchPlayers('Kane'), /not a list/);
  await assert.rejects(answer([], false).searchPlayers('Kane'), /HTTP 500/);
});

test('ids are written under the lock, without erasing one that is known', async () => {
  const calls = [];
  const store = createGameIdStore({ GameId: { bulkWrite: async (operations) => calls.push(...operations) }, now: () => 0 });
  await store.writeIds([{ uic: 'a', playerId: 5 }, { uic: 'b', playerId: undefined }]);
  assert.deepEqual(calls[0].updateOne.update.$set, { checkedAt: new Date(0), playerId: 5 });
  assert.deepEqual(calls[1].updateOne.update.$set, { checkedAt: new Date(0) });
  const lost = createGameIdStore({ GameId: {}, assertHeld: () => { throw new Error('lock lost'); } });
  await assert.rejects(lost.writeIds([{ uic: 'a' }]), /lock lost/);
});
