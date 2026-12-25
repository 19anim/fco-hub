import axios from 'axios';
import { API_BASE } from '../config/api';

const api = axios.create({ baseURL: `${API_BASE}/admin/price-resets`, withCredentials: true });

export const adminPriceResets = {
  list: () => api.get('/').then((response) => response.data.data.seasons),
  getSeason: (season) => api.get(`/${encodeURIComponent(season)}`).then((response) => response.data.data),
  setHidden: (season, hidden) => api.patch(`/${encodeURIComponent(season)}`, { hidden }),
  // `minute` is 0-119 in the two-hour cycle, or null to remove the anchor.
  setAnchor: (season, uic, minute) => api.put(`/${encodeURIComponent(season)}/anchors/${encodeURIComponent(uic)}`, { minute }),
};
