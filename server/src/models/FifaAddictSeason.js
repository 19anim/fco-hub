import mongoose from 'mongoose';

const fifaAddictSeasonSchema = new mongoose.Schema(
  {
    value: { type: String, required: true, unique: true, trim: true, index: true }, // e.g. "icontmb"
    code: { type: String, trim: true }, // numeric season id, e.g. "865"; the stable identity of a season
    shortName: { type: String, default: '' }, // e.g. "ICONTMB"
    name: { type: String, default: '' }, // e.g. "ICON THE MOMENT B"
    title: { type: String, default: '' }, // e.g. "[ ICONTMB ] ICON THE MOMENT B"
    servers: [{ type: String }], // e.g. ["th", "vn", "kr", "cn"]
    className: { type: String, default: '' }, // e.g. "badgedss y865"
    spriteUrl: { type: String, default: '' },
    // Our own copy of the sprite. Valid only while spriteUrl still equals spriteImageSource.
    spriteImageUrl: { type: String, default: '' },
    spriteImageSource: { type: String, default: '' },
    spriteHash: { type: String, default: '' },
    backgroundPosition: { type: String, default: '' },
    backgroundSize: { type: String, default: '' },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    sortOrder: { type: Number, default: null },
    isActive: { type: Boolean, default: true },
    missedRuns: { type: Number, default: 0 }, // successful syncs in a row without this season
    cardList: { // last scan of the cards of this season
      syncedAt: { type: Date },
      count: { type: Number },
      complete: { type: Boolean },
    },
    cardBackground: {
      etag: { type: String, default: '' },
      hash: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

const FifaAddictSeason = mongoose.model('FifaAddictSeason', fifaAddictSeasonSchema);
export default FifaAddictSeason;
