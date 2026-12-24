import test from 'node:test';
import assert from 'node:assert/strict';
import { createSourceClient } from './sourceClient.js';

const list = (rows = []) => new Response(JSON.stringify({ db: rows }));
const status = (code, headers) => new Response('no', { status: code, headers });

// Fake clock and fake source. `reply(url, callNumber)` answers everything except the token request.
function setup(reply, options = {}) {
  let time = 1_000_000;
  let tokens = 0;
  const calls = [];
  const client = createSourceClient({
    now: () => time,
    sleep: async (ms) => { time += ms; },
    fetch: async (input, init) => {
      const url = new URL(input);
      const call = { url, method: init.method, headers: init.headers, body: init.body, at: time };
      if (url.searchParams.get('rq') === 'araiwa') {
        tokens += 1;
        const headers = new Headers();
        headers.append('set-cookie', `sid=${tokens}; path=/`);
        headers.append('set-cookie', 'lang=vn; path=/');
        return new Response(` token-${tokens} `, { headers });
      }
      calls.push(call);
      return reply(url, calls.length, call);
    },
    ...options,
  });
  return { client, calls, tokenCount: () => tokens, advance: (ms) => { time += ms; } };
}

test('listCards sends the filters, the token and its cookies', async () => {
  const { client, calls } = setup(() => list([{ uid: 'a' }]));
  const rows = await client.listCards({ season: '26pl', ovr: [60, 70], height: [176, 180], pos: 'st' });

  assert.deepEqual(rows, [{ uid: 'a' }]);
  const { url, headers } = calls[0];
  assert.equal(url.pathname, '/api2');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    q: 'fo4db', sv: 'vn', locale: 'vn', class: '26pl', spos: 'ovr_60-70', height: '176-180', pos: 'st',
  });
  assert.equal(headers['X-ARAIWA'], 'token-1');
  assert.equal(headers.Cookie, 'sid=1; lang=vn');
});

test('listCards leaves out filters that were not asked for', async () => {
  const { client, calls } = setup(() => list());
  await client.listCards({ season: '24', ovr: [1, 200] });
  assert.equal(calls[0].url.searchParams.has('pos'), false);
  assert.equal(calls[0].url.searchParams.has('height'), false);
});

test('fetchCard asks for one card with the token and refuses an incomplete answer', async () => {
  const { client, calls } = setup((_, call) => new Response(call === 1 ? '{"db":{"uid":"abc"},"attr":{"stamina":{"value":60}}}' : '{"db":{}}'), { maxAttempts: 1 });
  assert.equal((await client.fetchCard('abc')).db.uid, 'abc');
  assert.equal(calls[0].url.searchParams.get('fo4pid'), 'pidabc');
  assert.equal(calls[0].headers['X-ARAIWA'], 'token-1');
  await assert.rejects(client.fetchCard('abc'), { name: 'SourceFormatError' });
});

test('the token is shared by parallel requests and renewed when it gets old', async () => {
  const { client, tokenCount, advance } = setup(() => list());
  await Promise.all([1, 2, 3].map(() => client.listCards({ season: '24', ovr: [1, 2] })));
  assert.equal(tokenCount(), 1);
  advance(5 * 60 * 1000);
  await client.listCards({ season: '24', ovr: [1, 2] });
  assert.equal(tokenCount(), 2);
});

test('a 403 renews the token and repeats the request', async () => {
  const { client, calls, tokenCount } = setup((_, call) => (call === 1 ? status(403) : list([{ uid: 'a' }])));
  assert.equal((await client.listCards({ season: '24', ovr: [1, 2] })).length, 1);
  assert.equal(tokenCount(), 2);
  assert.equal(calls[1].headers['X-ARAIWA'], 'token-2');
});

test('requests start at most ratePerSecond times a second', async () => {
  const { client, calls } = setup(() => list(), { ratePerSecond: 4 });
  for (let index = 0; index < 5; index += 1) await client.listCards({ season: '24', ovr: [1, 2] });
  const gaps = calls.slice(1).map((call, index) => call.at - calls[index].at);
  assert.ok(gaps.every((gap) => gap >= 250), String(gaps));
});

