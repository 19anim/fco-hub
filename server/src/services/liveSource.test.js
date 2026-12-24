import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureCardDetail, fetchTeamsByLeague, getLeagueSlug } from './liveSource.js';

test('league names become the slug that FIFAAddict uses', () => {
  assert.equal(getLeagueSlug('Spain Primera Division'), 'spain-la-liga');
  assert.equal(getLeagueSlug('LaLiga'), 'spain-la-liga');
  assert.equal(getLeagueSlug('  England  Premier League '), 'england-premier-league');
  assert.equal(getLeagueSlug('Germany 2. Bundesliga'), 'germany-2-bundesliga');
  assert.equal(getLeagueSlug('Türkiye Süper Lig'), 'turkiye-super-lig');
});

test('the clubs of a league are asked for by slug, an empty league asks nothing', async () => {
  const asked = [];
  const client = { listTeams: async (slug) => { asked.push(slug); return ['Arsenal']; } };
  assert.deepEqual(await fetchTeamsByLeague('England Premier League', client), ['Arsenal']);
  assert.deepEqual(await fetchTeamsByLeague(' ', client), []);
  assert.deepEqual(asked, ['england-premier-league']);
});

test('a detail is only read when it is missing or out of date', async () => {
  const read = [];
  const client = { fetchCard: async (uid) => { read.push(uid); throw new Error('stop here'); } };
  const fresh = { _id: 1, sourceUid: 'a', lastDetailSyncedAt: new Date() };
  assert.equal(await ensureCardDetail(fresh, { client }), fresh);
  await assert.rejects(ensureCardDetail({ _id: 2, sourceUid: 'b' }, { client }), /stop here/);
  await assert.rejects(ensureCardDetail({ ...fresh, sourceUid: 'c', detailStale: true }, { client }), /stop here/);
  assert.deepEqual(read, ['b', 'c']);
});
