import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCardUpdate, compactCard, expandCard, traitKey } from './cardFormat.js';

const LEADERSHIP = {
  name: 'Lãnh đạo',
  description: 'Tố chất thủ lĩnh để lãnh đạo đội',
  id: '10',
  slug: 'leadership',
  iconUrl: 'https://s1.fifaaddict.com/fo4/traits/trait_icon_10.png',
};
const catalog = new Map([[traitKey(LEADERSHIP), LEADERSHIP]]);

function legacyCard(overrides = {}) {
  return {
    _id: 'a1',
    source: 'fifaaddict-vn',
    sourceUid: 'abc',
    sourceUrl: 'https://vn.fifaaddict.com/fo4db/pidabc',
    imageUrl: 'https://s1.fifaaddict.com/fo4/players/abc.png',
    displayNameVi: 'R. Keane',
    displayNameEn: 'R. Keane',
    fullNameVi: 'Roy Keane',
    positions: [{ position: 'CM', overall: 120, _id: 'x' }, { position: 'CDM', overall: 119, _id: 'y' }],
    ovrByPosition: { CM: 120, CDM: 119 },
    overall: 120,
    salary: 25,
    fp: 25,
    pace: null,
    stats: [{ key: 'stamina', labelVi: 'Thể lực', value: 110 }],
    keyStats: [{ key: 'sprintspeed', labelVi: 'Tốc độ', value: 101 }],
    detailedStats: [
      { key: 'sprintspeed', labelVi: 'Tốc độ', value: 101 },
      { key: 'stamina', labelVi: 'Thể lực', value: 113 },
    ],
    hiddenTraits: ['Lãnh đạo'],
    traitsDescription: [{ ...LEADERSHIP, _id: 't' }],
    positionRatings: [
      { code: 'ST', label: 'ST', value: 100, recommended: false, _id: 'p1' },
      { code: 'L/RW', label: 'L/RW', value: 104, recommended: true, _id: 'p2' },
    ],
    clubCareer: [{ team: 'Manchester United', teamId: '', season: '1993 - 2005', _id: 'c' }],
    club: 'Manchester United',
    nation: '',
    teamColor: [],
    parseWarnings: [],
    rawDescription: 'long text',
    raw: { uid: 'abc' },
    dataQuality: { hasDetail: true, hasStats: true, score: 100 },
    lastDetailSyncedAt: new Date('2026-08-12T00:00:00Z'),
    ...overrides,
  };
}

test('compactCard keeps every fact once and drops derived and empty fields', () => {
  assert.deepEqual(compactCard(legacyCard()), {
    _id: 'a1',
    source: 'fifaaddict-vn',
    sourceUid: 'abc',
    displayNameVi: 'R. Keane',
    fullNameVi: 'Roy Keane',
    positions: [{ position: 'CM', overall: 120 }, { position: 'CDM', overall: 119 }],
    overall: 120,
    salary: 25,
    hiddenTraits: ['Lãnh đạo'],
    clubCareer: [{ team: 'Manchester United', season: '1993 - 2005' }],
    club: 'Manchester United',
    lastDetailSyncedAt: new Date('2026-08-12T00:00:00Z'),
    attributes: { sprintspeed: 101, stamina: 113 },
    ratings: { ST: 100, 'L/RW': 104 },
    bestRatings: ['L/RW'],
    traitIds: ['10'],
  });
});

test('compactCard keeps values that differ from the ones it could derive', () => {
  const card = compactCard(legacyCard({
    sourceUrl: 'https://example.test/abc',
    imageUrl: 'https://example.test/abc.png',
    displayNameEn: 'Roy Keane',
    fp: 30,
    clubCareer: [{ team: 'A', teamId: '7', season: '' }],
  }));

  assert.equal(card.sourceUrl, 'https://example.test/abc');
  assert.equal(card.imageUrl, 'https://example.test/abc.png');
  assert.equal(card.displayNameEn, 'Roy Keane');
  assert.equal(card.fp, 30);
  assert.deepEqual(card.clubCareer, [{ team: 'A', teamId: '7' }]);
});

test('compactCard leaves an already compact card unchanged', () => {
  const card = compactCard(legacyCard());
  assert.deepEqual(compactCard(card), card);
});

test('expandCard gives the same result for the old and the compact form', () => {
  const card = legacyCard();
  assert.deepEqual(expandCard(card, catalog), expandCard(compactCard(card), catalog));
});

