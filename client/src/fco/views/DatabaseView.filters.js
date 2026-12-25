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

// The minutes until the window of a card opens. An open window belongs to every choice.
export const RESET_FILTERS = [
  { id: '0', label: 'Đang reset' },
  { id: '15', label: 'Trong 15 phút tới' },
  { id: '30', label: 'Trong 30 phút tới' },
  { id: '60', label: 'Trong 1 giờ tới' },
];

// A value from the address, or the fallback when it is not one of the choices.
export function pickOption(options, value, fallback) {
  return options.some((option) => option.id === value) ? value : fallback;
}
