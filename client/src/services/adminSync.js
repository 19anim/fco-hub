import axios from 'axios';
import { API_BASE } from '../config/api';

const api = axios.create({ baseURL: API_BASE, withCredentials: true });

export const adminSync = {
  getStatus: () => api.get('/admin/sync').then((response) => response.data.data),
  start: (job) => api.post(`/admin/sync/${job}/run`).then((response) => response.data.message),
  backfillUic: () => api.post('/enrichment/fifaaddict/backfill-uic', { limit: 0 }).then((response) => response.data.message),
};
