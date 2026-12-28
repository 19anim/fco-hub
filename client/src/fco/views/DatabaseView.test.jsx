/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import DatabaseView from './DatabaseView.jsx';
import { AssetProvider } from '../assets/AssetProvider.jsx';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

vi.mock('axios', () => ({ default: { get: vi.fn(), create: vi.fn() } }));

let root;
let container;
let total;

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
async function render(address) {
  window.history.replaceState(null, '', address);
  await act(async () => root.render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AssetProvider loadAssetMap={() => Promise.resolve({ map: {}, updatedAt: null })}>
        <DatabaseView watch={[]} onToggleWatch={() => {}} onSelect={() => {}} />
      </AssetProvider>
    </QueryClientProvider>,
  ));
  await settle();
}
const lastRequest = () => axios.get.mock.calls.filter(([url]) => url.endsWith('/players')).at(-1)[1].params;
const select = (label) => [...container.querySelectorAll('.fco-listtools label')].find((item) => item.textContent.startsWith(label)).querySelector('select');
async function choose(label, value) {
  await act(async () => {
    select(label).value = value;
    select(label).dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  total = 100;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  axios.get.mockReset();
  axios.get.mockImplementation(async (url, { params } = {}) => {
    if (!url.endsWith('/players')) return { data: {} };
    const card = { _id: 'a', enrichment: { displayNameVi: 'Card', overall: 100, bestPosition: 'ST', seasonCode: '300' } };
    return { data: { data: [card], total, page: params.page, totalPages: Math.ceil(total / params.limit) } };
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

it('asks for the cards that change soon and keeps the choice in the address', async () => {
  await render('/players?page=3');
  expect(lastRequest()).toMatchObject({ page: 3, sort: 'overall' });
  expect(lastRequest()).not.toHaveProperty('resetAhead');

  await choose('Reset giá', '15');
  await choose('Sắp xếp', 'reset');
  expect(lastRequest()).toMatchObject({ page: 1, resetAhead: '15', sort: 'reset' });
  expect(window.location.search).toBe('?reset=15&sort=reset');
  expect(container.textContent).toContain('chỉ gồm thẻ đã biết giờ reset');
});

it('opens with the choices of the address, and clearing removes them', async () => {
  await render('/players?reset=0&sort=reset');
  expect(lastRequest()).toMatchObject({ resetAhead: '0', sort: 'reset' });
  expect(select('Reset giá').value).toBe('0');

  await act(async () => container.querySelector('.fco-clearall').click());
  await settle();
  expect(lastRequest()).toMatchObject({ sort: 'overall' });
  expect(lastRequest()).not.toHaveProperty('resetAhead');
  expect(window.location.search).toBe('');
});

it('asks for a chosen range of the two-hour cycle', async () => {
  await render('/players?reset=93-115');
  const pick = async (label, value) => {
    const field = container.querySelector(`[aria-label="${label}"]`);
    await act(async () => {
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
  };
  expect(lastRequest()).toMatchObject({ resetFrom: 93, resetTo: 115 });
  expect(container.querySelector('[aria-label="Từ giờ"]').value).toBe('60');
  expect(container.querySelector('[aria-label="Từ phút"]').value).toBe('33');

  await pick('Đến giờ', '0');
  await pick('Đến phút', '10');
  expect(lastRequest()).toMatchObject({ resetFrom: 93, resetTo: 10 });
  expect(lastRequest()).not.toHaveProperty('resetAhead');
  expect(window.location.search).toBe('?reset=93-10');
  expect(container.querySelector('.fco-chips').textContent).toContain('Lẻ 33 → Chẵn 10');

  await choose('Reset giá', '0');
  expect(lastRequest()).toMatchObject({ resetAhead: '0' });
  await choose('Reset giá', 'range');
  expect(lastRequest()).toHaveProperty('resetFrom');
});

it('goes to the last page when the list became shorter', async () => {
  total = 20;
  await render('/players?reset=15&page=5');
  expect(lastRequest().page).toBe(2);
  expect(container.querySelectorAll('.fco-row')).toHaveLength(1);
});
