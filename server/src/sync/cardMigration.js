// One-time conversion of stored cards to the compact form of services/cardFormat.js.
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { isDeepStrictEqual } from 'node:util';
import { createGunzip, createGzip } from 'node:zlib';
import mongoose from 'mongoose';
import { compactCard, expandCard, traitKey } from '../services/cardFormat.js';
import { buildTraitWrites } from '../services/cardStore.js';

const { BSON } = mongoose.mongo;
const BATCH = 500;

export function planCard(card) {
  const compact = compactCard(card);
  const set = Object.fromEntries(Object.entries(compact).filter(([key, value]) => !isDeepStrictEqual(value, card[key])));
  const unset = Object.fromEntries(Object.keys(card).filter((key) => !(key in compact)).map((key) => [key, '']));

  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  return Object.keys(update).length ? update : null;
}

export function collectTraits(cards) {
  const latest = new Map();
  for (const card of cards) {
    const seenAt = Number(card.lastDetailSyncedAt || 0);
    for (const trait of card.traitsDescription || []) {
      const key = traitKey(trait);
      if (!latest.has(key) || latest.get(key).seenAt < seenAt) latest.set(key, { seenAt, trait });
    }
  }
  return [...latest.values()].map(({ trait }) => trait);
}

// What the site would show, without trait texts: those now come from one shared catalog.
function visible(card) {
  const { traitsDescription, ...rest } = expandCard(card);
  return { ...rest, traits: traitsDescription.map(({ id, name }) => ({ id, name })) };
}

export function measure(cards) {
  const report = { cards: cards.length, toConvert: 0, bytesBefore: 0, bytesAfter: 0, different: [] };
  for (const card of cards) {
    const compact = compactCard(card);
    report.bytesBefore += BSON.calculateObjectSize(card);
    report.bytesAfter += BSON.calculateObjectSize(compact);
    if (planCard(card)) report.toConvert += 1;
    if (!isDeepStrictEqual(visible(card), visible(compact))) report.different.push(card.sourceUid);
  }
  return report;
}

// Same byte layout as mongodump, so the original value types survive.
export async function backupCollection(collection, file) {
  let count = 0;
  async function* documents() {
    for await (const document of collection.find({}, { raw: true })) {
      count += 1;
      yield document;
    }
  }
  await pipeline(documents, createGzip(), createWriteStream(file));
  return count;
}

export async function* readBackup(file) {
  let rest = Buffer.alloc(0);
  for await (const chunk of createReadStream(file).pipe(createGunzip())) {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= 4 && rest.length >= rest.readInt32LE(0)) {
      const size = rest.readInt32LE(0);
      yield BSON.deserialize(rest.subarray(0, size), { promoteValues: false });
      rest = rest.subarray(size);
    }
  }
  if (rest.length) throw new Error(`Backup ${file} is cut off`);
}

async function writeInBatches(collection, operations) {
  const totals = { matched: 0, modified: 0 };
  for (let start = 0; start < operations.length; start += BATCH) {
    const result = await collection.bulkWrite(operations.slice(start, start + BATCH), { ordered: false });
    totals.matched += result.matchedCount;
    totals.modified += result.modifiedCount + result.upsertedCount;
  }
  return totals;
}

export async function convertCards({ cards, cardCollection, traitCollection }) {
  // Trait texts go first: a converted card is never without its texts.
  const traits = buildTraitWrites(collectTraits(cards));
  if (traits.length) await traitCollection.bulkWrite(traits, { ordered: false });

  const operations = cards.flatMap((card) => {
    const update = planCard(card);
    // A card changed by someone else since it was read is left alone; the next run picks it up.
    return update ? [{ updateOne: { filter: { _id: card._id, updatedAt: card.updatedAt }, update } }] : [];
  });
  return { traits: traits.length, planned: operations.length, ...await writeInBatches(cardCollection, operations) };
}

export async function restoreCards({ file, cardCollection }) {
  let operations = [];
  let restored = 0;
  for await (const card of readBackup(file)) {
    operations.push({ replaceOne: { filter: { _id: card._id }, replacement: card, upsert: true } });
    if (operations.length === BATCH) {
      restored += (await writeInBatches(cardCollection, operations)).matched;
      operations = [];
    }
  }
  if (operations.length) restored += (await writeInBatches(cardCollection, operations)).matched;
  return restored;
}
