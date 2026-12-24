import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSeasons } from './seasonSource.js';

const PNG = Buffer.alloc(24);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(PNG);
PNG.writeUInt32BE(540, 16);
PNG.writeUInt32BE(288, 20);

const option = (value, code, servers = 'vn kr') =>
  `<label server="${servers}" title="[ ${value.toUpperCase()} ] ${value}"><input name="season" value="${value}"><img class="badgedss y${code}"></label>`;
const css = (codes, name = 'badgedss') =>
  `.${name}{background-image:url(/sheet.png)}${codes.map((code) => `.${name}.y${code}{background-position:0 0;background-size:1800% 1200%}`).join('')}`;

function fakeClient({ options, pageCss = css([1, 2, 3]), fallbackCss = '', image = PNG }) {
  return {
    fetchText: async (path) => {
      if (path.startsWith('/fo4db')) return `<link rel="stylesheet" href="/lib.css"><link rel="stylesheet" href="/app.css">${options}`;
      if (path.endsWith('/app.css')) return pageCss;
      if (path.endsWith('badged.css')) return fallbackCss;
      return 'a{}';
    },
    fetchImage: async () => image,
  };
}

test('loadSeasons keeps only VN seasons and finds the sprite CSS linked in the page', async () => {
  const client = fakeClient({ options: option('one', 1) + option('two', 2, 'kr cn') });
  const result = await loadSeasons(client);
  assert.deepEqual(result.seasons.map((item) => item.value), ['one']);
  assert.equal(result.sheet.imageUrl, 'https://fifaaddict.com/sheet.png');
  assert.deepEqual(result.imageSize, { width: 540, height: 288 });
  assert.deepEqual(result.errors, []);
});

test('loadSeasons uses the second CSS source when the page CSS lacks a season', async () => {
  const client = fakeClient({ options: option('one', 1) + option('new', 9), pageCss: css([1]), fallbackCss: css([1, 9], 'badged') });
  const result = await loadSeasons(client);
  assert.deepEqual(result.errors, []);
  assert.ok(result.sheet.positions.has('9'));
});

test('loadSeasons reports sprite problems when no source covers every season', async () => {
  const result = await loadSeasons(fakeClient({ options: option('one', 1) + option('new', 9), pageCss: css([1]) }));
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /9/);
});