test('no more than maxConcurrency requests are open at once', async () => {
  let open = 0;
  let most = 0;
  const { client } = setup(async () => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    open -= 1;
    return list();
  }, { maxConcurrency: 3 });
  await Promise.all(Array.from({ length: 9 }, () => client.listCards({ season: '24', ovr: [1, 2] })));
  assert.equal(most, 3);
});

test('a 429 waits as long as Retry-After asks and then slows down', async () => {
  const { client, calls } = setup((_, call) => (call === 1 ? status(429, { 'retry-after': '30' }) : list()));
  await client.listCards({ season: '24', ovr: [1, 2] });
  await client.listCards({ season: '24', ovr: [1, 2] });
  assert.ok(calls[1].at - calls[0].at >= 30_000);
  assert.ok(calls[2].at - calls[1].at >= 1000);
  assert.equal(client.stats().throttled, true);
});

test('normal speed returns after enough good answers', async () => {
  const { client } = setup((_, call) => (call === 1 ? status(429) : list()));
  for (let index = 0; index < 101; index += 1) await client.listCards({ season: '24', ovr: [1, 2] });
  assert.equal(client.stats().throttled, false);
});

test('server errors, network errors and broken JSON are retried', async () => {
  const { client } = setup((_, call) => {
    if (call === 1) return status(502);
    if (call === 2) throw new TypeError('fetch failed');
    if (call === 3) return new Response('<html>');
    return list([{ uid: 'a' }]);
  });
  assert.equal((await client.listCards({ season: '24', ovr: [1, 2] })).length, 1);
  assert.equal(client.stats().retries, 3);
});

test('a missing page is not retried', async () => {
  const { client, calls } = setup(() => status(404));
  await assert.rejects(client.fetchText('/gone'), /404/);
  assert.equal(calls.length, 1);
});

test('the client gives up on one request after maxAttempts', async () => {
  const { client, calls } = setup(() => status(500), { maxAttempts: 3 });
  await assert.rejects(client.fetchText('/x'), /500/);
  assert.equal(calls.length, 3);
});

test('too many failures in a row stop the whole run without further requests', async () => {
  const { client, calls } = setup(() => status(500), { maxAttempts: 3, maxConsecutiveErrors: 5 });
  await assert.rejects(client.fetchText('/x'));
  await assert.rejects(client.fetchText('/y'), { name: 'SourceUnavailableError' });
  assert.equal(calls.length, 5);
  await assert.rejects(client.fetchText('/z'), { name: 'SourceUnavailableError' });
  assert.equal(calls.length, 5);
});

test('fetchText needs no token and fetchImage returns bytes', async () => {
  const { client, tokenCount } = setup((url) => (url.pathname === '/a.png' ? new Response(new Uint8Array([1, 2])) : new Response('body{}')));
  assert.equal(await client.fetchText('/a.css'), 'body{}');
  assert.deepEqual([...await client.fetchImage('https://cdn.test/a.png')], [1, 2]);
  assert.equal(tokenCount(), 0);
});

test('an empty token is an error, not a request without protection', async () => {
  const client = createSourceClient({ now: () => 0, sleep: async () => {}, maxAttempts: 2, fetch: async () => new Response('') });
  await assert.rejects(client.listCards({ season: '24', ovr: [1, 2] }), /token/i);
});

test('fetchImageIfChanged sends the etag and understands "not changed"', async () => {
  const { client, calls } = setup((_, call) => (call === 1
    ? new Response(new Uint8Array([7]), { headers: { etag: '"a"' } })
    : new Response(null, { status: 304 })));
  const first = await client.fetchImageIfChanged('/c1.png');
  assert.deepEqual([first.changed, [...first.buffer], first.etag], [true, [7], '"a"']);
  assert.equal(calls[0].headers['If-None-Match'], undefined);
  assert.deepEqual(await client.fetchImageIfChanged('/c1.png', '"a"'), { changed: false });
  assert.equal(calls[1].headers['If-None-Match'], '"a"');
});

const cardDetail = () => new Response(JSON.stringify({ db: { uid: 'a' }, attr: {} }));

test('a token is used for two card details, then a new one is requested', async () => {
  const { client, calls, tokenCount } = setup(cardDetail);
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((uid) => client.fetchCard(uid)));
  const uses = {};
  for (const { headers } of calls) uses[headers['X-ARAIWA']] = (uses[headers['X-ARAIWA']] || 0) + 1;
  assert.deepEqual(Object.values(uses).sort(), [1, 2, 2]);
  assert.equal(tokenCount(), 3);
  assert.equal(client.stats().retries, 0);
});

