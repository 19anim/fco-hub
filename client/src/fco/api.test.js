import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { fetchPlayerDetail, fetchPlayersByIds } from './api.js';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

describe('fetchPlayerDetail', () => {
  it('preserves every related season returned by the server', async () => {
    const relatedSeasons = Array.from({ length: 12 }, (_, index) => ({
      _id: `related-${index + 1}`,
      name: `Related ${index + 1}`,
      seasonId: 2026 - index,
      overall: 100 - index,
    }));

    axios.get.mockResolvedValueOnce({
      data: {
        data: {
          player: { _id: 'current', name: 'Current', overall: 100 },
          enrichment: { displayNameVi: 'Current', overall: 100 },
          relatedSeasons,
        },
      },
    });

    const detail = await fetchPlayerDetail('current');

    expect(detail.related).toHaveLength(12);
    expect(detail.related.map((player) => player.id)).toEqual(relatedSeasons.map((player) => player._id));
  });
});

describe('fetchPlayersByIds', () => {
  const ids = Array.from({ length: 250 }, (_, index) => `card-${index}`);

  beforeEach(() => axios.get.mockReset());

  it('asks for exactly the given cards, at most 100 per request', async () => {
    axios.get.mockResolvedValue({ data: { data: [] } });

    await fetchPlayersByIds(ids);

    const requested = axios.get.mock.calls.map(([, { params }]) => params);
    expect(requested.map((params) => params.ids.split(',').length)).toEqual([100, 100, 50]);
    expect(requested.flatMap((params) => params.ids.split(','))).toEqual(ids);
    expect(requested.every((params) => params.limit === 100)).toBe(true);
  });

  it('puts the cards of all requests in one order, highest OVR first', async () => {
    const card = (id, overall) => ({ _id: id, enrichment: { displayNameVi: id, overall } });
    axios.get
      .mockResolvedValueOnce({ data: { data: [card('a', 120), card('b', 70)] } })
      .mockResolvedValueOnce({ data: { data: [card('c', 95)] } })
      .mockResolvedValueOnce({ data: { data: [] } });

    const players = await fetchPlayersByIds(ids);

    expect(players.map((player) => player.id)).toEqual(['a', 'c', 'b']);
  });
});
