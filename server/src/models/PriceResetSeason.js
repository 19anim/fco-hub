import mongoose from 'mongoose';

// The cards of a season whose price reset window is known. The windows of the other cards are
// calculated from them, see services/priceReset.js.
const anchorSchema = new mongoose.Schema({
  uic: { type: String, required: true },
  minute: { type: Number, required: true, min: 0, max: 119 }, // start of the window, 60-119 is an odd hour
  source: { type: String, enum: ['admin', 'reference'], required: true },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false });

const priceResetSeasonSchema = new mongoose.Schema({
  _id: { type: String }, // season code
  anchors: { type: [anchorSchema], default: [] },
  // The season follows no order, so each anchor only speaks for its own card.
  perCard: { type: Boolean, default: false },
  hidden: { type: Boolean, default: false },
}, { timestamps: true, versionKey: false });

const PriceResetSeason = mongoose.model('PriceResetSeason', priceResetSeasonSchema);
export default PriceResetSeason;
