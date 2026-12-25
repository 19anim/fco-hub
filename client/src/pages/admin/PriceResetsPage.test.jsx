/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import PriceResetsPage from './PriceResetsPage.jsx';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

const { service, auth } = vi.hoisted(() => ({
  service: { list: vi.fn(), getSeason: vi.fn(), setHidden: vi.fn(), setAnchor: vi.fn() },
  auth: { user: { role: 'owner', permissions: [] } },
}));
vi.mock('../../services/adminPriceResets', () => ({ adminPriceResets: service }));
vi.mock('../../contexts/AdminAuthContext', () => ({ useAdminAuth: () => auth }));

const card = { position: 'ST', overall: 120, playerId: 1, window: null, source: null, minute: null, error: null, reported: null, suggested: false };
const season = {
  status: 'reliable', hidden: false,
  cards: [
    { ...card, uic: 'a', name: 'Kane', window: { start: 65, end: 85 }, source: 'reference', minute: 68, error: 3.2 },
    { ...card, uic: 'b', name: 'Messi', window: { start: 70, end: 90 } },
  ],
};

let root;
let container;
const wait = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const button = (label) => [...container.querySelectorAll('button')].find((item) => item.textContent.includes(label));
const click = async (element) => { await act(async () => element.click()); await wait(); };

async function open() {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(<QueryClientProvider client={createTestQueryClient()}><PriceResetsPage /></QueryClientProvider>));
  await wait();
  await click(button('26TS'));
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  auth.user = { role: 'owner', permissions: [] };
  service.list.mockResolvedValue([{ code: '866', name: '26TS', cards: 2, anchors: 1, known: 2, status: 'reliable', hidden: false }]);
  service.getSeason.mockResolvedValue(season);
  service.setAnchor.mockResolvedValue({});
  service.setHidden.mockResolvedValue({});
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('PriceResetsPage', () => {
  it('shows the anchors first, and the calculated cards on request', async () => {
    await open();
    expect(container.textContent).toContain('Kane');
    expect(container.textContent).toContain('Odd :05 – Odd :25');
    expect(container.textContent).toContain('3.2 min');
    expect(container.textContent).not.toContain('Messi');
    await click(button('Show all 2 cards'));
    expect(container.textContent).toContain('Messi');
  });

  it('saves the minute of the two-hour cycle and removes an anchor', async () => {
    await open();
    await click(button('Save'));
    expect(service.setAnchor).toHaveBeenCalledWith('866', 'a', 68);
    await click(button('Remove'));
    expect(service.setAnchor).toHaveBeenLastCalledWith('866', 'a', null);
  });

  it('still lets a reference without a window be corrected', async () => {
    service.getSeason.mockResolvedValue({ ...season, status: 'mismatch', cards: [{ ...season.cards[0], window: null }] });
    await open();
    await click(button('Save'));
    expect(service.setAnchor).toHaveBeenCalledWith('866', 'a', 68);
  });

  it('hides a season, and says why something failed', async () => {
    service.setHidden.mockRejectedValue(new Error('Network Error'));
    await open();
    await click(button('Hide from visitors'));
    expect(service.setHidden).toHaveBeenCalledWith('866', true);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Network Error');
  });

  it('lets a manager without the permission only look', async () => {
    auth.user = { role: 'manager', permissions: ['priceResets.view'] };
    await open();
    expect(container.textContent).toContain('Kane');
    expect(button('Save')).toBeUndefined();
    expect(button('Hide from visitors')).toBeUndefined();
  });
});
