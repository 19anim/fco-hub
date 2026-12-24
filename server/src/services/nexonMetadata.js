import axios from 'axios';

const NEXON_STATIC_BASE = 'https://open.api.nexon.com/static/fconline/meta';

async function fetchJson(path) {
  const response = await axios.get(`${NEXON_STATIC_BASE}/${path}`, {
    responseType: 'json',
    timeout: 30000,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'fco-hub/1.0',
    },
  });
  return response.data;
}

// Name and badge of every season as Nexon knows them, for seasons that have none of their own.
export async function getNexonSeasons() {
  const seasons = await fetchJson('seasonid.json');
  return seasons.map((season) => ({
    seasonId: Number(season.seasonId),
    seasonName: season.className,
    seasonImg: season.seasonImg,
  }));
}
