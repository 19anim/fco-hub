// Loads the VN season list and the badge sprite sheet from the source.
import { findStylesheetUrls, parsePngSize, parseSeasonOptions, parseSpriteSheet } from './parsers.js';
import { BASE_URL } from './sourceClient.js';
import { validateSprites } from './validators.js';

const SEASON_PAGE = '/fo4db?locale=vn&sv=vn';
// Same badges, maintained for another page of the site. Used when the CSS of the main page is not usable.
const FALLBACK_CSS = '/fco-upgrade-simulator/assets/images/badged.css';

async function findSheetInPage(client, html) {
  // File names contain a build hash, so they are read from the page every time.
  // Libraries come first and the CSS of the site itself last.
  const urls = findStylesheetUrls(html, `${BASE_URL}/fo4db`).filter((url) => !url.includes('fonts.googleapis.com')).reverse();
  for (const url of urls) {
    const sheet = parseSpriteSheet(await client.fetchText(url), url);
    if (sheet) return sheet;
  }
  return null;
}

async function checkSheet(client, seasons, sheet) {
  const image = sheet ? await client.fetchImage(sheet.imageUrl) : null;
  const imageSize = image && parsePngSize(image);
  return { sheet, image, imageSize, errors: validateSprites(seasons, sheet, imageSize) };
}

export const storedSeasonCode = (season) => season.className?.match(/\by(\d+)\b/)?.[1] || '';

export async function loadSeasons(client) {
  const html = await client.fetchText(SEASON_PAGE);
  const seasons = parseSeasonOptions(html).filter((season) => season.servers.includes('vn'));

  const main = await checkSheet(client, seasons, await findSheetInPage(client, html));
  if (!main.errors.length) return { seasons, ...main };

  const fallbackSheet = parseSpriteSheet(await client.fetchText(FALLBACK_CSS), `${BASE_URL}${FALLBACK_CSS}`);
  const fallback = await checkSheet(client, seasons, fallbackSheet);
  return { seasons, ...(fallback.errors.length ? main : fallback) };
}
