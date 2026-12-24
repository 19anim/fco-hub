/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import AdminOverviewPage from './AdminOverviewPage.jsx';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

const { monetization, placements, sync, auth } = vi.hoisted(() => ({
  monetization: { list: vi.fn() },
  placements: { list: vi.fn() },
  sync: { getStatus: vi.fn() },
  auth: { user: null },
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), create: vi.fn() } }));
vi.mock('../../services/adminMonetization', () => ({ adminMonetizationService: monetization }));
vi.mock('../../services/adminPlacements', () => ({ adminPlacementsService: placements }));
vi.mock('../../services/adminSync', () => ({ adminSync: sync }));
vi.mock('../../contexts/AdminAuthContext', () => ({ useAdminAuth: () => auth }));

let root;
let container;

async function render(user) {
  auth.user = { name: 'Admin', email: 'admin@example.com', permissions: [], ...user };
  await act(async () => root.render(
    <QueryClientProvider client={createTestQueryClient()}><MemoryRouter><AdminOverviewPage /></MemoryRouter></QueryClientProvider>,
  ));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
}
const card = (label) => [...container.querySelectorAll('a')].find((item) => item.textContent.startsWith(label));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  axios.get.mockResolvedValue({ data: { success: true, data: { impressions: 12345, clicks: 67, ctr: 0.54 } } });
  monetization.list.mockResolvedValue({ success: true, data: { items: [], total: 9 } });
  placements.list.mockResolvedValue({ success: true, data: { placements: [{ enabled: true }, { enabled: true }, { enabled: false }] } });
  sync.getStatus.mockResolvedValue({
    jobs: [
      { name: 'players', running: false, overdue: true, lastSuccessAt: '2026-12-23T00:00:00Z' },
      { name: 'events', running: false, overdue: false, lastSuccessAt: '2026-12-25T00:00:00Z' },
    ],
    totals: { cards: 92424 },
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('AdminOverviewPage', () => {
  it('shows real numbers that lead to their pages', async () => {
    await render({ role: 'owner' });
    expect(card('Published items').textContent).toContain('9');
    expect(card('Active placements').textContent).toContain('2 / 3');
    expect(card('Impressions').textContent).toContain('12,345');
    expect(card('Clicks').textContent).toContain('67');
    expect(card('Clicks').textContent).toContain('0.54%');
    expect(card('Impressions').getAttribute('href')).toBe('/admin/analytics');
    expect(monetization.list).toHaveBeenCalledWith({ status: 'published', limit: 1 });
  });

  it('warns about a sync job that is overdue', async () => {
    await render({ role: 'owner' });
    expect(card('Player data').textContent).toContain('Overdue');
    expect(card('Event data').textContent).toContain('Up to date');
  });

  it('asks only for what a manager may see', async () => {
    await render({ role: 'manager', permissions: ['placements.view'] });
    expect(card('Active placements')).toBeDefined();
    expect(card('Published items')).toBeUndefined();
    expect(container.textContent).not.toContain('New Monetization Item');
    expect(axios.get).not.toHaveBeenCalled();
    expect(monetization.list).not.toHaveBeenCalled();
    expect(sync.getStatus).not.toHaveBeenCalled();
  });

  it('says when a number could not be loaded', async () => {
    placements.list.mockRejectedValue(new Error('500'));
    await render({ role: 'owner' });
    expect(card('Active placements').textContent).toContain('Could not load');
  });
});
