import { expect, it } from 'vitest';
import { PLAYER_SORTS, formatResetFilter, pickOption, pickResetFilter, shouldClearCareerClubForLeagueChange, shouldLoadClubsForLeague } from './DatabaseView.filters.js';
import { canRunBackendSearch, normalizeBackendSearch } from '../../utils/backendSearch.js';

it('preserves career club from the initial URL league filter', () => {
  expect(shouldClearCareerClubForLeagueChange(undefined, 'England Premier League')).toBe(false);
});

it('clears career club when the user changes league after initial load', () => {
  expect(shouldClearCareerClubForLeagueChange('England Premier League', 'Spain Primera Division')).toBe(true);
});

it('does not load clubs before a league is selected', () => {
  expect(shouldLoadClubsForLeague('')).toBe(false);
});

it('loads clubs after a league is selected', () => {
  expect(shouldLoadClubsForLeague('Spain Primera Division')).toBe(true);
});

it('database backend search policy blocks one-character queries', () => {
  expect(canRunBackendSearch('m')).toBe(false);
  expect(canRunBackendSearch('me')).toBe(true);
  expect(canRunBackendSearch('')).toBe(true);
});

it('database backend search policy caps query text to 50 characters', () => {
  expect(normalizeBackendSearch('x'.repeat(60))).toBe('x'.repeat(50));
});

it('takes a sort or reset filter from the address only when it exists', () => {
  expect(pickOption(PLAYER_SORTS, 'reset', 'ovr_desc')).toBe('reset');
  expect(pickOption(PLAYER_SORTS, 'price_asc', 'ovr_desc')).toBe('ovr_desc');
  expect(['0', '93-10', '7', '93-120', '-5', '5-', null].map(pickResetFilter)).toEqual(['0', '93-10', '', '', '', '', '']);
});

it('names the chosen reset time the way players do', () => {
  expect(formatResetFilter('15')).toBe('15 phút nữa');
  expect(formatResetFilter('93-10')).toBe('Lẻ 33 → Chẵn 10');
});
