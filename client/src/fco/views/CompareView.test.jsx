/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import CompareView from './CompareView.jsx';
import { AssetProvider } from '../assets/AssetProvider.jsx';
import { fetchPlayerDetail } from '../api.js';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

vi.mock('../api.js', () => ({ fetchPlayerDetail: vi.fn() }));

const id = 'a'.repeat(24);
let root;
let container;

async function render() {
  await act(async () => root.render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AssetProvider loadAssetMap={() => Promise.resolve({ map: {}, updatedAt: null })}>
        <CompareView compareIds={[id]} onUpdateCompare={() => {}} onSelect={() => {}} />
      </AssetProvider>
    </QueryClientProvider>,
  ));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('CompareView', () => {
  it('says so when a card of a shared link no longer exists', async () => {
    fetchPlayerDetail.mockRejectedValue(new Error('404'));
    await render();
    expect(container.textContent).toContain('Không tải được cầu thủ');
    expect(container.textContent).not.toContain('Đang tải');
  });

  it('copies a link that opens the same comparison', async () => {
    fetchPlayerDetail.mockResolvedValue({ player: { id, name: 'Card', ovr: 100, primaryPos: 'ST', positions: ['ST'] } });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await render();
    await act(async () => [...container.querySelectorAll('button')].find((item) => item.textContent.includes('Sao chép liên kết')).click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/compare?ids=${id}`);
    expect(container.textContent).toContain('Đã sao chép');
  });
});