test('expandCard restores the shape the site reads', () => {
  const card = expandCard(compactCard(legacyCard()), catalog);

  assert.equal(card.sourceUrl, 'https://vn.fifaaddict.com/fo4db/pidabc');
  assert.equal(card.imageUrl, 'https://s1.fifaaddict.com/fo4/players/abc.png');
  assert.equal(card.displayNameEn, 'R. Keane');
  assert.equal(card.fp, 25);
  assert.deepEqual(card.detailedStats, [
    { key: 'sprintspeed', labelVi: 'Tốc độ', value: 101 },
    { key: 'stamina', labelVi: 'Thể lực', value: 113 },
  ]);
  assert.deepEqual(card.positionRatings, [
    { code: 'ST', label: 'ST', value: 100, recommended: false },
    { code: 'L/RW', label: 'L/RW', value: 104, recommended: true },
  ]);
  assert.deepEqual(card.traitsDescription, [LEADERSHIP]);
  assert.deepEqual(card.dataQuality, { hasDetail: true, hasStats: true, hasTraits: true });
  for (const key of ['attributes', 'ratings', 'bestRatings', 'traitIds']) assert.equal(key in card, false);
});

test('expandCard uses the trait texts stored on an old card when the catalog has none', () => {
  assert.deepEqual(expandCard(legacyCard(), new Map()).traitsDescription, [LEADERSHIP]);
});

test('expandCard still names a trait that is missing from the catalog', () => {
  assert.deepEqual(expandCard(compactCard(legacyCard()), new Map()).traitsDescription, [
    { name: 'Lãnh đạo', description: '', id: '10', slug: '', iconUrl: LEADERSHIP.iconUrl },
  ]);
});

test('traits that share an id are told apart by name', () => {
  const wrongId = { ...LEADERSHIP, id: '1', slug: 'long-throw-in', iconUrl: 'https://s1.fifaaddict.com/fo4/traits/trait_icon_1.png' };
  const throwIn = { ...wrongId, name: 'Ném biên xa', description: 'Có thể ném biên xa' };
  const traits = new Map([wrongId, throwIn].map((trait) => [traitKey(trait), trait]));
  const card = legacyCard({ hiddenTraits: ['Ném biên xa', 'Lãnh đạo'], traitsDescription: [throwIn, wrongId] });

  assert.deepEqual(expandCard(compactCard(card), traits).traitsDescription, [throwIn, wrongId]);
});

test('buildCardUpdate replaces old fields with the compact ones', () => {
  const { _id, ...payload } = legacyCard({ club: '' });
  const { update, traits } = buildCardUpdate(payload);
  const { _id: ignored, club, ...expected } = compactCard(legacyCard());

  assert.deepEqual(update.$set, expected);
  for (const key of [
    'detailedStats', 'stats', 'keyStats', 'positionRatings', 'traitsDescription', 'raw',
    'rawDescription', 'dataQuality', 'ovrByPosition', 'club', 'fp', 'imageUrl',
  ]) {
    assert.equal(update.$unset[key], '', key);
  }
  assert.equal(Object.keys(update.$set).some((key) => key in update.$unset), false);
  assert.deepEqual(traits, [LEADERSHIP]);
});

test('a list row never overwrites or removes the details of a stored card', () => {
  const { update, traits } = buildCardUpdate({
    sourceUid: 'abc',
    overall: 121,
    stats: [{ key: 'stamina', labelVi: 'Thể lực', value: 110 }],
    keyStats: [{ key: 'stamina', labelVi: 'Thể lực', value: 110 }],
  });

  assert.deepEqual(update.$set, { sourceUid: 'abc', overall: 121 });
  assert.deepEqual(update.$setOnInsert, { attributes: { stamina: 110 } });
  for (const key of [
    'attributes', 'detailedStats', 'stats', 'keyStats', 'ratings', 'positionRatings', 'traitIds', 'traitsDescription',
  ]) {
    assert.equal(key in (update.$unset || {}), false, key);
  }
  assert.deepEqual(traits, []);
});

test('a detail without traits clears the traits of a stored card', () => {
  const { update } = buildCardUpdate({
    detailedStats: [{ key: 'stamina', value: 113 }],
    hiddenTraits: [],
    traitsDescription: [],
  });

  assert.deepEqual(update.$set, { attributes: { stamina: 113 } });
  for (const key of ['hiddenTraits', 'traitIds', 'traitsDescription']) assert.equal(update.$unset[key], '', key);
});
