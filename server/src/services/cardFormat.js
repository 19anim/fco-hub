// How a card is stored in the database, and how it is turned back into the shape the site reads.
// Only facts are stored: labels, links, trait texts and duplicated values are rebuilt on read.
// Cards written before this format are still understood, so both forms can live side by side.

export const ATTRIBUTE_DEFS = [
  { key: 'sprintspeed', labelVi: 'Tốc độ' },
  { key: 'acceleration', labelVi: 'Tăng tốc' },
  { key: 'finishing', labelVi: 'Dứt điểm' },
  { key: 'shotpower', labelVi: 'Lực sút' },
  { key: 'longshots', labelVi: 'Sút xa' },
  { key: 'positioning', labelVi: 'Chọn vị trí' },
  { key: 'volleys', labelVi: 'Vô-lê' },
  { key: 'penalties', labelVi: 'Penalty' },
  { key: 'shortpassing', labelVi: 'Chuyền ngắn' },
  { key: 'vision', labelVi: 'Tầm nhìn' },
  { key: 'crossing', labelVi: 'Tạt bóng' },
  { key: 'longpassing', labelVi: 'Chuyền dài' },
  { key: 'freekickaccuracy', labelVi: 'Đá phạt' },
  { key: 'curve', labelVi: 'Sút xoáy' },
  { key: 'dribbling', labelVi: 'Rê bóng' },
  { key: 'ballcontrol', labelVi: 'Giữ bóng' },
  { key: 'agility', labelVi: 'Khéo léo' },
  { key: 'balance', labelVi: 'Thăng bằng' },
  { key: 'reactions', labelVi: 'Phản ứng' },
  { key: 'marking', labelVi: 'Kèm người' },
  { key: 'standingtackle', labelVi: 'Lấy bóng' },
  { key: 'interceptions', labelVi: 'Cắt bóng' },
  { key: 'headingaccuracy', labelVi: 'Đánh đầu' },
  { key: 'slidingtackle', labelVi: 'Xoạc bóng' },
  { key: 'strength', labelVi: 'Sức mạnh' },
  { key: 'stamina', labelVi: 'Thể lực' },
  { key: 'aggression', labelVi: 'Quyết đoán' },
  { key: 'jumping', labelVi: 'Nhảy' },
  { key: 'composure', labelVi: 'Bình tĩnh' },
  { key: 'gkdiving', labelVi: 'TM đổ người' },
  { key: 'gkhandling', labelVi: 'TM bắt bóng' },
  { key: 'gkkicking', labelVi: 'TM phát bóng' },
  { key: 'gkreflexes', labelVi: 'TM phản xạ' },
  { key: 'gkpositioning', labelVi: 'TM chọn vị trí' },
];

const ATTRIBUTE_LABELS = new Map(ATTRIBUTE_DEFS.map(({ key, labelVi }) => [key, labelVi]));

const cardSourceUrl = (uid) => `https://vn.fifaaddict.com/fo4db/pid${uid}`;
const cardImageUrl = (uid) => `https://s1.fifaaddict.com/fo4/players/${uid}.png`;
const traitIconUrl = (id) => (id ? `https://s1.fifaaddict.com/fo4/traits/trait_icon_${id}.png` : '');

// Never stored: nothing reads them, or they repeat another field.
const DROPPED = ['raw', 'rawDescription', 'dataQuality', 'ovrByPosition'];
// Old list fields and the compact fields that replace them.
const REPLACED_BY = {
  detailedStats: ['attributes'],
  stats: ['attributes'],
  keyStats: ['attributes'],
  positionRatings: ['ratings', 'bestRatings'],
  traitsDescription: ['traitIds'],
};

function isEmpty(value) {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length === 0;
}

function pick(source, keys) {
  return Object.fromEntries(keys.filter((key) => !isEmpty(source[key])).map((key) => [key, source[key]]));
}

const toAttributes = (stats = []) => Object.fromEntries(
  stats.filter((stat) => stat?.key && stat.value != null).map((stat) => [stat.key, stat.value])
);

export function compactClubCareer(career = []) {
  return career.map((entry) => pick(entry, ['team', 'teamId', 'season']));
}

// One id has carried two different traits on the source, so the name is part of the key.
export const traitKey = ({ id, name }) => `${id || ''}|${name}`;

