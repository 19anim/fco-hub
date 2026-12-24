// Pure functions that turn FIFAAddict HTML/CSS/JSON into plain data.
// No network and no database here, so a change on the source is fixed (and tested) in one place.
import * as cheerio from 'cheerio';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PRICE_UNITS = { T: 1e12, B: 1e9, M: 1e6 };

export class SourceFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SourceFormatError';
  }
}

export function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function toNumber(value) {
  const digits = String(value ?? '').replace(/[^\d.-]/g, '');
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parsePrice(value) {
  const priceText = normalizeText(value);
  const amount = toNumber(priceText);
  if (!amount) return { price: null, priceText };
  const unit = PRICE_UNITS[priceText.match(/[TBM]/)?.[0]] || 1;
  return { price: Math.round(amount * unit), priceText };
}

// Seasons are found by attributes (server, title, name="season"), not by class names or nesting.
export function parseSeasonOptions(html) {
  const $ = cheerio.load(html);
  const seasons = new Map();

  $('input[name="season"]').each((_, input) => {
    const value = normalizeText($(input).attr('value'));
    const option = $(input).closest('[server]');
    if (!value || !option.length || seasons.has(value)) return;

    const title = normalizeText(option.attr('title'));
    const [, shortName = '', name = title] = title.match(/^\[\s*(.*?)\s*\]\s*(.*)$/) || [];
    const code = option.find('[class]').toArray()
      .flatMap((element) => $(element).attr('class').split(/\s+/))
      .map((className) => className.match(/^y(\d+)$/)?.[1])
      .find(Boolean) || '';

    seasons.set(value, {
      value,
      code,
      shortName,
      name,
      title,
      servers: normalizeText(option.attr('server')).split(' ').filter(Boolean),
      sortOrder: seasons.size,
    });
  });

  return [...seasons.values()];
}

export function findStylesheetUrls(html, pageUrl) {
  const $ = cheerio.load(html);
  const urls = $('link[rel="stylesheet"][href]').toArray().map((link) => new URL($(link).attr('href'), pageUrl).href);
  return [...new Set(urls)];
}

const declaration = (body, property) =>
  normalizeText(body.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`))?.[1]);

export function parseSpriteSheet(css, cssUrl) {
  const positions = new Map();
  let badgeClass = '';
  for (const [, className, code, body] of css.matchAll(/\.(badged(?:ss)?)\.y(\d+)\s*\{([^}]*)\}/g)) {
    const position = declaration(body, 'background-position');
    const size = declaration(body, 'background-size');
    if (!position || !size) continue;
    positions.set(code, { position, size });
    badgeClass = className;
  }
  if (!positions.size) return null;

  // Only the plain rule of the same class: other rules use similar names for other images.
  const image = css.match(new RegExp(`(?:^|[}/])\\s*\\.${badgeClass}\\s*\\{[^}]*?url\\(\\s*["']?([^"')]+)`));
  return image && { imageUrl: new URL(image[1].trim(), cssUrl).href, positions };
}

export function parsePngSize(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new SourceFormatError(`${what} is not JSON: ${normalizeText(text).slice(0, 120)}`);
  }
}

export function parseCardPayload(text) {
  const payload = parseJson(text, 'Card detail');
  if (!payload?.db || !payload.attr) throw new SourceFormatError(`Card detail has no "db" or "attr": ${normalizeText(text).slice(0, 120)}`);
  return payload;
}

export function parseListPayload(text) {
  const payload = parseJson(text, 'Card list');
  if (!Array.isArray(payload?.db)) {
    throw new SourceFormatError(`Card list has no "db" array: ${normalizeText(text).slice(0, 120)}`);
  }
  return payload.db;
}

export function parseTeamPayload(text) {
  const payload = parseJson(text, 'Team list');
  if (!payload || typeof payload !== 'object') throw new SourceFormatError('Team list is not an object');
  const names = Object.values(payload).map((team) => normalizeText(team?.text || team?.name));
  return [...new Set(names)].filter((name) => name && name !== '▾ Đội');
}

// The search of the squad maker, the only place where the source tells which player a card shows (UIC).
// It displays an OVR that is 3 lower than the one its filter, and the card list, use.
export function parseSearchPayload(text, seasonCode) {
  const rows = parseJson(text, 'Card search')?.results;
  if (!Array.isArray(rows)) {
    throw new SourceFormatError(`Card search has no "results" array: ${normalizeText(text).slice(0, 120)}`);
  }
  return rows.map((row) => {
    const card = { uid: normalizeText(row.uid), uic: normalizeText(row.uic), attrB: toNumber(row.ovr) + 3 };
    if (!card.uid || !card.uic) throw new SourceFormatError('Card search has a row with no UIC');
    if (String(row.year) !== seasonCode) throw new SourceFormatError(`Card search answered with another season (${row.year})`);
    return card;
  });
}

export function parseCardRow(row) {
  const positions = [1, 2, 3, 4]
    .map((index) => ({ position: normalizeText(row[`pos${index}`]), overall: toNumber(row[`pos${index}val`]) }))
    .filter((item) => item.position);

  return {
    uid: normalizeText(row.uid),
    name: normalizeText(row.name),
    seasonCode: normalizeText(row.year),
    seasonName: normalizeText(row.year_short),
    positions,
    bestPosition: normalizeText(row.pos) || positions[0]?.position || '',
    overall: toNumber(row.attrB),
    salary: toNumber(row.attrA),
    stamina: toNumber(row.attrC),
    skillMoves: toNumber(row.skill_level),
    preferredFoot: normalizeText(row.foot_pref),
    weakFoot: Math.min(toNumber(row.foot_left) || 0, toNumber(row.foot_right) || 0) || null,
    ...parsePrice(row.pricekr),
    club: normalizeText(row.team_name),
  };
}
