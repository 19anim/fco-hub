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

const card = (id, name, overall) => ({ _id: id, enrichment: { displayNameVi: name, overall, bestPosition: 'ST', seasonCode: '300' } });
const cards = [card('top', 'Top Card', 130), card('low', 'Low Card', 60)];

let root;
let container;

async function render(watch) {
  await act(async () => root.render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AssetProvider loadAssetMap={() => Promise.resolve({ map: {}, updatedAt: null })}>
        <WatchlistView watch={watch} onToggleWatch={() => {}} onSelect={() => {}} />
      </AssetProvider>
    </QueryClientProvider>,
  ));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}
const names = () => [...container.querySelectorAll('.fco-row-name')].map((item) => item.textContent);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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
});
