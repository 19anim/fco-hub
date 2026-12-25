import mongoose from 'mongoose';

const KEEP_SECONDS = 90 * 24 * 60 * 60;

// A visitor who saw the price of a card change.
const priceResetReportSchema = new mongoose.Schema({
  card: { type: mongoose.Schema.Types.ObjectId, required: true },
  reporter: { type: String, required: true }, // hash, never the address itself
  cycle: { type: Number, required: true }, // number of the two-hour cycle
  minute: { type: Number, required: true }, // minute of that cycle
  createdAt: { type: Date, default: Date.now, expires: KEEP_SECONDS },
}, { versionKey: false });

priceResetReportSchema.index({ card: 1, reporter: 1, cycle: 1 }, { unique: true });
priceResetReportSchema.index({ reporter: 1, createdAt: -1 });

const PriceResetReport = mongoose.model('PriceResetReport', priceResetReportSchema);
export default PriceResetReport;
