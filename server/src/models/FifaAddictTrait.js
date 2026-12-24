import mongoose from 'mongoose';

// Text of every trait, stored once instead of on each card. `_id` is `traitKey()`: "<id>|<name>".
const fifaAddictTraitSchema = new mongoose.Schema(
  {
    _id: { type: String },
    id: { type: String, default: '' },
    name: { type: String, required: true },
    slug: { type: String, default: '' },
    description: { type: String, default: '' },
  },
  // `id` is a real field here, not mongoose's virtual. The collection appears with the first write.
  { id: false, timestamps: true, autoCreate: false }
);

const FifaAddictTrait = mongoose.model('FifaAddictTrait', fifaAddictTraitSchema);
export default FifaAddictTrait;
