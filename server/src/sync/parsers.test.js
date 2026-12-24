import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findStylesheetUrls,
  parseCardRow,
  parseListPayload,
  parsePngSize,
  parsePrice,
  parseSearchPayload,
  parseSeasonOptions,
  parseSpriteSheet,
  parseTeamPayload,
} from './parsers.js';

const label = ({ servers = 'th vn kr cn', title, value, css }) =>
  `<label server="${servers}" title="${title}" class="foinputcheck" data-v-1><input type="checkbox" name="season" value="${value}"><b><img src="blank.png" class="badgedss ${css}"><u>x</u></b><!----></label>`;

test('parseSeasonOptions reads code, name and servers from the filter labels', () => {
  const html = `<form>${label({ title: '[ ICONTM ] ICON THE MOMENT', value: 'icontm', css: 'y100' })}
    ${label({ servers: 'kr cn', title: '[ 26UP ] 26 Undroppable Player', value: '26up', css: 'y878' })}</form>`;

  assert.deepEqual(parseSeasonOptions(html), [
    { value: 'icontm', code: '100', shortName: 'ICONTM', name: 'ICON THE MOMENT', title: '[ ICONTM ] ICON THE MOMENT', servers: ['th', 'vn', 'kr', 'cn'], sortOrder: 0 },
    { value: '26up', code: '878', shortName: '26UP', name: '26 Undroppable Player', title: '[ 26UP ] 26 Undroppable Player', servers: ['kr', 'cn'], sortOrder: 1 },
  ]);
});

test('parseSeasonOptions does not depend on tag nesting or on the badge class name', () => {
  const html = '<div server="vn" title="[ SPT ] Spartan"><span class="new-badge y867 big"></span><p><input name="season" value="spt"></p></div>';
  const [season] = parseSeasonOptions(html);
  assert.equal(season.code, '867');
  assert.equal(season.shortName, 'SPT');
  assert.deepEqual(season.servers, ['vn']);
});

test('parseSeasonOptions keeps a season without a code so that validation can report it', () => {
  const html = '<label server="vn" title="[ NEW ] New"><input name="season" value="new"></label>';
  assert.equal(parseSeasonOptions(html)[0].code, '');
});

test('parseSeasonOptions ignores repeated options', () => {
  const one = label({ title: '[ A ] A', value: 'a', css: 'y1' });
  assert.equal(parseSeasonOptions(one + one).length, 1);
});

test('findStylesheetUrls returns absolute unique URLs in page order', () => {
  const html = `<link rel="preload" as="style" href="/a.css"><link rel="stylesheet" href="/a.css">
    <link data-n-head="ssr" rel="stylesheet" href="//cdn.test/b.css"><link rel="icon" href="/x.png">`;
  assert.deepEqual(findStylesheetUrls(html, 'https://site.test/fo4db'), ['https://site.test/a.css', 'https://cdn.test/b.css']);
});

test('parseSpriteSheet reads the image and the position of each season code', () => {
  const css = `.x{color:red}.badgedss{background-image:url(https://site.test/img/b447.png);background-repeat:no-repeat}
    .badgedss.y100{background-position:0 0;background-size:1800% 1200%}.badgedss.y101{background-position:5.88235% 0;background-size:1800% 1200%}`;
  const sheet = parseSpriteSheet(css, 'https://site.test/css/app.css');
  assert.equal(sheet.imageUrl, 'https://site.test/img/b447.png');
  assert.deepEqual(sheet.positions.get('101'), { position: '5.88235% 0', size: '1800% 1200%' });
  assert.equal(sheet.positions.size, 2);
});

test('parseSpriteSheet accepts the other class name, quotes and relative image URLs', () => {
  const css = `.badged { background-image: url("../images/sheet.png"); }
    .badged.y878 { background-size: 1800% 1200%; background-position: 10% 20%; }`;
  const sheet = parseSpriteSheet(css, 'https://site.test/a/css/badged.css');
  assert.equal(sheet.imageUrl, 'https://site.test/a/images/sheet.png');
  assert.deepEqual(sheet.positions.get('878'), { position: '10% 20%', size: '1800% 1200%' });
});

test('parseSpriteSheet returns null when the CSS has no season sprites', () => {
  assert.equal(parseSpriteSheet('.btn{color:red}', 'https://site.test/a.css'), null);
});

