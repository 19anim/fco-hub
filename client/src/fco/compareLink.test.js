import { describe, expect, it } from 'vitest';
import { compareSearch, idsFromCompareUrl } from './compareLink.js';

const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((letter) => letter.repeat(24));

describe('compare links', () => {
  it('reads back the cards it wrote', () => {
    expect(compareSearch([a, b])).toBe(`?ids=${a},${b}`);
    expect(idsFromCompareUrl({ pathname: '/compare', search: compareSearch([a, b]) })).toEqual([a, b]);
  });

  it('has no search part without cards', () => {
    expect(compareSearch([])).toBe('');
  });

  it('keeps at most four different, well-formed cards', () => {
    const search = `?ids=${a},junk,${a},,${b},${c},${d},${e}`;
    expect(idsFromCompareUrl({ pathname: '/compare', search })).toEqual([a, b, c, d]);
  });

  it('names no cards on other pages or without usable ids', () => {
    expect(idsFromCompareUrl({ pathname: '/players', search: `?ids=${a}` })).toBeNull();
    expect(idsFromCompareUrl({ pathname: '/compare', search: '' })).toBeNull();
    expect(idsFromCompareUrl({ pathname: '/compare', search: '?ids=junk' })).toBeNull();
  });
});
