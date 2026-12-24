// Converts stored cards to the compact form (src/services/cardFormat.js). Safe to run again.
//   node scripts/compact-cards.js                    measure only, write nothing
//   node scripts/compact-cards.js --write            back up, then convert the database in .env
//   node scripts/compact-cards.js --restore=<file>   put the cards of a backup back
import 'dotenv/config';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { backupCollection, convertCards, measure, readBackup, restoreCards } from '../src/sync/cardMigration.js';

const REPORT_DIR = fileURLToPath(new URL('../reports/sync/', import.meta.url));

const { values } = parseArgs({
  options: { write: { type: 'boolean', default: false }, restore: { type: 'string', default: '' } },
});

function print({ cards, toConvert, bytesBefore, bytesAfter, different }) {
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  console.log(`Cards: ${cards}, to convert: ${toConvert}`);
  console.log(`Size: ${mb(bytesBefore)} -> ${mb(bytesAfter)} (${Math.round(bytesBefore / cards)} -> ${Math.round(bytesAfter / cards)} bytes per card)`);
  console.log(`Cards that would look different: ${different.length} ${different.slice(0, 5).join(', ')}`);
}

async function backup(cardCollection) {
  const directory = path.join(REPORT_DIR, `backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, 'playerenrichments.bson.gz');
  const written = await backupCollection(cardCollection, file);
  let readable = 0;
  for await (const card of readBackup(file)) if (card._id) readable += 1;
  if (readable !== written) throw new Error(`Backup holds ${readable} of ${written} cards`);
  console.log(`Backup: ${file} (${written} cards)`);
  return written;
}

await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
try {
  const { db } = mongoose.connection;
  console.log(`Database: ${mongoose.connection.host}/${db.databaseName}`);
  const cardCollection = db.collection('playerenrichments');
  if (values.restore) {
    console.log(`Restored ${await restoreCards({ file: values.restore, cardCollection })} cards`);
  } else {
    const cards = await cardCollection.find({}, { batchSize: 2000 }).toArray();
    const report = measure(cards);
    print(report);
    if (!values.write) {
      console.log('Dry run: nothing was written.');
    } else if (report.toConvert) {
      if (report.different.length) throw new Error('Some cards would look different. Nothing was written.');
      if (await backup(cardCollection) < cards.length) throw new Error('The backup is incomplete. Nothing was written.');
      console.log(await convertCards({ cards, cardCollection, traitCollection: db.collection('fifaaddicttraits') }));
    }
  }
} finally {
  await mongoose.disconnect();
}
