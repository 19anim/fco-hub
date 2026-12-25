import test from 'node:test';
import assert from 'node:assert/strict';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import { CARDS_PER_SITEMAP, getPlayerSitemap } from './sitemap.controller.js';

const SITE = 'https://fcodaphim.netlify.app';

async function request(query) {
  const res = { statusCode: 200, headers: {}, body: '' };
  res.status = (code) => { res.statusCode = code; return res; };
  res.set = (headers) => { Object.assign(res.headers, headers); return res; };
  res.send = (body) => { res.body = body; return res; };
  await getPlayerSitemap({ query }, res);
  return res;
}

function mockCards(t, { total, cards = [] }) {
  const calls = {};
  t.mock.method(PlayerEnrichment, 'countDocuments', async (filter) => { calls.count = filter; return total; });
  t.mock.method(PlayerEnrichment, 'find', (filter, projection) => {
    Object.assign(calls, { filter, projection });
    const chain = {
      sort: (value) => { calls.sort = value; return chain; },
      skip: (value) => { calls.skip = value; return chain; },
      limit: (value) => { calls.limit = value; return chain; },
      lean: async () => cards,
    };
    return chain;
  });
  return calls;
}

test('without a page it lists one sitemap per batch of cards', async (t) => {
  mockCards(t, { total: CARDS_PER_SITEMAP * 2 + 1 });
  const res = await request({});

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['Content-Type'], /application\/xml/);
  assert.match(res.body, /<sitemapindex /);
  assert.deepEqual(
    [...res.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]),
    [1, 2, 3].map((page) => `${SITE}/sitemap-players.xml?page=${page}`)
  );
});

test('a page lists the address and last change of each card, in a stable order', async (t) => {
  const calls = mockCards(t, {
    total: 0,
    cards: [
      { _id: '6b2d117f1669aa9bade12900', lastDetailSyncedAt: new Date('2026-12-25T00:08:10Z') },
      { _id: '6b2d117f1669aa9bade12901' },
    ],
  });
  const res = await request({ page: '3' });

  assert.equal(res.statusCode, 200);
  assert.match(res.body, /<urlset /);
  assert.match(res.body, new RegExp(`<url><loc>${SITE}/players/6b2d117f1669aa9bade12900</loc><lastmod>2026-12-25</lastmod></url>`));
  assert.match(res.body, new RegExp(`<url><loc>${SITE}/players/6b2d117f1669aa9bade12901</loc></url>`));
  assert.deepEqual(calls.sort, { _id: 1 });
  assert.equal(calls.skip, CARDS_PER_SITEMAP * 2);
  assert.equal(calls.limit, CARDS_PER_SITEMAP);
});

test('only visible cards that already have their detail are listed', async (t) => {
  const calls = mockCards(t, { total: 1, cards: [{ _id: 'a' }] });
  await request({});
  await request({ page: '1' });

  const visible = { source: 'fifaaddict-vn', lastDetailSyncedAt: { $exists: true } };
  assert.deepEqual(calls.count, visible);
  assert.deepEqual(calls.filter, visible);
});

test('an unknown page is a 404 and is not kept in the CDN', async (t) => {
  mockCards(t, { total: 1, cards: [] });
  for (const page of ['0', '-1', 'abc', '1.5', '99', '99999999999999999999']) {
    const res = await request({ page });
    assert.equal(res.statusCode, 404, page);
    assert.equal(res.headers['Netlify-CDN-Cache-Control'], 'no-store');
  }
});

test('the CDN keeps each page apart', async (t) => {
  mockCards(t, { total: 1, cards: [{ _id: 'a' }] });
  const res = await request({ page: '1' });
  assert.equal(res.headers['Netlify-Vary'], 'query=page');
  assert.match(res.headers['Netlify-CDN-Cache-Control'], /s-maxage=\d+/);
});

test('a database failure is a 503 without details, so crawlers come back later', async (t) => {
  t.mock.method(PlayerEnrichment, 'countDocuments', async () => { throw new Error('secret-host unreachable'); });
  const res = await request({});
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['Netlify-CDN-Cache-Control'], 'no-store');
  assert.doesNotMatch(res.body, /secret-host/);
});
