import FifaAddictSeason from '../models/FifaAddictSeason.js';
import PriceResetSeason from '../models/PriceResetSeason.js';
import { createAuditLog } from '../services/auditLog.js';
import { suggestAnchors } from '../services/priceReset.js';
import { priceResets } from '../services/priceResetStore.js';

const SUGGESTED = 5;

const handle = (work) => async (req, res) => {
  try {
    await work(req, res);
  } catch (error) {
    if (!error.status) console.error('[PriceReset]', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Could not read or save the price resets' });
  }
};

const audit = (req, action, after) => createAuditLog({
  actorUserId: req.session?.adminUser?.id,
  actorEmail: req.session?.adminUser?.email,
  action,
  resourceType: 'PriceReset',
  after,
  req,
});

// POST /api/price-resets/reports
export const reportReset = handle(async (req, res) => {
  const address = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  await priceResets.report(req.body?.cardId, address);
  res.status(201).json({ success: true });
});

// GET /api/admin/price-resets
export const listSeasons = handle(async (req, res) => {
  const [catalog, stored] = await Promise.all([
    FifaAddictSeason.find({ isActive: true }, { code: 1, value: 1, shortName: 1, sortOrder: 1, cardList: 1 }).sort({ sortOrder: 1 }).lean(),
    PriceResetSeason.find({}).lean(),
  ]);
  const byCode = new Map(stored.map((season) => [season._id, season]));
  const seasons = await Promise.all(catalog.filter((season) => season.code).map(async ({ code, value, shortName, cardList }) => {
    const row = { code, name: shortName || value, cards: cardList?.count ?? 0, anchors: 0, known: 0, status: 'none', hidden: Boolean(byCode.get(code)?.hidden) };
    if (!byCode.get(code)?.anchors.length) return row;
    const season = await priceResets.readSeason(code);
    return { ...row, cards: season.cards.length, anchors: season.anchors.length, known: season.windows.size, status: season.status };
  }));
  res.json({ success: true, data: { seasons } });
});

// GET /api/admin/price-resets/:season
export const getSeason = handle(async (req, res) => {
  const season = await priceResets.readSeason(req.params.season);
  const reported = await priceResets.windowsFromReports(season.cards.map((card) => card._id));
  const anchors = new Map(season.anchors.map((anchor) => [anchor.uic, anchor]));
  const suggested = new Set(suggestAnchors(season.cards, SUGGESTED));
  res.json({
    success: true,
    data: {
      status: season.status,
      hidden: season.hidden,
      cards: season.cards
        .map((card) => ({
          uic: card.uic,
          name: card.displayNameVi,
          position: card.bestPosition,
          overall: card.overall,
          playerId: card.playerId ?? null,
          window: season.windows.get(card.uic) ?? null,
          source: anchors.get(card.uic)?.source ?? null,
          minute: anchors.get(card.uic)?.minute ?? null,
          error: season.errors.get(card.uic) ?? null,
          reported: reported.get(String(card._id)) ?? null,
          suggested: suggested.has(card.uic),
        }))
        // In the order in which the game refreshes them; cards without id come last.
        .sort((a, b) => (a.playerId ?? Infinity) - (b.playerId ?? Infinity) || b.overall - a.overall),
    },
  });
});

// PUT /api/admin/price-resets/:season/anchors/:uic   { minute: 0-119, or null to remove it }
export const saveAnchor = handle(async (req, res) => {
  const { season, uic } = req.params;
  const { minute } = req.body ?? {};
  await priceResets.setAnchor(season, uic, minute);
  await audit(req, 'priceResets.anchor', { season, uic, minute });
  res.json({ success: true });
});

// PATCH /api/admin/price-resets/:season   { hidden: boolean }
export const saveSeason = handle(async (req, res) => {
  const hidden = Boolean(req.body?.hidden);
  await priceResets.setHidden(req.params.season, hidden);
  await audit(req, 'priceResets.season', { season: req.params.season, hidden });
  res.json({ success: true });
});
