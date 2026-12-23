// Checks that run before anything is written, so a change on the source never replaces good data with bad data.

const MIN_SEASON_RATIO = 0.8;
// A season badge is drawn at 30x24 (or a multiple of it).
const BADGE_RATIO = 30 / 24;

// Returns a list of problems; an empty list means the seasons can be used.
export function validateSeasons(seasons, { previousCount = 0 } = {}) {
  if (!seasons.length) return ['The source returned no seasons'];

  const errors = [];
  if (seasons.length < previousCount * MIN_SEASON_RATIO) {
    errors.push(`Only ${seasons.length} seasons found, the previous run had ${previousCount}`);
  }

  const seen = new Set();
  for (const { value, code, name, servers } of seasons) {
    if (!/^\d+$/.test(code)) errors.push(`Season "${value}" has no numeric code`);
    else if (seen.has(code)) errors.push(`Season "${value}" uses duplicate code ${code}`);
    if (!name) errors.push(`Season "${value}" has no name`);
    if (!servers.length) errors.push(`Season "${value}" has no server list`);
    seen.add(code);
  }
  return errors;
}

export function validateSprites(seasons, sheet, imageSize) {
  if (!sheet) return ['No season sprite rules found in the CSS'];
  if (!imageSize) return [`The sprite image is not a readable PNG: ${sheet.imageUrl}`];

  const errors = [];
  const missing = seasons.filter(({ code }) => !sheet.positions.has(code)).map(({ code, value }) => code || value);
  if (missing.length) errors.push(`No sprite position for season codes ${missing.join(', ')}`);

  for (const size of new Set([...sheet.positions.values()].map((item) => item.size))) {
    const [columns, rows] = size.split(' ').map((part) => parseFloat(part) / 100);
    const ratio = (imageSize.width / columns) / (imageSize.height / rows);
    if (!(Math.abs(ratio / BADGE_RATIO - 1) < 0.02)) {
      errors.push(`Sprite image is ${imageSize.width}x${imageSize.height}, which does not fit the CSS grid "${size}"`);
    }
  }
  return errors;
}

function findCardProblem(card, seasonCode) {
  if (!card.uid) return 'uid';
  if (!card.name) return 'name';
  if (card.seasonCode !== seasonCode) return 'season';
  if (!card.overall) return 'overall';
  if (!card.salary) return 'salary';
  if (!card.positions.length) return 'positions';
  return '';
}

export function validateCards(cards, { seasonCode }) {
  const valid = [];
  const rejected = [];
  for (const card of cards) {
    const reason = findCardProblem(card, seasonCode);
    if (reason) rejected.push({ uid: card.uid, reason });
    else valid.push(card);
  }
  return { valid, rejected };
}