export function compactCard(card) {
  const compact = {};
  for (const [key, value] of Object.entries(card)) {
    if (!DROPPED.includes(key) && !(key in REPLACED_BY) && !isEmpty(value)) compact[key] = value;
  }

  // The detailed value of an attribute wins; the short lists only fill gaps.
  const attributes = { ...toAttributes(card.detailedStats) };
  for (const stat of [...(card.stats || []), ...(card.keyStats || [])]) {
    if (stat?.key && stat.value != null && !(stat.key in attributes)) attributes[stat.key] = stat.value;
  }
  if (!isEmpty(attributes)) compact.attributes = attributes;

  if (card.positionRatings?.length) {
    compact.ratings = Object.fromEntries(card.positionRatings.map(({ label, value }) => [label, value]));
    const best = card.positionRatings.filter((rating) => rating.recommended).map((rating) => rating.label);
    if (best.length) compact.bestRatings = best;
  }

  if (card.traitsDescription?.length) {
    compact.hiddenTraits = card.traitsDescription.map((trait) => trait.name);
    compact.traitIds = card.traitsDescription.map((trait) => String(trait.id || ''));
  }

  if (compact.positions) compact.positions = compact.positions.map((item) => pick(item, ['position', 'overall']));
  if (compact.clubCareer) compact.clubCareer = compactClubCareer(compact.clubCareer);
  if (compact.displayNameEn === compact.displayNameVi) delete compact.displayNameEn;
  if (compact.fp === compact.salary) delete compact.fp;
  if (compact.sourceUrl === cardSourceUrl(card.sourceUid)) delete compact.sourceUrl;
  if (compact.imageUrl === cardImageUrl(card.sourceUid)) delete compact.imageUrl;
  return compact;
}

const toTrait = ({ id, name, slug, description }) => ({
  name,
  description: description || '',
  id: id || '',
  slug: slug || '',
  iconUrl: traitIconUrl(id),
});

export function expandCard(card, traitsByKey = new Map()) {
  if (!card) return card;
  const { attributes = {}, ratings = {}, bestRatings = [], traitIds = [], ...rest } = compactCard(card);
  const hiddenTraits = rest.hiddenTraits || [];

  return {
    ...rest,
    displayNameEn: rest.displayNameEn ?? rest.displayNameVi,
    sourceUrl: rest.sourceUrl ?? cardSourceUrl(rest.sourceUid),
    imageUrl: rest.imageUrl ?? cardImageUrl(rest.sourceUid),
    fp: rest.fp ?? rest.salary,
    detailedStats: Object.entries(attributes).map(([key, value]) => ({
      key,
      labelVi: ATTRIBUTE_LABELS.get(key) || key,
      value,
    })),
    positionRatings: Object.entries(ratings).map(([label, value]) => ({
      code: label.toUpperCase(),
      label,
      value,
      recommended: bestRatings.includes(label),
    })),
    hiddenTraits,
    traitsDescription: hiddenTraits.map((name, index) => {
      const trait = { id: traitIds[index] || '', name };
      const old = card.traitsDescription?.[index];
      return toTrait(traitsByKey.get(traitKey(trait)) || old || trait);
    }),
    dataQuality: {
      hasDetail: Boolean(rest.lastDetailSyncedAt),
      hasStats: Object.keys(attributes).length > 0,
      hasTraits: hiddenTraits.length > 0,
    },
  };
}

// Turns fields in the old or compact shape into an update that leaves only the compact form behind.
export function buildCardUpdate(payload) {
  const { _id, ...set } = compactCard(payload);
  // A list row knows one attribute. It may start a new card but must not replace a full set.
  const listOnly = Boolean(set.attributes) && !payload.attributes && !payload.detailedStats?.length;
  const setOnInsert = listOnly ? { attributes: set.attributes } : null;
  if (listOnly) delete set.attributes;

  const keepsAttributes = !set.attributes;
  const stale = new Set(DROPPED);
  for (const key of Object.keys(payload)) {
    if (key === '_id') continue;
    if (REPLACED_BY[key]?.includes('attributes') && keepsAttributes) continue;
    stale.add(key);
    for (const replacement of REPLACED_BY[key] || []) stale.add(replacement);
  }
  if (set.attributes) for (const key of ['detailedStats', 'stats', 'keyStats']) stale.add(key);
  if (set.ratings) stale.add('positionRatings');
  if (set.hiddenTraits) stale.add('traitsDescription');

  const unset = Object.fromEntries([...stale].filter((key) => !(key in set)).map((key) => [key, '']));
  return {
    update: {
      $set: set,
      $unset: unset,
      ...(setOnInsert ? { $setOnInsert: setOnInsert } : {}),
    },
    traits: (payload.traitsDescription || []).map(toTrait),
  };
}
