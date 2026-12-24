// The only place that talks to FIFAAddict: token, speed limit, retries and the emergency stop.
import { SourceFormatError, parseCardPayload, parseListPayload, parseSearchPayload, parseTeamPayload } from './parsers.js';

// vn.fifaaddict.com does not resolve on every network; the main domain serves the same VN data.
export const BASE_URL = 'https://fifaaddict.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const TOKEN_LIFETIME_MS = 4 * 60 * 1000;
// The source accepts a token for two card details, then answers 401. Lists have no such limit.
const DETAILS_PER_TOKEN = 2;
const MAX_DETAIL_REFUSALS = 3;
const MAX_BACKOFF_MS = 60_000;
const SUCCESSES_TO_SPEED_UP = 100;

export class SourceUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SourceUnavailableError';
  }
}

class HttpError extends Error {
  constructor(status, url, retryAfterMs = 0) {
    super(`HTTP ${status} from ${url}`);
    this.name = 'HttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const readCookies = (response) => response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');

const isPermanent = (error) => error instanceof HttpError && error.status < 500 && ![401, 403, 408, 429].includes(error.status);

// A token that parallel requests share until it is old or refused.
function shareToken(load, now) {
  let token = null;
  let pending = null;
  return {
    async get() {
      if (token && now() - token.createdAt < TOKEN_LIFETIME_MS) return token;
      pending ??= load().then((fresh) => (token = fresh)).finally(() => { pending = null; });
      return pending;
    },
    drop(used) {
      if (token === used) token = null;
    },
  };
}

export function createSourceClient({
  fetch = globalThis.fetch,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ratePerSecond = 4,
  maxConcurrency = 3,
  maxAttempts = 5,
  maxConsecutiveErrors = 10,
  timeoutMs = 20_000,
} = {}) {
  const stats = { requests: 0, retries: 0 };
  const waiting = [];
  let open = 0;
  let nextStart = 0;
  let throttled = false;
  let successesInARow = 0;
  let errorsInARow = 0;
  let detailToken = null;
  let lastTokenKey = 0;

  async function acquire() {
    while (open >= (throttled ? 1 : maxConcurrency)) {
      await new Promise((resolve) => waiting.push(resolve));
    }
    open += 1;
  }

  function release() {
    open -= 1;
    // Wake everyone: how many may continue depends on whether we are throttled now.
    waiting.splice(0).forEach((resolve) => resolve());
  }

  async function waitForTurn() {
    const start = Math.max(now(), nextStart);
    nextStart = start + 1000 / (throttled ? 1 : ratePerSecond);
    if (start > now()) await sleep(start - now());
  }

  function assertAvailable() {
    if (errorsInARow >= maxConsecutiveErrors) {
      throw new SourceUnavailableError(`Stopped after ${errorsInARow} failed requests in a row`);
    }
  }

  // One HTTP request. `read` turns the response into the result, so a broken body counts as a failure too.
  async function send(url, { body, headers }, read) {
    await acquire();
    try {
      await waitForTurn();
      assertAvailable();
      stats.requests += 1;
      const response = await fetch(url, {
        ...(body ? { method: 'POST', body } : {}),
        headers: { 'User-Agent': USER_AGENT, Referer: `${BASE_URL}/fo4db`, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const notChanged = response.status === 304 && 'If-None-Match' in headers;
      if (!response.ok && !notChanged) {
        throw new HttpError(response.status, url, (Number(response.headers.get('retry-after')) || 0) * 1000);
      }
      const result = await read(response);
      errorsInARow = 0;
      successesInARow += 1;
      if (throttled && successesInARow >= SUCCESSES_TO_SPEED_UP) throttled = false;
      return result;
    } catch (error) {
      if (!(error instanceof SourceUnavailableError) && !isPermanent(error)) {
        errorsInARow += 1;
        successesInARow = 0;
      }
      throw error;
    } finally {
      release();
    }
  }

  async function requestToken() {
    // The source derives the token from this key: the same key would return a token that is already in use.
    lastTokenKey = Math.max(now(), lastTokenKey + 1);
    const url = `${BASE_URL}/api2?rq=araiwa&t=${lastTokenKey.toString(36)}`;
    return send(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }, async (response) => {
      const value = (await response.text()).trim();
      if (!value || value.length > 500) throw new SourceFormatError('The source returned no usable token');
      return { headers: { 'X-ARAIWA': value, Cookie: readCookies(response) }, createdAt: now() };
    });
  }

  async function requestSearchToken() {
    return send(`${BASE_URL}/fco-squadmaker/api_bootstrap.php?lang=vn`, { headers: {} }, async (response) => {
      const value = (await response.text()).match(/requestToken"\s*:\s*"([a-z0-9]+)"/i)?.[1];
      if (!value) throw new SourceFormatError('The squad maker returned no usable token');
      return { headers: { 'X-Squadmaker-Token': value, Cookie: readCookies(response) }, createdAt: now() };
    });
  }

  const listToken = shareToken(requestToken, now);
  const searchToken = shareToken(requestSearchToken, now);

  async function getDetailToken() {
    if (!detailToken || detailToken.uses >= DETAILS_PER_TOKEN || now() - detailToken.createdAt >= TOKEN_LIFETIME_MS) {
      detailToken = { uses: 0, createdAt: now(), request: requestToken() };
    }
    const own = detailToken;
    own.uses += 1;
    try {
      own.token = await own.request;
      return own.token;
    } catch (error) {
      if (detailToken === own) detailToken = null;
      throw error;
    }
  }

  async function request(path, { read, body, withToken = null, maxRefusals = Infinity, extraHeaders = {} }) {
    const url = new URL(path, BASE_URL).href;
    for (let attempt = 1; ; attempt += 1) {
      let used = null;
      try {
        assertAvailable();
        const headers = { ...extraHeaders };
        if (withToken) {
          used = await withToken();
          Object.assign(headers, { 'X-Requested-With': 'XMLHttpRequest' }, used.headers);
        }
        return await send(url, { body, headers }, read);
      } catch (error) {
        // The token may have expired; another request may already have replaced it.
        listToken.drop(used);
        searchToken.drop(used);
        if (used && detailToken?.token === used) detailToken = null;
        // A first 403 usually means an old token. A repeated one, or a 429, means we are too fast.
        if (error.status === 429 || (error.status === 403 && attempt > 1)) throttled = true;
        if (error.status === 401 && attempt >= maxRefusals) throw error;
        if (error instanceof SourceUnavailableError || isPermanent(error) || attempt >= maxAttempts) throw error;
        assertAvailable();
        stats.retries += 1;
        await sleep(Math.max(error.retryAfterMs || 0, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (attempt - 1))));
      }
    }
  }

  return {
    fetchText: (path) => request(path, { read: (response) => response.text() }),

    fetchImage: (path) => request(path, { read: async (response) => Buffer.from(await response.arrayBuffer()) }),

    // Skips the download when the source says that the image with this etag is still current.
    fetchImageIfChanged: (path, etag) => request(path, {
      extraHeaders: etag ? { 'If-None-Match': etag } : {},
      read: async (response) => (response.status === 304
        ? { changed: false }
        : { changed: true, buffer: Buffer.from(await response.arrayBuffer()), etag: response.headers.get('etag') || '' }),
    }),

    // Returns at most 100 raw rows; the source offers no paging, so callers must narrow the filters.
    listCards({ season, ovr, height, pos }) {
      const query = new URLSearchParams({ q: 'fo4db', sv: 'vn', locale: 'vn', class: season, spos: `ovr_${ovr[0]}-${ovr[1]}` });
      if (height) query.set('height', `${height[0]}-${height[1]}`);
      if (pos) query.set('pos', pos);
      return request(`/api2?${query}`, { withToken: listToken.get, read: async (response) => parseListPayload(await response.text()) });
    },

    // The same filters as `listCards`, but `season` is the season code. Returns at most 99 rows: { uid, uic, attrB }.
    searchCards({ season, ovr, height, pos }) {
      const body = new URLSearchParams({ season_ids: season, servers: 'vn', min_ovr: ovr[0], max_ovr: ovr[1] });
      if (height) {
        body.set('min_height', height[0]);
        body.set('max_height', height[1]);
      }
      if (pos) body.set('positions', pos.toUpperCase());
      return request('/fco-squadmaker/api_search.php', {
        withToken: searchToken.get,
        body,
        read: async (response) => parseSearchPayload(await response.text(), season),
      });
    },

    listTeams(leagueSlug) {
      const query = new URLSearchParams({ q: 'fo4info', league: leagueSlug, locale: 'vn' });
      return request(`/api2?${query}`, { withToken: listToken.get, read: async (response) => parseTeamPayload(await response.text()) });
    },

    // The team colors of a squad, as the squad maker calculates them.
    fetchTeamColor: (payload) => request('/fco-squadmaker/api_team_color.php', {
      withToken: searchToken.get,
      extraHeaders: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload),
      read: (response) => response.json(),
    }),

    // Everything the source knows about one card. It also answers 401 for a card that no longer exists.
    async fetchCard(uid) {
      return request(`/api2?fo4pid=pid${encodeURIComponent(uid)}&locale=vn`, {
        withToken: getDetailToken,
        maxRefusals: MAX_DETAIL_REFUSALS,
        read: async (response) => parseCardPayload(await response.text()),
      });
    },

    stats: () => ({ ...stats, throttled }),
  };
}
