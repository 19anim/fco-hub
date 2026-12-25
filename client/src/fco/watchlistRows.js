import { sortByReset } from './priceReset.js';
import { POSITIONS_META, resolvePositionCode } from './constants.js';

export const WATCH_SORTS = [
  { value: 'ovr_desc', label: 'OVR cao → thấp' },
  { value: 'ovr_asc', label: 'OVR thấp → cao' },
  { value: 'price_desc', label: 'Giá cao → thấp' },
  { value: 'price_asc', label: 'Giá thấp → cao' },
  { value: 'salary_desc', label: 'Lương cao → thấp' },
  { value: 'salary_asc', label: 'Lương thấp → cao' },
  { value: 'name', label: 'Tên A → Z' },
  { value: 'newest', label: 'Mới theo dõi' },
  { value: 'reset', label: 'Sắp reset giá' },
];

export const WATCH_GROUPS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'GK', label: 'Thủ môn' },
  { value: 'DEF', label: 'Hậu vệ' },
  { value: 'MID', label: 'Tiền vệ' },
  { value: 'FWD', label: 'Tiền đạo' },
];

const groupOf = (player) => POSITIONS_META[resolvePositionCode(player.primaryPos)]?.group;

// Many cards have no known price (0). They go last in both directions.
const byPrice = (direction) => (a, b) => (!a.price - !b.price) || direction * (a.price - b.price);

const comparers = {
  ovr_desc: (a, b) => b.ovr - a.ovr,
  ovr_asc: (a, b) => a.ovr - b.ovr,
  price_desc: byPrice(-1),
  price_asc: byPrice(1),
  salary_desc: (a, b) => b.salary - a.salary,
  salary_asc: (a, b) => a.salary - b.salary,
  name: (a, b) => a.name.localeCompare(b.name, 'vi'),
};

// `watch` holds the ids in the order the visitor added them.
export function buildWatchRows(players, watch, { sort, group }, now) {
  const rows = group === 'all' ? [...players] : players.filter((player) => groupOf(player) === group);
  if (sort === 'newest') {
    const added = new Map(watch.map((id, index) => [id, index]));
    return rows.sort((a, b) => added.get(b.id) - added.get(a.id));
  }
  if (sort === 'reset') return sortByReset(rows, now);
  return rows.sort(comparers[sort]);
}

const STORAGE_KEY = 'fco_watchlist_view';

// Kept for the browser tab, so that opening a card and coming back does not reset the list.
export function readWatchView() {
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {}; } catch { /* storage blocked or damaged */ }
  const pick = (options, value) => (options.some((option) => option.value === value) ? value : options[0].value);
  return { sort: pick(WATCH_SORTS, saved.sort), group: pick(WATCH_GROUPS, saved.group) };
}

export function saveWatchView(view) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(view)); } catch { /* storage blocked */ }
}
