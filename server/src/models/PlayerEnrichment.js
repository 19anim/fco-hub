import mongoose from 'mongoose';

// Cards are stored in the compact form of `services/cardFormat.js`; write them with `saveCard` and
// read them with `expandCards` (services/cardStore.js). No field has a default: an unknown value is
// left out instead of taking space on every card. Links, labels and trait texts are rebuilt on read.
const list = (type) => ({ type: [type], default: undefined });

// Fields of the previous format. Only here so that updates can remove them from old cards.
const LEGACY_FIELDS = [
  'ovrByPosition', 'stats', 'keyStats', 'detailedStats', 'positionRatings', 'traitsDescription',
  'rawDescription', 'raw', 'dataQuality',
];

const playerEnrichmentSchema = new mongoose.Schema(
  {
    source: { type: String, default: 'fifaaddict-vn', index: true },
    sourceUid: { type: String, required: true },
    sourceUrl: { type: String }, // only when it is not the standard link
    imageUrl: { type: String, trim: true }, // only when it is not the standard link
    uic: { type: String, trim: true, index: true },

    displayNameVi: { type: String, required: true, trim: true, index: true },
    displayNameEn: { type: String, trim: true }, // only when it differs from displayNameVi
    fullNameVi: { type: String, trim: true },
    searchKey: { type: String, trim: true, index: true },

    seasonCode: { type: String, trim: true },
    seasonName: { type: String, trim: true },
    seasonImg: { type: String, trim: true },

    positions: list({ _id: false, position: String, overall: Number }),
    bestPosition: { type: String, trim: true },
    overall: { type: Number },
    pace: { type: Number },
    shooting: { type: Number },
    passing: { type: Number },
    dribbling: { type: Number },
    defending: { type: Number },
    physical: { type: Number },

    salary: { type: Number },
    fp: { type: Number }, // only when it differs from salary
    price: { type: Number },
    priceText: { type: String },

    attributes: { type: mongoose.Schema.Types.Mixed }, // { sprintspeed: 101, ... }
    ratings: { type: mongoose.Schema.Types.Mixed }, // OVR per position group: { ST: 100, 'L/RW': 104 }
    bestRatings: list(String), // position groups the source recommends
    hiddenTraits: list(String), // trait names, used by the trait filter
    traitIds: list(String), // same order as hiddenTraits; texts are in FifaAddictTrait
    clubCareer: list({ _id: false, team: String, teamId: String, season: String }),

    club: { type: String },
    nation: { type: String },
    league: { type: String },
    teamColor: list(String),

    heightCm: { type: Number },
    weightKg: { type: Number },
    birthDateText: { type: String },
    age: { type: Number },
    preferredFoot: { type: String },
    weakFoot: { type: Number },
    skillMoves: { type: Number },
    reputation: { type: String },
    workRateAttack: { type: String },
    workRateDefense: { type: String },

    parseWarnings: list(String),
    lastDetailSyncedAt: { type: Date }, // missing until the detail was fetched once
    detailStale: { type: Boolean }, // the card list changed after the detail was fetched
    detailFailures: { type: Number }, // failed attempts in a row to fetch the detail
    detailRetryAt: { type: Date }, // no new attempt before this time
    missedRuns: { type: Number }, // full scans in a row without this card
    syncedAt: { type: Date, default: Date.now, index: true },

    ...Object.fromEntries(LEGACY_FIELDS.map((field) => [field, { type: mongoose.Schema.Types.Mixed }])),
  },
  { timestamps: true }
);

playerEnrichmentSchema.index({ source: 1, sourceUid: 1 }, { unique: true });
playerEnrichmentSchema.index({ displayNameVi: 'text', displayNameEn: 'text', fullNameVi: 'text', seasonName: 'text' });

// Support getPlayers/getPlayerMeta filters + sorts without full collection scans
playerEnrichmentSchema.index({ source: 1, overall: -1, syncedAt: -1 });
playerEnrichmentSchema.index({ source: 1, seasonCode: 1 });
playerEnrichmentSchema.index({ source: 1, bestPosition: 1 });
playerEnrichmentSchema.index({ source: 1, nation: 1 });
playerEnrichmentSchema.index({ source: 1, league: 1 });
playerEnrichmentSchema.index({ source: 1, club: 1 });
playerEnrichmentSchema.index({ 'clubCareer.team': 1 });

const PlayerEnrichment = mongoose.model('PlayerEnrichment', playerEnrichmentSchema);
export default PlayerEnrichment;
