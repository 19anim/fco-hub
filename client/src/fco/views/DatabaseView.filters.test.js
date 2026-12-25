import { expect, it } from 'vitest';
import { PLAYER_SORTS, RESET_FILTERS, pickOption, shouldClearCareerClubForLeagueChange, shouldLoadClubsForLeague } from './DatabaseView.filters.js';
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
  expect(pickOption(RESET_FILTERS, '0', '')).toBe('0');
  expect(pickOption(RESET_FILTERS, '7', '')).toBe('');
});
