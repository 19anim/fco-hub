/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import WatchlistView from './WatchlistView.jsx';
import { AssetProvider } from '../assets/AssetProvider.jsx';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

vi.mock('axios', () => ({ default: { get: vi.fn(), create: vi.fn() } }));

const card = (id, name, overall, bestPosition = 'ST', salary = 20, price = undefined) => (
  { _id: id, enrichment: { displayNameVi: name, overall, bestPosition, salary, price, seasonCode: '300' } }
);
const cards = [
  card('top', 'Top Card', 130, 'ST', 38, 9000000),
  card('low', 'Low Card', 60, 'ST', 5),
  card('back', 'Đá Hậu Vệ', 100, 'LCB', 21, 500000),
  card('keeper', 'Bắt Bóng', 110, 'GK', 30),
];

let root;
let container;

async function render(watch, onToggleWatch = () => {}, client = createTestQueryClient()) {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <AssetProvider loadAssetMap={() => Promise.resolve({ map: {}, updatedAt: null })}>
        <WatchlistView watch={watch} onToggleWatch={onToggleWatch} onSelect={() => {}} />
      </AssetProvider>
    </QueryClientProvider>,
  ));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}
async function click(label) {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent.trim().startsWith(label));
  await act(async () => button.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}
async function sortBy(value) {
  const select = container.querySelector('select');
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const names = () => [...container.querySelectorAll('.fco-row-name')].map((item) => item.textContent);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  // Like the server: without ids only the best card comes back.
  axios.get.mockImplementation(async (url, { params }) => ({
    data: { data: params.ids ? cards.filter((item) => params.ids.split(',').includes(item._id)) : cards.slice(0, 1) },
  }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('WatchlistView', () => {
  it('shows a watched card that is far below the best cards', async () => {
    await render(['low']);
    expect(names()).toEqual(['Low Card']);
  });

  it('asks for nothing while the list is empty', async () => {
    await render([]);
    expect(container.textContent).toContain('Danh sách theo dõi trống');
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('starts with the best cards and can be sorted', async () => {
    await render(['keeper', 'low', 'top', 'back']);
    expect(names()).toEqual(['Top Card', 'Bắt Bóng', 'Đá Hậu Vệ', 'Low Card']);
    await sortBy('salary_asc');
    expect(names()).toEqual(['Low Card', 'Đá Hậu Vệ', 'Bắt Bóng', 'Top Card']);
    await sortBy('name');
    expect(names()).toEqual(['Bắt Bóng', 'Đá Hậu Vệ', 'Low Card', 'Top Card']);
    await sortBy('newest');
    expect(names()).toEqual(['Đá Hậu Vệ', 'Top Card', 'Low Card', 'Bắt Bóng']);
  });

  it('sorts by price with the cards of unknown price last', async () => {
    await render(['keeper', 'top', 'back']);
    await sortBy('price_asc');
    expect(names()).toEqual(['Đá Hậu Vệ', 'Top Card', 'Bắt Bóng']);
    await sortBy('price_desc');
    expect(names()).toEqual(['Top Card', 'Đá Hậu Vệ', 'Bắt Bóng']);
    expect(container.querySelectorAll('.fco-watch-price')).toHaveLength(2);
  });

  it('puts the card that resets first on top, and says when nothing is known', async () => {
    const minute = Math.floor(Date.now() / 60_000 + 7 * 60) % 120;
    const reset = (item, offset) => {
      const start = (minute + offset + 120) % 120;
      return { ...item, enrichment: { ...item.enrichment, priceReset: { start, end: (start + 20) % 120, kind: 'estimated' } } };
    };
    const [top, low, back, keeper] = cards;
    axios.get.mockResolvedValue({ data: { data: [top, reset(low, 40), reset(back, 10), reset(keeper, -5)] } });
    await render(['keeper', 'low', 'top', 'back']);
    await sortBy('reset');
    expect(names()).toEqual(['Bắt Bóng', 'Đá Hậu Vệ', 'Low Card', 'Top Card']);
    const cells = [...container.querySelectorAll('.fco-reset-cell')].map((cell) => cell.textContent);
    expect(cells[0]).toContain('Đang reset');
    expect(cells[3]).toBe('Chưa có giờ reset');
  });

  it('keeps one line of players, also for side positions', async () => {
    await render(['keeper', 'low', 'top', 'back']);
    await click('Hậu vệ');
    expect(names()).toEqual(['Đá Hậu Vệ']);
    await click('Tiền vệ');
    expect(names()).toEqual([]);
    expect(container.textContent).toContain('Chưa theo dõi tiền vệ nào');
    await click('Tất cả');
    expect(names()).toHaveLength(4);
  });

  it('remembers the choice after opening a card and coming back', async () => {
    await render(['keeper', 'low', 'top', 'back']);
    await sortBy('ovr_asc');
    await click('Tiền đạo');
    await act(async () => root.render(null));
    await render(['keeper', 'low', 'top', 'back']);
    expect(names()).toEqual(['Low Card', 'Top Card']);
  });

  it('says which watched cards are gone and removes only those', async () => {
    const toggled = [];
    await render(['top', 'gone-1', 'gone-2'], (id) => toggled.push(id));
    expect(container.textContent).toContain('2 thẻ không còn trong dữ liệu');
    await click('Bỏ khỏi danh sách');
    expect(toggled).toEqual(['gone-1', 'gone-2']);
  });

  it('does not call cards gone while a longer list is loading', async () => {
    const client = createTestQueryClient();
    await render(['top'], undefined, client);
    axios.get.mockReturnValue(new Promise(() => {}));
    await render(['top', 'low'], undefined, client);
    expect(names()).toEqual(['Top Card']);
    expect(container.textContent).not.toContain('không còn trong dữ liệu');
  });

  it('shows an error instead of an empty page and can try again', async () => {
    axios.get.mockRejectedValueOnce(new Error('down'));
    await render(['low']);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Không tải được danh sách');
    await click('Thử lại');
    expect(names()).toEqual(['Low Card']);
  });
});
