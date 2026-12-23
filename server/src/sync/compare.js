// Compares source data with stored data. Pure functions: nothing is written here.

export const storedSeasonCode = (season) => season.className?.match(/\by(\d+)\b/)?.[1] || '';

// "0px 0px" and "0 0", or 5.88235% and 5.882%, are the same place on the sheet.
const sameLength = (value) => String(value ?? '').split(/\s+/)
  .map((part) => (parseFloat(part) ? `${parseFloat(part).toFixed(2)}${part.replace(/[-\d.]/g, '')}` : '0')).join(' ');

const describe = ({ value, title }, code) => ({ code, value, title });

export function compareSeasons(seasons, storedSeasons, sheet) {
  const stored = new Map(storedSeasons.filter((item) => item.isActive).map((item) => [storedSeasonCode(item), item]));
  const codes = new Set(seasons.map((item) => item.code));
  const known = seasons.filter((item) => stored.has(item.code));

  const spriteDiffers = ({ code }) => {
    const sprite = sheet?.positions.get(code);
    const old = stored.get(code);
    return Boolean(sprite) && (
      old.spriteUrl !== sheet.imageUrl
      || sameLength(old.backgroundPosition) !== sameLength(sprite.position)
      || sameLength(old.backgroundSize) !== sameLength(sprite.size)
    );
  };

  return {
    added: seasons.filter((item) => !stored.has(item.code)).map((item) => describe(item, item.code)),
    removed: [...stored].filter(([code]) => !codes.has(code)).map(([code, item]) => describe(item, code)),
    renamed: known.filter((item) => stored.get(item.code).title !== item.title).map((item) => describe(item, item.code)),
    spriteChanged: known.filter(spriteDiffers).map((item) => describe(item, item.code)),
  };
}

const positionText = (positions = []) => positions.map(({ position, overall }) => `${position}${overall}`).sort().join(' ');

const CARD_FIELDS = {
  name: [(card) => card.name, (row) => row.displayNameVi],
  overall: [(card) => card.overall, (row) => row.overall],
  salary: [(card) => card.salary, (row) => row.salary],
  skillMoves: [(card) => card.skillMoves, (row) => row.skillMoves],
  price: [(card) => card.price, (row) => row.price],
  club: [(card) => card.club, (row) => row.club],
  positions: [(card) => positionText(card.positions), (row) => positionText(row.positions)],
};

export function compareCards(cards, storedCards) {
  const stored = new Map(storedCards.map((row) => [row.sourceUid, row]));
  const uids = new Set(cards.map((card) => card.uid));
  const result = { added: [], changed: [], unchanged: 0, missing: [...stored.keys()].filter((uid) => !uids.has(uid)) };

  for (const card of cards) {
    const row = stored.get(card.uid);
    if (!row) {
      result.added.push(card.uid);
      continue;
    }
    const fields = {};
    for (const [field, [fromCard, fromRow]] of Object.entries(CARD_FIELDS)) {
      const before = fromRow(row) || null;
      const after = fromCard(card) || null;
      if (before !== after) fields[field] = [before, after];
    }
    if (Object.keys(fields).length) result.changed.push({ uid: card.uid, fields });
    else result.unchanged += 1;
  }
  return result;
}
