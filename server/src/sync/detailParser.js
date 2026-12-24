// Turns the detail record of one card into an update for `saveCard`. Pure: no network, no database.
import { ATTRIBUTE_DEFS } from '../services/cardFormat.js';
import { buildSearchKey } from '../services/searchText.js';
import { SourceFormatError, normalizeText } from './parsers.js';

const MIN_ATTRIBUTES = 30;
const GROUP_FIELDS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical'];
const GROUP_STAT_MAP = [
  { key: 'pace', labels: ['Tốc độ', 'Tăng tốc'] },
  { key: 'shooting', labels: ['Dứt điểm', 'Lực sút', 'Sút xa', 'Vô-lê', 'Penalty'] },
  { key: 'passing', labels: ['Chuyền ngắn', 'Tầm nhìn', 'Tạt bóng', 'Chuyền dài', 'Đá phạt', 'Sút xoáy'] },
  { key: 'dribbling', labels: ['Rê bóng', 'Giữ bóng', 'Khéo léo', 'Thăng bằng', 'Phản ứng', 'Bình tĩnh'] },
  { key: 'defending', labels: ['Kèm người', 'Lấy bóng', 'Cắt bóng', 'Xoạc bóng'] },
  { key: 'physical', labels: ['Đánh đầu', 'Sức mạnh', 'Thể lực', 'Quyết đoán', 'Nhảy'] },
];

export function deriveGroupStats(stats) {
  const byLabel = new Map(stats.map((stat) => [stat.labelVi, stat.value]));
  const result = {};
  for (const group of GROUP_STAT_MAP) {
    const values = group.labels.map((label) => byLabel.get(label)).filter((value) => Number.isFinite(value));
    if (values.length) result[group.key] = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  }
  return result;
}

export function extractFullNameFromDescription(description = '') {
  const match = String(description).match(/^(.+?)\s+\(mùa giải/i);
  return normalizeText(match?.[1] || '');
}

// Top-level `attr` object: { sprintspeed: { name, value }, ... } (all 34 attributes).
// The values are current. `all_statchange` is the sum of their recent changes, not something to add.
export function extractDetailedStatsFromJson(attr) {
  if (!attr || typeof attr !== 'object') return [];
  return ATTRIBUTE_DEFS
    .map(({ key, labelVi }) => {
      const node = attr[key];
      const value = Number(node && typeof node === 'object' ? node.value : node) || 0;
      return { key, labelVi, value };
    })
    .filter((stat) => stat.value > 0);
}

// `traits` is keyed by slug → { id, name, desc }; cards without traits do not have it at all.
export function extractTraitsFromJson(payload) {
  const traitsDescription = Object.entries(payload.traits || {})
    .filter(([, trait]) => trait?.name)
    .map(([slug, trait]) => {
      const id = trait.id ? String(trait.id) : '';
      return {
        name: normalizeText(trait.name),
        description: normalizeText(trait.desc),
        id,
        slug,
        iconUrl: id ? `https://s1.fifaaddict.com/fo4/traits/trait_icon_${id}.png` : '',
      };
    });
  return { hiddenTraits: traitsDescription.map((trait) => trait.name), traitsDescription };
}

// OVR per position group from `postlist` (object keyed 1..N).
export function extractPositionRatings(postlist) {
  if (!postlist || typeof postlist !== 'object') return [];
  return Object.values(postlist)
    .filter((item) => item?.name && item.name !== 'ovr')
    .map((item) => ({
      code: String(item.text || item.name).toUpperCase(),
      label: String(item.text || item.name),
      value: Number(item.value) || 0,
      recommended: Boolean(item.rec_direction),
    }))
    .filter((item) => item.value > 0);
}

export function getDetailDb(payload) {
  return { ...(payload?.db || {}), ...(payload?.pre || {}) };
}

// One of the two copies is only `true`, a marker without data.
export function getClubCareerSource(payload) {
  return [payload?.pre?.clubcareer, payload?.db?.clubcareer].find((career) => career && typeof career === 'object') || [];
}

export function extractClubCareer(clubcareer) {
  if (!clubcareer || typeof clubcareer !== 'object') return [];
  return Object.values(clubcareer)
    .map((entry) => ({
      team: normalizeText(entry.team_name || entry.team || entry.name || entry.teamname),
      teamId: String(entry.team_id || entry.teamId || ''),
      season: normalizeText(entry.season || entry.year),
    }))
    .filter((entry) => entry.team);
}

function extractGroupStats(db, detailedStats) {
  const values = db.attrgroup?.data;
  if (!Array.isArray(values) || values.length < GROUP_FIELDS.length) return deriveGroupStats(detailedStats);
  return Object.fromEntries(GROUP_FIELDS.map((field, index) => [field, Number(values[index]) || null]));
}

// Only fields that the card list does not know. The list is complete and scanned more often,
// so overall, positions, club, foot and skill moves always come from there.
export function buildDetailUpdate(payload, card, now = new Date()) {
  const db = getDetailDb(payload);
  if (db.uid && db.uid !== card.sourceUid) throw new SourceFormatError(`Detail belongs to card ${db.uid}`);

  const detailedStats = extractDetailedStatsFromJson(payload.attr);
  if (detailedStats.length < MIN_ATTRIBUTES) {
    throw new SourceFormatError(`Detail has only ${detailedStats.length} of ${ATTRIBUTE_DEFS.length} attributes`);
  }
  const positionRatings = extractPositionRatings(db.postlist);
  if (!positionRatings.length) throw new SourceFormatError('Detail has no position ratings');

  // The usual name ("Garrincha") can differ from both the short name of the list and the full name.
  const usualName = normalizeText(db.name);
  const fullNameVi = extractFullNameFromDescription(normalizeText(payload.meta?.desc)) || usualName;
  const names = [...new Set([card.displayNameVi, usualName, fullNameVi])];
  return {
    detailedStats,
    positionRatings,
    ...extractTraitsFromJson(payload),
    clubCareer: extractClubCareer(getClubCareerSource(payload)),
    ...extractGroupStats(db, detailedStats),
    ...(fullNameVi ? { fullNameVi, searchKey: buildSearchKey(...names) } : {}),
    heightCm: Number(db.height) || null,
    weightKg: Number(db.weight) || null,
    age: Number(db.age) || null,
    birthDateText: normalizeText(db.birthdate),
    workRateAttack: normalizeText(db.workrate_att),
    workRateDefense: normalizeText(db.workrate_def),
    nation: normalizeText(db.nation_name),
    league: normalizeText(db.league_name),
    reputation: normalizeText(db.reputation),
    parseWarnings: null,
    detailStale: null,
    detailFailures: null,
    detailRetryAt: null,
    lastDetailSyncedAt: now,
  };
}