test('token requests of the same moment have different keys, or the source returns the same token', async () => {
  const keys = [];
  const client = createSourceClient({
    now: () => 1_000_000,
    sleep: async () => {},
    fetch: async (url) => {
      const key = new URL(url).searchParams.get('t');
      if (!key) return cardDetail();
      keys.push(key);
      return new Response('token');
    },
  });
  await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((uid) => client.fetchCard(uid)));
  assert.equal(keys.length, 3);
  assert.equal(new Set(keys).size, 3);
});

test('a card refused with three fresh tokens is given up at once', async () => {
  const { client, calls } = setup(() => status(401));
  await assert.rejects(client.fetchCard('gone'), /HTTP 401/);
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map((call) => call.headers['X-ARAIWA'])).size, 3);
});

test('a failed token request does not block the next card', async () => {
  let fail = true;
  const { client } = setup(cardDetail, {
    maxAttempts: 1,
    fetch: async (url) => {
      if (!String(url).includes('araiwa')) return cardDetail();
      return fail ? status(500) : new Response('token');
    },
  });
  await assert.rejects(client.fetchCard('a'), /HTTP 500/);
  fail = false;
  assert.equal((await client.fetchCard('a')).db.uid, 'a');
});

const bootstrap = (value) => new Response(`window.X={"requestToken":"${value}"}`, { headers: { 'set-cookie': `squadmaker_rt=${value}; path=/` } });
const searchResult = () => new Response('{"results":[{"uid":"a","uic":"pele","year":100,"ovr":97}]}');
const isBootstrap = (url) => url.pathname === '/fco-squadmaker/api_bootstrap.php';

test('searchCards posts the filters with the token of the search page', async () => {
  const { client, calls } = setup((url) => (isBootstrap(url) ? bootstrap('abc1') : searchResult()));
  const rows = await client.searchCards({ season: '100', ovr: [60, 70], height: [176, 180], pos: 'st' });
  assert.deepEqual(rows, [{ uid: 'a', uic: 'pele', attrB: 100 }]);
  await client.searchCards({ season: '100', ovr: [60, 60] });

  assert.equal(calls.length, 3);
  const [, first, second] = calls;
  assert.equal(first.url.pathname, '/fco-squadmaker/api_search.php');
  assert.equal(first.method, 'POST');
  assert.equal(first.headers['X-Squadmaker-Token'], 'abc1');
  assert.equal(first.headers.Cookie, 'squadmaker_rt=abc1');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(first.body)), {
    season_ids: '100', servers: 'vn', min_ovr: '60', max_ovr: '70', min_height: '176', max_height: '180', positions: 'ST',
  });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(second.body)), {
    season_ids: '100', servers: 'vn', min_ovr: '60', max_ovr: '60',
  });
});

test('parallel searches share a token, a refused search gets a new one', async () => {
  let tokens = 0;
  const { client } = setup((url, _, { headers }) => {
    if (isBootstrap(url)) {
      tokens += 1;
      return bootstrap(`abc${tokens}`);
    }
    return headers['X-Squadmaker-Token'] === 'abc1' ? status(403) : searchResult();
  });
  const results = await Promise.all([60, 61, 62].map((ovr) => client.searchCards({ season: '100', ovr: [ovr, ovr] })));
  assert.deepEqual(results.map((rows) => rows.length), [1, 1, 1]);
  assert.equal(tokens, 2);
});

test('fetchTeamColor posts the squad as JSON', async () => {
  const { client, calls } = setup((url) => (isBootstrap(url) ? bootstrap('abc1') : new Response('{"ok":true}')));
  const squad = { players: [{ slot_id: 's1', uid: 'a', uic: 'pele' }] };
  assert.deepEqual(await client.fetchTeamColor(squad), { ok: true });
  const { url, method, headers, body } = calls[1];
  assert.equal(url.pathname, '/fco-squadmaker/api_team_color.php');
  assert.equal(method, 'POST');
  assert.match(headers['Content-Type'], /^application\/json/);
  assert.equal(headers['X-Squadmaker-Token'], 'abc1');
  assert.deepEqual(JSON.parse(body), squad);
});
