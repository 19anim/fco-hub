import { describe, expect, it } from 'vitest';
import { formatCountdown, formatMinutes, formatResetWindow, getResetState, sortByReset } from './priceReset.js';

const at = (time) => new Date(`2026-12-25T${time}+07:00`).getTime();

describe('price reset windows', () => {
  it('names the hour once when the window stays in it', () => {
    expect(formatResetWindow({ start: 65, end: 85 })).toBe('Lẻ 05 – 25');
    expect(formatResetWindow({ start: 105, end: 5 })).toBe('Lẻ 45 – Chẵn 05');
    expect(formatResetWindow({ start: 50, end: 70 })).toBe('Chẵn 50 – Lẻ 10');
  });

  it('counts down to the next window in Vietnam time', () => {
    const reset = { start: 65, end: 85 };
    expect(getResetState(reset, at('20:00:00'))).toEqual({ open: false, seconds: 65 * 60 });
    expect(getResetState(reset, at('21:05:00'))).toEqual({ open: true, seconds: 20 * 60 });
    expect(getResetState(reset, at('21:25:00'))).toEqual({ open: false, seconds: 100 * 60 });
  });

  it('knows that a window which crosses the end of the cycle is open', () => {
    const reset = { start: 105, end: 5 };
    expect(getResetState(reset, at('23:50:00'))).toEqual({ open: true, seconds: 15 * 60 });
    expect(getResetState(reset, at('00:04:00'))).toEqual({ open: true, seconds: 60 });
    expect(getResetState(reset, at('00:05:00'))).toEqual({ open: false, seconds: 100 * 60 });
  });

  it('writes times the way a player reads them', () => {
    expect(formatCountdown(65)).toBe('01:05');
    expect(formatCountdown(3725)).toBe('1:02:05');
    expect(formatMinutes(61)).toBe('2 phút');
    expect(formatMinutes(3700)).toBe('1 giờ 2 phút');
  });

  it('sorts open windows first and unknown ones last', () => {
    const players = [
      { id: 'unknown' }, { id: 'later', priceReset: { start: 65, end: 85 } },
      { id: 'soon', priceReset: { start: 30, end: 50 } }, { id: 'open', priceReset: { start: 5, end: 25 } }, { id: 'unknown2' },
    ];
    expect(sortByReset(players, at('20:10:00')).map((player) => player.id)).toEqual(['open', 'soon', 'later', 'unknown', 'unknown2']);
  });
});
