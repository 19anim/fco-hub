import test from 'node:test';
import assert from 'node:assert/strict';
import FCOCrawler from './fcoCrawler.js';
import { runEventScan, syncScannedEvents, vietnamDay } from './eventScanSync.js';

const CATEGORY = 'https://fconline.garena.vn/tin-tuc/su-kien/';
const article = (path) => `<a class="st-news__post" href="https://fconline.garena.vn/${path}/">x</a>`;
const page = (title, body) => `<html><head><title>${title}</title></head><body>${body}</body></html>`;

function crawlerWith(pages, rendered = async () => '') {
  const crawler = new FCOCrawler();
  crawler.getString = async (url) => (url in pages ? pages[url] : '');
  crawler.getRenderedGuidanceText = rendered;
  return crawler;
}

const categoryPages = (first) => ({
  [CATEGORY]: first,
  [`${CATEGORY}?paged=2`]: article('old'),
  [`${CATEGORY}?paged=3`]: article('old'),
  'https://fconline.garena.vn/old/': page('Quy định', 'x'),
});
const labels = (text, today) => new FCOCrawler().getDateRanges(text, new Date(today)).map((range) => range.label);

test('dates are stored as UTC midnight on every machine', () => {
  const [range] = new FCOCrawler().getDateRanges('Từ ngày 24.12.2026 đến 30.12.2026');
  assert.equal(range.start.toISOString(), '2026-12-24T00:00:00.000Z');
  assert.equal(range.end.toISOString(), '2026-12-30T00:00:00.000Z');
});

test('a range over New Year gets the right years', () => {
  assert.deepEqual(labels('Từ ngày 25.12 đến 05.01.2027', '2026-12-26'), ['25.12.2026 - 05.01.2027']);
  assert.deepEqual(labels('Từ ngày 25.12.2026 đến 05.01', '2026-12-26'), ['25.12.2026 - 05.01.2027']);
  assert.deepEqual(labels('Từ ngày 25.12 đến 05.01', '2026-12-26'), ['25.12.2026 - 05.01.2027']);
  assert.deepEqual(labels('Từ ngày 25.12 đến 05.01', '2027-01-03'), ['25.12.2026 - 05.01.2027']);
  assert.deepEqual(labels('Từ ngày 02.01 đến 05.01', '2026-12-29'), ['02.01.2027 - 05.01.2027']);
  assert.deepEqual(labels('Từ ngày 20.12 đến 31.12', '2027-01-03'), ['20.12.2026 - 31.12.2026']);
});

test('the current day is the day in Vietnam', () => {
  assert.equal(vietnamDay(new Date('2026-12-24T16:59:00Z')).toISOString(), '2026-12-24T00:00:00.000Z');
  assert.equal(vietnamDay(new Date('2026-12-24T17:00:00Z')).toISOString(), '2026-12-25T00:00:00.000Z');
});

test('an event is found from its first to its last day in Vietnam', async () => {
  const pages = {
    ...categoryPages(article('nap')),
    'https://fconline.garena.vn/nap/': page('Nạp', 'Từ ngày 24.12.2026 đến 25.12.2026'),
  };
  const found = async (now) => (await crawlerWith(pages).getEvents(new Date(now))).length;
  assert.equal(await found('2026-12-23T16:00:00Z'), 0);
  assert.equal(await found('2026-12-23T17:30:00Z'), 1);
  assert.equal(await found('2026-12-25T16:30:00Z'), 1);
  assert.equal(await found('2026-12-25T17:30:00Z'), 0);
});

test('http and https links are one event, and its page is read once', async () => {
  let renders = 0;
  const crawler = crawlerWith({
    ...categoryPages(article('a') + article('b')),
    'https://fconline.garena.vn/a/': page('Sự kiện A', '<a href="http://skht.fconline.garena.vn/">x</a>'),
    'https://fconline.garena.vn/b/': page('Sự kiện B', '<a href="https://skht.fconline.garena.vn/">x</a>'),
    'https://skht.fconline.garena.vn/': '<div id="app"></div>',
  }, async () => { renders += 1; return 'Thời gian: 10.12.2026 - 31.12.2026'; });
  const events = await crawler.getEvents(new Date('2026-12-25T00:00:00Z'));
  assert.deepEqual(events.map((event) => [event.launchUrl, event.dateLabel]), [
    ['https://skht.fconline.garena.vn/', '10.12.2026 - 31.12.2026'],
  ]);
  assert.equal(renders, 1);
});

