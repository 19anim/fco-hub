// Stage 1: season list, badge sprite and card backgrounds.
import crypto from 'node:crypto';
import { storedSeasonCode } from '../compare.js';
import { parsePngSize } from '../parsers.js';
import { loadSeasons } from '../seasonSource.js';
import { SourceUnavailableError } from '../sourceClient.js';
import { validateSeasons } from '../validators.js';

const MISSES_BEFORE_HIDDEN = 3;
const BADGE_SIZE = { width: 30, height: 24 };
const BACKGROUND_WORKERS = 3;
// These seasons are drawn with the background of season 865 (see cardThemeRegistry.json in the client).
const SHARED_BACKGROUND_CODES = new Set(['210', '215']);

const backgroundPath = (code) => `/fo4squad/assets/img/fo4cards/c${code}.png`;
const hashOf = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
const codeOf = (season) => season.code || storedSeasonCode(season);

function spriteFields(sprite, code) {
  const place = sprite?.positions.get(code);
  if (!place) return {};
  // Image and position are always written together, so a badge can never point into another sheet.
  return {
    spriteUrl: sprite.sourceUrl,
    spriteImageSource: sprite.sourceUrl,
    spriteImageUrl: sprite.imageUrl,
    spriteHash: sprite.hash,
    backgroundPosition: place.position,
    backgroundSize: place.size,
    ...BADGE_SIZE,
  };
}

// Decides what to write. Seasons are matched by their numeric code; names and filter values may change.
export function planSeasons({ seasons, sprite, storedSeasons }) {
  const storedByCode = new Map(storedSeasons.map((item) => [codeOf(item), item]));
  const codes = new Set(seasons.map((item) => item.code));
  const newOwner = new Map(seasons.map((item) => [item.value, item.code]));

  const release = storedSeasons
    .filter((item) => newOwner.has(item.value) && newOwner.get(item.value) !== codeOf(item))
    .map((item) => ({ _id: item._id, value: `${item.value}:${codeOf(item)}` }));

  const updates = [];
  for (const season of seasons) {
    const stored = storedByCode.get(season.code);
    const { code, value, shortName, name, title, servers, sortOrder } = season;
    const set = {
      code, value, shortName, name, title, servers, sortOrder,
      className: `badgedss y${code}`,
      isActive: true,
      missedRuns: 0,
      ...spriteFields(sprite, code),
    };
    const changed = !stored || Object.keys(set).some((key) => JSON.stringify(stored[key]) !== JSON.stringify(set[key]));
    if (changed) updates.push({ _id: stored?._id ?? null, code, set });
  }

  const missed = storedSeasons
    .filter((item) => item.isActive && !codes.has(codeOf(item)))
    .map((item) => {
      const missedRuns = (item.missedRuns || 0) + 1;
      return { _id: item._id, code: codeOf(item), set: { missedRuns, isActive: missedRuns < MISSES_BEFORE_HIDDEN } };
    });

  return { release, updates, missed };
}

function chooseBackgroundAction({ asset, known, hash, bytes }) {
  if (!asset) return 'create';
  // Archiving or uploading an image on the Assets page is a decision of an admin.
  if (asset.source === 'admin' || asset.archived) return 'keep';
  if (known?.hash) return known.hash === hash ? 'none' : 'replace';
  return asset.bytes === bytes ? 'none' : 'replace';
}

async function syncBackgrounds({ client, store, seasons, storedSeasons, dryRun, problems }) {
  const result = { created: [], replaced: [], kept: [] };
  const assets = await store.readBackgroundAssets();
  const stored = new Map(storedSeasons.map((item) => [codeOf(item), item]));
  const queue = seasons.map((item) => item.code).filter((code) => !SHARED_BACKGROUND_CODES.has(code));

  const syncOne = async (code) => {
    const asset = assets.get(code);
    const known = stored.get(code)?.cardBackground;
    const image = await client.fetchImageIfChanged(backgroundPath(code), asset ? known?.etag : undefined);
    if (!image.changed) return;
    if (!parsePngSize(image.buffer)) throw new Error('not a PNG image');

    const hash = hashOf(image.buffer);
    const action = chooseBackgroundAction({ asset, known, hash, bytes: image.buffer.length });
    if (!dryRun) {
      if (action === 'create') await store.createBackground(code, image.buffer);
      if (action === 'replace') await store.replaceBackground(code, image.buffer);
      await store.saveBackgroundState(code, { etag: image.etag, hash });
    }
    if (action === 'create') result.created.push(code);
    if (action === 'replace') result.replaced.push(code);
    if (action === 'keep') result.kept.push(code);
  };

  await Promise.all(Array.from({ length: BACKGROUND_WORKERS }, async () => {
    for (let code = queue.shift(); code; code = queue.shift()) {
      try {
        await syncOne(code);
      } catch (error) {
        if (error instanceof SourceUnavailableError) throw error;
        problems.push(`Card background ${code}: ${error.message}`);
      }
    }
  }));
  return result;
}

export async function runSeasonStage({ client, store, dryRun = false }) {
  const storedSeasons = await store.readSeasons();
  const { seasons, sheet, image, errors: spriteErrors } = await loadSeasons(client);

  const seasonErrors = validateSeasons(seasons, { previousCount: storedSeasons.filter((item) => item.isActive).length });
  if (seasonErrors.length) throw new Error(`The season list is not usable: ${seasonErrors.join('; ')}`);

  const problems = [...spriteErrors];
  let sprite = null;
  let spriteUploaded = false;
  if (!spriteErrors.length) {
    const hash = hashOf(image);
    let imageUrl = storedSeasons.find((item) => item.spriteHash === hash)?.spriteImageUrl;
    if (!imageUrl) {
      spriteUploaded = true;
      imageUrl = dryRun ? '' : await store.uploadSprite(image, hash);
    }
    sprite = { sourceUrl: sheet.imageUrl, imageUrl, hash, positions: sheet.positions };
  }

  const plan = planSeasons({ seasons, sprite, storedSeasons });
  if (!dryRun) await store.writeSeasons(plan);
  const backgrounds = await syncBackgrounds({ client, store, seasons, storedSeasons, dryRun, problems });

  return {
    seasons: seasons.length,
    added: plan.updates.filter((item) => !item._id).map((item) => item.set.value),
    updated: plan.updates.filter((item) => item._id).map((item) => item.set.value),
    missed: plan.missed.map((item) => item.code),
    hidden: plan.missed.filter((item) => !item.set.isActive).map((item) => item.code),
    spriteUploaded,
    backgrounds,
    problems,
  };
}
