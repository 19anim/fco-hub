import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRIBUTE_DEFS, buildCardUpdate } from '../services/cardFormat.js';
import { buildDetailUpdate } from './detailParser.js';

const NOW = new Date('2026-12-24T10:00:00Z');
const CARD = { sourceUid: 'abc', displayNameVi: 'E. van der Sar' };

function payload({ db = {}, ...rest } = {}) {
  return {
    attr: Object.fromEntries(ATTRIBUTE_DEFS.map(({ key }, index) => [key, { name: 'x', value: 50 + index }])),
    traits: { 'gk-one-on-ones': { id: '23', name: 'TM đối mặt', desc: 'Giỏi  1vs1' } },
    db: { clubcareer: { 1: { year: '1999 - 2005', teamname: 'Ajax' } } },
    pre: {
      uid: 'abc', name: 'Edwin van der Sar', height: 197, weight: 83, age: 56, birthdate: '29.10.1970', clubcareer: true,
      foot_pref: 'left', foot_weak: '1', skill_level: 5, team_name: 'Other', current_ovr: '1',
      workrate_att: 'mid', workrate_def: 'high', nation_name: 'Holland', league_name: 'World League', reputation: 'Legendary',
      attrgroup: { data: [126, 121, 100, 99, 98, 97] },
      postlist: {
        1: { name: 'ovr', text: 'OVR', value: 118 },
        2: { name: 'st', text: 'ST', value: 66 },
        3: { name: 'gk', text: 'GK', value: 118, rec_direction: 'rec-right' },
      },
      ...db,
    },
    meta: { desc: 'Edwin van der Sar (mùa giải ICON THE MOMENT, sinh ngày 29)' },
    ...rest,
  };
}

test('a detail becomes one compact update', () => {
  const { update: { $set } } = buildCardUpdate(buildDetailUpdate(payload(), CARD, NOW));
  const { attributes, ...rest } = $set;
  assert.equal(Object.keys(attributes).length, 34);
  assert.equal(attributes.sprintspeed, 50);
  assert.deepEqual(rest, {
    ratings: { ST: 66, GK: 118 },
    bestRatings: ['GK'],
    hiddenTraits: ['TM đối mặt'],
    traitIds: ['23'],
    clubCareer: [{ team: 'Ajax', season: '1999 - 2005' }],
    fullNameVi: 'Edwin van der Sar',
    searchKey: 'e. van der sar edwin van der sar',
    pace: 126, shooting: 121, passing: 100, dribbling: 99, defending: 98, physical: 97,
    heightCm: 197, weightKg: 83, age: 56, birthDateText: '29.10.1970',
    workRateAttack: 'mid', workRateDefense: 'high',
    nation: 'Holland', league: 'World League', reputation: 'Legendary',
    lastDetailSyncedAt: NOW,
  });
});

test('fields of the card list are left alone', () => {
  const update = buildDetailUpdate(payload(), CARD, NOW);
  for (const field of ['overall', 'positions', 'club', 'skillMoves', 'preferredFoot', 'weakFoot', 'syncedAt']) {
    assert.equal(field in update, false, field);
  }
});

test('the marks of an old or failed detail and values that are gone are removed', () => {
  const { update: { $unset } } = buildCardUpdate(buildDetailUpdate(payload({ traits: undefined, db: { league_name: '' } }), CARD, NOW));
  for (const field of ['detailStale', 'detailFailures', 'detailRetryAt', 'hiddenTraits', 'traitIds', 'league']) {
    assert.ok(field in $unset, field);
  }
});

test('the total of recent attribute changes is not added to every attribute', () => {
  const update = buildDetailUpdate(payload({ db: { all_statchange: 124, update_statchange: 9 } }), CARD, NOW);
  assert.equal(update.detailedStats[0].value, 50);
  assert.equal(update.positionRatings[0].value, 66);
});

test('a card is found by its short, usual and full name', () => {
  const update = buildDetailUpdate(payload({
    db: { name: 'Xabi Alonso' }, meta: { desc: 'Xabier Alonso Olano (mùa giải LEGENDS)' },
  }), { sourceUid: 'abc', displayNameVi: 'X. Alonso' }, NOW);
  assert.equal(update.fullNameVi, 'Xabier Alonso Olano');
  assert.equal(update.searchKey, 'x. alonso xabi alonso xabier alonso olano');
});

test('the name falls back to the player record when the description changes', () => {
  assert.equal(buildDetailUpdate(payload({ meta: {} }), CARD, NOW).fullNameVi, 'Edwin van der Sar');
});

test('a detail of another card, without attributes or without ratings is refused', () => {
  assert.throws(() => buildDetailUpdate(payload({ db: { uid: 'zzz' } }), CARD, NOW), /belongs to card zzz/);
  assert.throws(() => buildDetailUpdate(payload({ attr: { sprintspeed: { value: 90 } } }), CARD, NOW), /1 of 34 attributes/);
  assert.throws(() => buildDetailUpdate(payload({ db: { postlist: {} } }), CARD, NOW), /no position ratings/);
});
