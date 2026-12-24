import FifaAddictTrait from '../models/FifaAddictTrait.js';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import { buildCardUpdate, expandCard, traitKey } from './cardFormat.js';

const CATALOG_TTL_MS = 10 * 60 * 1000;
// Another process may have stored a new trait: look sooner when a card has one we do not know.
const UNKNOWN_TRAIT_TTL_MS = 30 * 1000;

export function buildTraitWrites(traits) {
  return traits.map(({ id, name, slug, description }) => ({
    updateOne: {
      filter: { _id: traitKey({ id, name }) },
      update: { $set: { id, name, slug, description } },
      upsert: true,
    },
  }));
}

// Every read and write of a card goes through here, so the storage format stays in one place.
export function createCardStore({ Card, Trait, now = Date.now }) {
  let catalog = null;
  let loadedAt = 0;

  async function loadCatalog(maxAge = CATALOG_TTL_MS) {
    if (!catalog || now() - loadedAt > maxAge) {
      const rows = await Trait.find().lean();
      catalog = new Map(rows.map((trait) => [traitKey(trait), trait]));
      loadedAt = now();
    }
    return catalog;
  }

  async function rememberTraits(traits) {
    if (!traits.length) return;
    const known = await loadCatalog();
    const unique = [...new Map(traits.map((trait) => [traitKey(trait), trait])).values()];
    const changed = unique.filter((trait) => {
      const stored = known.get(traitKey(trait));
      return !stored || stored.description !== trait.description || stored.slug !== trait.slug;
    });
    if (!changed.length) return;
    await Trait.bulkWrite(buildTraitWrites(changed), { ordered: false });
    for (const trait of changed) known.set(traitKey(trait), trait);
  }

  return {
    async expandCards(cards) {
      let traits = await loadCatalog();
      const hasUnknown = cards.some((card) => card?.traitIds?.some(
        (id, index) => !traits.has(traitKey({ id, name: card.hiddenTraits?.[index] }))
      ));
      if (hasUnknown) traits = await loadCatalog(UNKNOWN_TRAIT_TTL_MS);
      return cards.map((card) => expandCard(card, traits));
    },

    // `payload` may use the old field names. Returns the stored card.
    async saveCard(filter, payload, { upsert = false } = {}) {
      const { update, traits } = buildCardUpdate(payload);
      await rememberTraits(traits);
      return Card.findOneAndUpdate(filter, update, { upsert, new: true, setDefaultsOnInsert: true }).lean();
    },

    // The same for many known cards: [{ _id, payload }].
    async saveCards(items) {
      const updates = items.map(({ _id, payload }) => ({ _id, ...buildCardUpdate(payload) }));
      await rememberTraits(updates.flatMap(({ traits }) => traits));
      await Card.bulkWrite(updates.map(({ _id, update }) => ({ updateOne: { filter: { _id }, update } })), { ordered: false });
    },
  };
}

export const { expandCards, saveCard, saveCards } = createCardStore({ Card: PlayerEnrichment, Trait: FifaAddictTrait });