test('an event whose page could not be read says so', async () => {
  const pages = {
    ...categoryPages(article('a')),
    'https://fconline.garena.vn/a/': page('Sự kiện A', '<a href="https://skht.fconline.garena.vn/">x</a>'),
    'https://skht.fconline.garena.vn/': '<div id="app"></div>',
  };
  const now = new Date('2026-12-25T00:00:00Z');
  const [unread] = await crawlerWith(pages, async () => null).getEvents(now);
  assert.equal(unread.datesUnread, true);
  const [read] = await crawlerWith(pages, async () => 'Không có ngày').getEvents(now);
  assert.ok(!read.datesUnread);
});

test('a list page or an article that cannot be read makes the scan incomplete', async () => {
  const now = new Date('2026-12-25T00:00:00Z');
  const pages = {
    ...categoryPages(article('nap')),
    'https://fconline.garena.vn/nap/': page('Nạp', '24.12.2026 - 26.12.2026'),
  };
  const unreadFor = async (changes) => {
    const crawler = crawlerWith({ ...pages, ...changes });
    await crawler.getEvents(now);
    return crawler.unread;
  };
  assert.deepEqual(await unreadFor({}), []);
  assert.deepEqual(await unreadFor({ [`${CATEGORY}?paged=2`]: '' }), [`${CATEGORY}?paged=2`]);
  // A page without a single article means that the site was rebuilt.
  assert.deepEqual(await unreadFor({ [CATEGORY]: '<div>new design</div>' }), [CATEGORY]);
  assert.deepEqual(await unreadFor({ 'https://fconline.garena.vn/nap/': '' }), ['https://fconline.garena.vn/nap/']);
  assert.deepEqual(await unreadFor({ 'https://fconline.garena.vn/nap/': null }), [], 'a removed article is not a failure');
});

test('reading a page: errors are tried again, a removed page is null', async () => {
  const read = async (...answers) => {
    const crawler = new FCOCrawler();
    let calls = 0;
    crawler.retryDelayMs = 0;
    crawler.httpClient = { get: async () => {
      const answer = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      if (typeof answer === 'string') return { data: answer };
      throw Object.assign(new Error(`status ${answer}`), answer ? { response: { status: answer } } : {});
    } };
    return [await crawler.getString(CATEGORY), calls];
  };
  assert.deepEqual(await read(503, 0, 'ok'), ['ok', 3]);
  assert.deepEqual(await read(503), ['', 3]);
  assert.deepEqual(await read(404), [null, 1]);
  assert.deepEqual(await read(403), ['', 1]);
});

function fakeEvents() {
  const calls = [];
  return {
    calls,
    bulkWrite: async (operations) => { calls.push(['write', operations]); },
    updateMany: async (filter, update) => { calls.push(['many', filter, update]); },
  };
}
const writtenBy = (Event) => Event.calls.find(([name]) => name === 'write')[1][0].updateOne.update;
const unknown = { title: 'A', sourceUrl: 's', launchUrl: 'l', dateLabel: 'No public end date found', status: 'Unknown' };

test('an event without dates loses the dates of its last season', async () => {
  const Event = fakeEvents();
  await syncScannedEvents(Event, [unknown]);
  assert.deepEqual(writtenBy(Event).$unset, { startDate: 1, endDate: 1 });
});

test('an event whose page could not be read keeps the dates that are stored', async () => {
  const Event = fakeEvents();
  await syncScannedEvents(Event, [{ ...unknown, datesUnread: true }]);
  const update = writtenBy(Event);
  assert.equal(update.$unset, undefined);
  for (const field of ['status', 'dateLabel', 'datesUnread']) assert.ok(!(field in update.$set), field);
  assert.deepEqual(update.$setOnInsert, { dateLabel: 'No public end date found', status: 'Unknown' });
});

test('an incomplete scan never counts an event as missing', async () => {
  const Event = fakeEvents();
  const crawler = { getEvents: async () => [unknown], unread: ['page 2'], problems: [] };
  const result = await runEventScan({ crawler, Event, now: new Date('2026-12-25T18:00:00Z') });
  assert.deepEqual(result, { total: 1, active: 0, problems: ['Could not read page 2'] });
  assert.ok(!Event.calls.some(([, , update]) => update?.$inc));
  // The last day counts: an event that ends on the 26th in Vietnam is still active now.
  assert.deepEqual(Event.calls.at(-1), [
    'many', { endDate: { $lt: new Date('2026-12-26T00:00:00Z') }, status: 'Active' }, { $set: { status: 'Expired' } },
  ]);
});

test('a scan that finds nothing is a problem, not an empty list', async () => {
  const crawler = { getEvents: async () => [], unread: [], problems: [] };
  assert.match((await runEventScan({ crawler, Event: fakeEvents() })).problems[0], /No events found/);
});