test('parsePngSize reads width and height and rejects other content', () => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(540, 16);
  png.writeUInt32BE(288, 20);
  assert.deepEqual(parsePngSize(png), { width: 540, height: 288 });
  assert.equal(parsePngSize(Buffer.from('<html>not an image at all</html>')), null);
});

test('parsePrice reads suffixes and treats empty or zero as unknown', () => {
  assert.deepEqual(parsePrice('4,580'), { price: 4580, priceText: '4,580' });
  assert.deepEqual(parsePrice('1.1B'), { price: 1100000000, priceText: '1.1B' });
  assert.deepEqual(parsePrice('2T'), { price: 2000000000000, priceText: '2T' });
  assert.equal(parsePrice('350M').price, 350000000);
  assert.equal(parsePrice('0').price, null);
  assert.equal(parsePrice('').price, null);
  assert.equal(parsePrice(undefined).price, null);
});

const messi = {
  uid: 'nbwnlowrw', pos1: 'CAM', pos2: 'ST', pos3: 'RW', pos1val: 110, pos2val: 106, pos3val: 109,
  team_name: 'Inter Miami CF', name: ' L.  Messi ', pos: 'CAM', year: '519', year_short: '26PL',
  skill_level: '4', pricekr: '4,580', attrA: 24, attrB: 110, attrC: 94, foot_pref: 'left', foot_left: 5, foot_right: '4',
};

test('parseCardRow maps a list row to card fields', () => {
  assert.deepEqual(parseCardRow(messi), {
    uid: 'nbwnlowrw', name: 'L. Messi', seasonCode: '519', seasonName: '26PL',
    positions: [{ position: 'CAM', overall: 110 }, { position: 'ST', overall: 106 }, { position: 'RW', overall: 109 }],
    bestPosition: 'CAM', overall: 110, salary: 24, stamina: 94, skillMoves: 4, preferredFoot: 'left', weakFoot: 4,
    price: 4580, priceText: '4,580', club: 'Inter Miami CF',
  });
});

test('parseCardRow leaves missing numbers as null instead of zero', () => {
  const card = parseCardRow({ uid: 'a', year: '1', attrA: '', attrB: undefined });
  assert.equal(card.salary, null);
  assert.equal(card.overall, null);
});

test('parseListPayload accepts rows and an empty result, rejects anything else', () => {
  assert.deepEqual(parseListPayload('{"db":[{"uid":"a"}]}'), [{ uid: 'a' }]);
  assert.deepEqual(parseListPayload('{"db":[]}'), []);
  assert.throws(() => parseListPayload('<html>blocked</html>'), { name: 'SourceFormatError' });
  assert.throws(() => parseListPayload('{"error":"denied"}'), { name: 'SourceFormatError' });
  assert.throws(() => parseListPayload('null'), { name: 'SourceFormatError' });
});

test('parseSpriteSheet takes the image of the class that has the positions', () => {
  const css = `.badged{background-image:url(/other.png)}.menu .badgedss{background-image:url(/menu.png)}
    .badgedss{background-image:url(/right.png)}.badgedss.y1{background-position:0 0;background-size:1800% 1200%}`;
  assert.equal(parseSpriteSheet(css, 'https://site.test/a.css').imageUrl, 'https://site.test/right.png');
});

test('parseSearchPayload keeps id, UIC and the OVR that the filter uses', () => {
  const answer = (rows) => JSON.stringify({ results: rows });
  assert.deepEqual(parseSearchPayload(answer([{ uid: 'a', uic: 'pele', year: 100, ovr: 97 }]), '100'), [{ uid: 'a', uic: 'pele', attrB: 100 }]);
  assert.deepEqual(parseSearchPayload(answer([]), '100'), []);
  assert.throws(() => parseSearchPayload('{"error":"denied"}', '100'), { name: 'SourceFormatError' });
  assert.throws(() => parseSearchPayload(answer([{ uid: 'a', year: 100, ovr: 97 }]), '100'), /no UIC/);
  // An ignored season filter must not look like a small season.
  assert.throws(() => parseSearchPayload(answer([{ uid: 'a', uic: 'x', year: 200, ovr: 97 }]), '100'), /another season/);
});

test('parseTeamPayload reads the club names and skips the placeholder', () => {
  assert.deepEqual(
    parseTeamPayload('{"0":{"text":"▾ Đội"},"1":{"text":" Arsenal "},"2":{"name":"Chelsea"},"3":{"text":"Arsenal"}}'),
    ['Arsenal', 'Chelsea']
  );
  assert.throws(() => parseTeamPayload('null'), { name: 'SourceFormatError' });
});
