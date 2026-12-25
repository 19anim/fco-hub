/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import FcoApp from '../FcoApp.jsx';
import { squadSearch } from '../squadLink.js';
import { loadSquad, saveSquad } from '../squadHelpers.js';
import { createTestQueryClient } from '../../testUtils/queryClient.js';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), create: vi.fn() } }));
vi.mock('../../contexts/AdminAuthContext', () => ({ useAdminAuth: () => ({ user: null }) }));
vi.mock('../assets/assetApi.js', () => ({ fetchPublicAssetMap: () => Promise.resolve({ map: {}, updatedAt: null }) }));
vi.mock('../../components/monetization/MonetizationSlot.jsx', () => ({ default: () => null }));

const idOf = (letter) => letter.repeat(24);
const NAMES = { a: 'Keeper Card', b: 'Striker Card', c: 'Draft Card' };
const serverCard = (letter) => ({
  _id: idOf(letter),
  enrichment: { displayNameVi: NAMES[letter], overall: 100, bestPosition: 'ST', seasonCode: '300', salary: 20 },
});
const squadOf = (cards) => ({
  formationId: '4-3-3',
  customSlots: null,
  bySlotId: Object.fromEntries(Object.entries(cards).map(([slotId, letter]) => (
    [slotId, { id: idOf(letter), name: NAMES[letter], upgradeLevel: 8, primaryPos: 'ST', positions: ['ST'], salary: 20 }]
  ))),
});
const linked = squadOf({ gk: 'a', st: 'b' });
const draft = squadOf({ st: 'c' });

let root;
let container;
let onServer;

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}
async function open(address) {
  window.history.replaceState(null, '', address);
  await act(async () => root.render(
    <QueryClientProvider client={createTestQueryClient()}><FcoApp /></QueryClientProvider>,
  ));
  await settle();
}
const button = (text) => [...container.querySelectorAll('button')].find((item) => item.textContent.includes(text));
async function click(element) {
  await act(async () => element.click());
  await settle();
}
const roster = () => [...container.querySelectorAll('.fco-squad-rail-roster-name:not(.is-empty)')].map((item) => item.textContent);
const draftCards = () => Object.values(loadSquad().bySlotId).map((card) => card.name);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  onServer = ['a', 'b'];
  axios.get.mockImplementation(async (url, { params } = {}) => {
    if (!url.endsWith('/players')) return { data: { data: {} } };
    const ids = params.ids.split(',');
    return { data: { data: onServer.map(serverCard).filter((card) => ids.includes(card._id)) } };
  });
  axios.post.mockResolvedValue({ data: { groups: {} } });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('opening a squad link', () => {
  it('shows the linked squad and leaves the draft alone', async () => {
    saveSquad(draft);
    await open(`/squad-maker${squadSearch(linked)}`);

    expect(roster()).toEqual(['Striker Card', 'Keeper Card']);
    expect(draftCards()).toEqual(['Draft Card']);
    expect(button('Xoá đội hình')).toBeUndefined();
  });

  it('makes the linked squad the draft on request, after asking when there is one already', async () => {
    saveSquad(draft);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await open(`/squad-maker${squadSearch(linked)}`);

    await click(button('Dùng đội hình này'));
    expect(draftCards()).toEqual(['Draft Card']);

    await click(button('Dùng đội hình này'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(draftCards().sort()).toEqual(['Keeper Card', 'Striker Card']);
    expect(loadSquad().bySlotId.gk.upgradeLevel).toBe(8);
    expect(window.location.search).toBe('');
    expect(button('Xoá đội hình')).toBeDefined();
  });

  it('does not ask when the draft is empty', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await open(`/squad-maker${squadSearch(linked)}`);
    await click(button('Dùng đội hình này'));
    expect(confirm).not.toHaveBeenCalled();
    expect(roster()).toEqual(['Striker Card', 'Keeper Card']);
  });

  it('names the positions whose card no longer exists', async () => {
    onServer = ['b'];
    await open(`/squad-maker${squadSearch(linked)}`);
    expect(roster()).toEqual(['Striker Card']);
    expect(container.querySelector('[role="alert"]').textContent).toContain('GK');
  });

  it('says so when none of the cards exist', async () => {
    onServer = [];
    await open(`/squad-maker${squadSearch(linked)}`);
    expect(container.querySelector('[role="alert"]').textContent).toContain('không còn tồn tại');
    expect(button('Dùng đội hình này')).toBeUndefined();
  });

  it('explains a damaged address and leads back to the draft', async () => {
    saveSquad(draft);
    await open(`/squad-maker${squadSearch(linked).slice(0, -4)}`);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Không đọc được liên kết');

    await click(button('Mở đội hình của tôi'));
    expect(window.location.search).toBe('');
    expect(roster()).toEqual(['Draft Card']);
  });

  it('explains a link of a newer format', async () => {
    await open(`/squad-maker${squadSearch(linked).replace('?s=1', '?s=2')}`);
    expect(container.querySelector('[role="alert"]').textContent).toContain('phiên bản mới hơn');
  });

  it('can try again after the server failed', async () => {
    const answer = axios.get.getMockImplementation();
    axios.get.mockImplementation(async (url, options) => {
      if (url.endsWith('/players')) throw new Error('503');
      return answer(url, options);
    });
    await open(`/squad-maker${squadSearch(linked)}`);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Không tải được');

    axios.get.mockImplementation(answer);
    await click(button('Thử lại'));
    expect(roster()).toEqual(['Striker Card', 'Keeper Card']);
  });

  it('does not take the link along to the player list', async () => {
    await open(`/squad-maker${squadSearch(linked)}`);
    const links = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(links.filter((href) => href.includes('s='))).toEqual([]);

    await click(container.querySelector('.fco-brand'));
    expect(window.location.pathname + window.location.search).toBe('/players');
  });
});

describe('copying a squad link', () => {
  it('copies an address that opens the squad', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    saveSquad(draft);
    await open('/squad-maker');
    await click(button('Sao chép liên kết'));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/squad-maker${squadSearch(draft)}`);
    expect(button('Đã sao chép')).toBeDefined();
  });

  it('shows the address when the browser refuses to copy', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    window.prompt = vi.fn();
    saveSquad(draft);
    await open('/squad-maker');
    await click(button('Sao chép liên kết'));
    expect(window.prompt.mock.calls[0][1]).toBe(`${window.location.origin}/squad-maker${squadSearch(draft)}`);
  });

  it('offers no link for an empty squad', async () => {
    await open('/squad-maker');
    expect(button('Sao chép liên kết')).toBeUndefined();
  });
});
