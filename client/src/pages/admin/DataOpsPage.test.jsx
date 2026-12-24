/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import DataOpsPage from './DataOpsPage.jsx';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

const { service, auth } = vi.hoisted(() => ({
  service: { getStatus: vi.fn(), start: vi.fn(), backfillUic: vi.fn() },
  auth: { user: { role: 'owner', permissions: [] } },
}));
vi.mock('../../services/adminSync', () => ({ adminSync: service }));
vi.mock('../../contexts/AdminAuthContext', () => ({ useAdminAuth: () => auth }));

const run = {
  id: 'r1', source: 'player-sync', status: 'failed', startedAt: '2026-12-25T00:00:00Z', finishedAt: '2026-12-25T00:30:00Z',
  message: '92382 cards checked', errors: ['24: too many cards missing'], url: 'https://github.com/19anim/fco-hub/actions/runs/1',
};
const job = { name: 'players', running: false, latest: run, lastSuccessAt: '2026-12-23T00:00:00Z', overdue: true, workflowUrl: 'https://github.com/players' };
const status = {
  jobs: [job, { ...job, name: 'events', latest: null, overdue: false, workflowUrl: 'https://github.com/events' }],
  runs: [run],
  canStart: true,
  seasons: [
    { code: '1', name: '26UP', cards: 200, details: 50, uic: 0, scannedAt: '2026-12-25T00:00:00Z', complete: true, hasSprite: true },
    { code: '2', name: 'ICON', cards: 100, details: 100, uic: 100, scannedAt: null, complete: false, hasSprite: false },
  ],
  totals: { seasons: 2, cards: 300, details: 150, failed: 1, uic: 100, incompleteSeasons: 1, withoutSprite: 1 },
};

let root;
let container;

async function render(data = status) {
  service.getStatus.mockResolvedValue(data);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(<QueryClientProvider client={createTestQueryClient()}><DataOpsPage /></QueryClientProvider>));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}
const button = (label) => [...container.querySelectorAll('button')].find((item) => item.textContent.includes(label));
async function click(element) {
  await act(async () => element.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  auth.user = { role: 'owner', permissions: [] };
  service.start.mockResolvedValue('Started');
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('DataOpsPage', () => {
  it('shows overdue data, the last problems and a link to the log', async () => {
    await render();
    expect(container.textContent).toContain('No successful run');
    expect(container.textContent).toContain('24: too many cards missing');
    expect(container.querySelector(`a[href="${run.url}"]`)).toBeTruthy();
    expect(container.textContent).toContain('50%');
  });

  it('starts a job after a confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await render();
    await click(button('Sync players now'));
    expect(service.start).not.toHaveBeenCalled();
    await click(button('Sync players now'));
    expect(service.start).toHaveBeenCalledWith('players');
    expect(container.textContent).toContain('Started');
  });

  it('links to GitHub when the server has no token', async () => {
    await render({ ...status, canStart: false });
    expect(button('Sync players now')).toBeUndefined();
    expect(container.querySelector('a[href="https://github.com/players"]').textContent).toContain('Start on GitHub');
  });

  it('cannot start a job that is running, or without the permission', async () => {
    await render({ ...status, jobs: [{ ...job, running: true }] });
    expect(button('Running').disabled).toBe(true);
    await act(async () => root.unmount());
    container.remove();

    auth.user = { role: 'manager', permissions: ['dataOps.view'] };
    await render();
    expect(button('Sync players now')).toBeUndefined();
    expect(button('Fill in missing UIC')).toBeUndefined();
  });

  it('shows a failed request instead of an empty page', async () => {
    service.getStatus.mockRejectedValue(new Error('Network Error'));
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    await act(async () => root.render(<QueryClientProvider client={createTestQueryClient()}><DataOpsPage /></QueryClientProvider>));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(container.textContent).toContain('Could not load');
  });
});
