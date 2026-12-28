import { formatMinute, parseResetRange } from '../priceReset.js';

export function shouldClearCareerClubForLeagueChange(previousLeague, nextLeague) {
  return previousLeague !== undefined && previousLeague !== nextLeague;
}

export function shouldLoadClubsForLeague(league) {
  return Boolean(String(league || '').trim());
}

// Sorting by the lowest price is left out: the cards without a price would come first.
export const PLAYER_SORTS = [
  { id: 'ovr_desc', label: 'OVR cao nhất' },
  { id: 'reset', label: 'Sắp reset giá' },
  { id: 'price_desc', label: 'Giá cao nhất' },
  { id: 'salary_desc', label: 'Lương cao nhất' },
  { id: 'salary_asc', label: 'Lương thấp nhất' },
  { id: 'ovr_asc', label: 'OVR thấp nhất' },
  { id: 'name', label: 'Tên A–Z' },
];

// The cards whose window is open now, or this many minutes from now.
export const RESET_FILTERS = [
  { id: '0', label: 'Đang reset' },
  { id: '15', label: '15 phút nữa' },
  { id: '30', label: '30 phút nữa' },
  { id: '60', label: '1 giờ nữa' },
];

// One of the choices above, or a range like "93-10" (see parseResetRange).
export function pickResetFilter(value) {
  return parseResetRange(value) ? value : pickOption(RESET_FILTERS, value, '');
}

export function formatResetFilter(value) {
  const range = parseResetRange(value);
  return range ? range.map(formatMinute).join(' → ') : RESET_FILTERS.find((option) => option.id === value)?.label;
}

// A value from the address, or the fallback when it is not one of the choices.
export function pickOption(options, value, fallback) {
  return options.some((option) => option.id === value) ? value : fallback;
}
