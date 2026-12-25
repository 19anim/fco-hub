/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { PriceResetTime } from './PriceReset.jsx';

let root;
let container;
const show = (props) => act(async () => root.render(<PriceResetTime {...props} />));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T19:57:00+07:00'));
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it('shows the window and counts down by itself', async () => {
  await show({ reset: { start: 0, end: 20, kind: 'estimated' } });
  expect(container.textContent).toBe('Chẵn 00 – 20còn 3 phút');
  await act(async () => vi.advanceTimersByTime(3 * 60_000));
  expect(container.textContent).toContain('Đang reset');
});

it('shows a short badge on phones, and nothing for an unknown time', async () => {
  await show({ reset: { start: 100, end: 0, kind: 'estimated' }, variant: 'badge' });
  expect(container.textContent).toBe('Lẻ 40 – Chẵn 00 · đang reset');
  await show({ reset: null, variant: 'badge' });
  expect(container.textContent).toBe('');
  await show({ reset: null });
  expect(container.textContent).toBe('—');
});
