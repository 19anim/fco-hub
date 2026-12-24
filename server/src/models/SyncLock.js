import mongoose from 'mongoose';

// One document per job that must never run twice at the same time. The holder keeps extending `expiresAt`.
const syncLockSchema = new mongoose.Schema(
  {
    _id: { type: String },
    owner: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { autoCreate: false, versionKey: false }
);

const SyncLock = mongoose.model('SyncLock', syncLockSchema);
export default SyncLock;
