import test from 'node:test';
import assert from 'node:assert/strict';
import { failureMarkdown, hideDatabase, missingSettings, summarize, toMarkdown } from './summary.js';

const report = () => ({
  dryRun: false,
  seconds: 750,
  seasons: { seasons: 143, added: ['26TOTY'], hidden: [], problems: [] },
  players: {
    totals: { cards: 92382, added: 12, changed: 340, missing: 3, hidden: 1, rejected: 0 },
    problems: [], pending: ['24'], aborted: '',
  },
  uic: { totals: { missing: 15, saved: 12, corrected: 1, left: 3 }, problems: [], aborted: '' },
  details: { totals: { queued: 3012, saved: 3010, failed: 2, left: 0 }, aborted: '' },
});

test('a clean run is ok and its numbers are counted once', () => {
  assert.deepEqual(summarize(report()), {
    ok: true,
    errors: [],
    processed: 95394,
    inserted: 12,
    updated: 3350,
    failed: 2,
    message: '92382 cards checked: 12 new, 340 changed, 1 hidden, 1 seasons left; 12 UICs added, 1 corrected, 3 left; 3010 details read, 2 failed, 0 left (750s)',
  });
});

test('problems of every stage make the run not ok', () => {
  const broken = report();
  broken.seasons = { problems: ['The season list is not usable'] };
  broken.players.problems = ['24: too many cards missing'];
  broken.uic.problems = ['Season 100: odd answer'];
  broken.details.aborted = 'Most cards have no traits';
  const { ok, errors } = summarize(broken);
  assert.equal(ok, false);
  assert.deepEqual(errors, ['The season list is not usable', '24: too many cards missing', 'Season 100: odd answer', 'Most cards have no traits']);
});

test('the run page shows the numbers, new seasons and problems', () => {
  const text = toMarkdown(report());
  assert.match(text, /^### Player sync finished\n/);
  assert.match(text, /\| Seasons \| 143 \|/);
  assert.match(text, /\| New seasons \| 26TOTY \|/);
  assert.match(text, /\| New cards \| 12 \|/);
  assert.match(text, /\| Cards without UIC \| 3 \|/);
  assert.match(text, /\| Details left \| 0 \|/);
  assert.doesNotMatch(text, /Problems/);

  const broken = report();
  broken.players.aborted = 'The source is down';
  assert.match(toMarkdown(broken), /^### Player sync finished with problems\n[\s\S]*- The source is down/);
  assert.match(toMarkdown({ ...report(), dryRun: true }), /Dry run: nothing was written/);
});

test('a stage that did not run, or failed before counting, has no rows', () => {
  const text = toMarkdown({ seconds: 5, seasons: { problems: ['no page'] } });
  assert.doesNotMatch(text, /\| (Seasons|Cards|UICs|Details)/);
  assert.match(text, /- no page/);
});

test('the public log never shows the database address', () => {
  const uri = 'mongodb+srv://someone:s3cret@cluster0.ab1cd.mongodb.net/fco?retryWrites=true';
  const text = hideDatabase(`cannot use ${uri}: getaddrinfo ENOTFOUND ac-x-shard-00-00.ab1cd.mongodb.net:27017`);
  assert.doesNotMatch(text, /someone|s3cret|ab1cd/);
  assert.match(text, /ENOTFOUND <database>/);
  assert.deepEqual(summarize({ seasons: { problems: ['no answer from a.ab1cd.mongodb.net:27017'] } }).errors, ['no answer from <database>']);
  assert.match(failureMarkdown(new Error(`querySrv ENOTFOUND _mongodb._tcp.cluster0.ab1cd.mongodb.net`)), /^### Player sync failed\n\nquerySrv ENOTFOUND <database>/);
});

test('empty settings are reported by name, Cloudinary only when images may be uploaded', () => {
  const all = { MONGODB_URI: 'x', CLOUDINARY_CLOUD_NAME: 'x', CLOUDINARY_API_KEY: 'x', CLOUDINARY_API_SECRET: 'x' };
  assert.deepEqual(missingSettings(all, { uploads: true }), []);
  // GitHub passes a secret that does not exist as an empty string.
  assert.deepEqual(missingSettings({ ...all, MONGODB_URI: '', CLOUDINARY_API_KEY: ' ' }, { uploads: true }), ['MONGODB_URI', 'CLOUDINARY_API_KEY']);
  assert.deepEqual(missingSettings({ MONGODB_URI: 'x' }, { uploads: false }), []);
  assert.deepEqual(missingSettings({ MONGODB_URI: 'x', CLOUDINARY_URL: 'x' }, { uploads: true }), []);
});
