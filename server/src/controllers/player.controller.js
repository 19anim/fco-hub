import mongoose from 'mongoose';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import PlayerUsageAggregate from '../models/PlayerUsageAggregate.js';
import FifaAddictSeason from '../models/FifaAddictSeason.js';
import { toSeasonSprite } from '../services/seasonSprite.js';
import { getNexonSeasons } from '../services/nexonMetadata.js';
import { ensureCardDetail, fetchTeamsByLeague } from '../services/liveSource.js';
import { expandCards } from '../services/cardStore.js';
import { priceResets } from '../services/priceResetStore.js';
import { escapeRegex, hasSearchText, toFoldedSearchRegex } from '../services/searchText.js';

function addNumberRange(query, field, min, max) {
  if (!min && !max) return;
  query[field] = {};
  if (min) query[field].$gte = Number(min);
  if (max) query[field].$lte = Number(max);
}

function normalizeMetaText(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function isWeakSeasonLabel(value) {
  const label = normalizeMetaText(value);
  return !label || /^\d+$/.test(label);
}

function getFifaAddictSeasonClassId(season) {
  return String(season?.className || '').match(/(?:^|\s)y(\d+)(?:\s|$)/)?.[1] || '';
}

const MAX_CARDS_PER_REQUEST = 100;

// `?ids=a,b,c`. Malformed ids are skipped: a watchlist lives in the visitor's browser and may hold anything.
function parseCardIds(value) {
  const ids = String(value).split(',').map((id) => id.trim().toLowerCase()).filter((id) => /^[0-9a-f]{24}$/.test(id));
  return [...new Set(ids)];
}

export function buildEnrichmentSearchQuery(search, seasonId, filters = {}) {
  const query = { source: 'fifaaddict-vn' };

  if (hasSearchText(search)) {
    const searchRegex = toFoldedSearchRegex(search);
    query.$and = query.$and || [];
    query.$and.push({ searchKey: { $regex: searchRegex, $options: 'i' } });
  }

  if (seasonId) {
    const seasonCodes = String(seasonId)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (seasonCodes.length === 1) query.seasonCode = seasonCodes[0];
    if (seasonCodes.length > 1) query.seasonCode = { $in: seasonCodes };
  }

  if (filters.position) {
    const posList = String(filters.position).split(',').map(p => p.trim()).filter(Boolean);
    if (posList.length > 0) {
      query.$and = query.$and || [];
      query.$and.push({ $or: [
        { bestPosition: { $in: posList } },
        { 'positions.position': { $in: posList } },
      ] });
    }
  }
  if (filters.trait) query.hiddenTraits = { $regex: filters.trait, $options: 'i' };
  if (filters.league && !filters.careerClub) query.league = { $regex: filters.league, $options: 'i' };
  if (filters.nation) query.nation = { $regex: filters.nation, $options: 'i' };
  if (filters.club) {
    const clubRegex = { $regex: filters.club, $options: 'i' };
    const clubConditions = [
      { club: clubRegex },
      { teamColor: clubRegex },
      { 'clubCareer.team': clubRegex },
    ];
    if (query.$and) {
      query.$and.push({ $or: clubConditions });
    } else {
      query.$and = [{ $or: clubConditions }];
    }
  }
  if (filters.careerClub) query['clubCareer.team'] = { $regex: filters.careerClub, $options: 'i' };
  if (filters.preferredFoot) query.preferredFoot = filters.preferredFoot;
  if (filters.workRateAttack) query.workRateAttack = filters.workRateAttack;
  if (filters.workRateDefense) query.workRateDefense = filters.workRateDefense;
  if (filters.weakFoot) query.weakFoot = { $gte: Number(filters.weakFoot) };
  if (filters.skillMoves) query.skillMoves = { $gte: Number(filters.skillMoves) };
  if (filters.reputation) query.reputation = filters.reputation;
  addNumberRange(query, 'overall', filters.minOverall, filters.maxOverall);
  addNumberRange(query, 'price', filters.minPrice, filters.maxPrice);
  addNumberRange(query, 'salary', filters.minSalary, filters.maxSalary);
  addNumberRange(query, 'heightCm', filters.minHeight, filters.maxHeight);
  addNumberRange(query, 'weightKg', filters.minWeight, filters.maxWeight);
  for (const field of ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical']) {
    const min = filters[`min${field[0].toUpperCase()}${field.slice(1)}`];
    const max = filters[`max${field[0].toUpperCase()}${field.slice(1)}`];
    addNumberRange(query, field, min, max);
  }

  return query;
}

function toEnrichmentOnlyPlayer(enrichment) {
  return {
    _id: `enrichment-${enrichment._id}`,
    isEnrichmentOnly: true,
    name: enrichment.displayNameVi || enrichment.displayNameEn,
    searchName: enrichment.displayNameEn || enrichment.displayNameVi,
    seasonName: enrichment.seasonName,
    seasonImg: enrichment.seasonImg,
    seasonId: enrichment.seasonCode,
    cardType: enrichment.seasonName,
    position: enrichment.bestPosition || enrichment.positions?.[0]?.position || '',
    overall: enrichment.overall,
    marketPrice: enrichment.price,
    salary: enrichment.salary ?? enrichment.fp,
    imageUrl: enrichment.imageUrl,
    dataSource: 'fifaaddict-vn',
    sourceUrl: enrichment.sourceUrl,
    enrichment,
    enrichmentMatch: {
      confidence: 0,
      reason: 'unmatched_enrichment_record',
      status: 'unmatched',
    },
  };
}

// The other cards of the same player, and the card itself.
export async function findCardsOfPlayer(Card, card) {
  const find = (query) => Card.find({ source: 'fifaaddict-vn', ...query })
    .sort({ seasonCode: -1, overall: -1 })
    .limit(100)
    .lean();
  if (card.uic) return find({ uic: card.uic });

  // A new card has no UIC until the next nightly sync. Short names like "R. Keane" belong to several
  // players, so the birth date decides where it is known.
  const name = new RegExp(`^${escapeRegex(card.displayNameVi)}$`, 'i');
  const birthDate = (row) => normalizeMetaText(row.birthDateText || '').toLowerCase();
  const own = birthDate(card);
  return (await find({ displayNameVi: name })).filter((row) => !own || !birthDate(row) || birthDate(row) === own);
}

async function getRelatedSeasons(card) {
  const cards = await expandCards(await findCardsOfPlayer(PlayerEnrichment, card));
  return cards.map(toEnrichmentOnlyPlayer)
    .sort((a, b) => Number(b.seasonId || 0) - Number(a.seasonId || 0) || (b.overall || 0) - (a.overall || 0));
}

// Sorts only ids and sort keys, then loads the cards of the page. Sorting whole cards exceeds the
// 32 MB the database allows. The id decides between equal cards, so no card shows up on two pages.
export async function findCardPage(Card, { query, sort, skip, limit }) {
  const keys = Object.fromEntries(Object.keys(sort).map((key) => [key, 1]));
  const page = await Card.aggregate([
    { $match: query },
    { $project: keys },
    { $sort: { ...sort, _id: 1 } },
    { $skip: skip },
    { $limit: limit },
    { $project: { _id: 1 } },
  ]);
  return loadInOrder(Card, page.map((item) => item._id));
}

async function loadInOrder(Card, ids) {
  const cards = await Card.find({ _id: { $in: ids } }).lean();
  const byId = new Map(cards.map((card) => [String(card._id), card]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
}

// `?resetAhead=15` or `?resetFrom=93&resetTo=10` (minutes of the two-hour cycle, 60-119 is an odd
// hour). Returns null when neither is asked for, and undefined when a value makes no sense.
function parseResetFilter({ resetAhead, resetFrom, resetTo }) {
  const given = [resetAhead, resetFrom, resetTo].filter((value) => value !== undefined);
  if (!given.length) return null;
  if (given.some((value) => !/^\d{1,3}$/.test(String(value)) || Number(value) > 119)) return undefined;
  if ((resetFrom === undefined) !== (resetTo === undefined)) return undefined;
  return {
    ...(resetAhead !== undefined && { ahead: Number(resetAhead) }),
    ...(resetFrom !== undefined && { range: { from: Number(resetFrom), to: Number(resetTo) } }),
  };
}

// A page of the cards whose price changes next. `ids` are in that order already; the database only
// says which of them match the query. Without a query all of them do.
export async function findSoonestPage(Card, { query, ids, skip, limit }) {
  const matches = query && new Set((await Card.find(query, { _id: 1 }).lean()).map((card) => String(card._id)));
  const ordered = matches ? ids.filter((id) => matches.has(id)) : ids;
  return { cards: await loadInOrder(Card, ordered.slice(skip, skip + limit)), total: ordered.length };
}

// GET /api/players - List & search players
// Strategy: PlayerEnrichment is the ONLY source.
export const getPlayers = async (req, res) => {
  try {
    const {
      ids,
      search,
      position,
      seasonId,
      minOverall,
      maxOverall,
      minPrice,
      maxPrice,
      minSalary,
      maxSalary,
      trait,
      league,
      nation,
      preferredFoot,
      weakFoot,
      skillMoves,
      workRateAttack,
      workRateDefense,
      club,
      careerClub,
      reputation,
      minHeight,
      maxHeight,
      minWeight,
      maxWeight,
      minPace,
      maxPace,
      minShooting,
      maxShooting,
      minPassing,
      maxPassing,
      minDribbling,
      maxDribbling,
      minDefending,
      maxDefending,
      minPhysical,
      maxPhysical,
      sort,
      page = 1,
      limit = 20,
    } = req.query;

    const pageNum  = Math.max(1, Number(page));
    const limitNum = Math.max(1, Math.min(MAX_CARDS_PER_REQUEST, Number(limit)));
    const skip     = (pageNum - 1) * limitNum;

    // Build enrichment query
    const enrichmentFilters = {
      position, minOverall, maxOverall,
      minPrice, maxPrice, minSalary, maxSalary,
      trait,
      league, nation, club, careerClub, preferredFoot, weakFoot, skillMoves, workRateAttack, workRateDefense,
      reputation, minHeight, maxHeight, minWeight, maxWeight,
      minPace, maxPace, minShooting, maxShooting,
      minPassing, maxPassing, minDribbling, maxDribbling,
      minDefending, maxDefending, minPhysical, maxPhysical,
    };
    const enrichmentQuery = buildEnrichmentSearchQuery(search, seasonId, enrichmentFilters);
    const filtered = ids !== undefined || Object.keys(enrichmentQuery).length > 1; // `source` is always there

    if (ids !== undefined) {
      const cardIds = parseCardIds(ids);
      if (cardIds.length > MAX_CARDS_PER_REQUEST) {
        return res.status(400).json({ success: false, message: `At most ${MAX_CARDS_PER_REQUEST} ids per request` });
      }
      // aggregate() does not cast strings to ObjectId.
      enrichmentQuery._id = { $in: cardIds.map((id) => new mongoose.Types.ObjectId(id)) };
    }

    // Filtering or sorting by the reset time leaves out the cards whose time is not known.
    const resetFilter = parseResetFilter(req.query);
    if (resetFilter === undefined) {
      return res.status(400).json({ success: false, message: 'resetAhead, or resetFrom and resetTo, must be 0 to 119' });
    }
    let soonest = null;
    if (resetFilter || sort === 'reset') {
      soonest = await priceResets.soonest(resetFilter ?? {});
      const asked = enrichmentQuery._id && new Set(enrichmentQuery._id.$in.map(String));
      if (asked) soonest = soonest.filter((id) => asked.has(id));
      enrichmentQuery._id = { $in: soonest.map((id) => new mongoose.Types.ObjectId(id)) };
    }

    // Exclude records with no stats
    if (!enrichmentQuery.overall) {
      enrichmentQuery.overall = { $gt: 0 };
    } else if ((enrichmentQuery.overall.$gte ?? 0) < 1) {
      enrichmentQuery.overall.$gt = 0;
    }

    // Sort options
    const enrichmentSort = (() => {
      switch (sort) {
        case 'overall':     return { overall: -1, syncedAt: -1 };
        case 'overall_asc': return { overall: 1,  syncedAt: -1 };
        case 'price_desc':  return { price: -1,   overall: -1  };
        case 'price_asc':   return { price: 1,    overall: -1  };
        case 'salary':      return { salary: -1,  overall: -1  };
        case 'salary_asc':  return { salary: 1,   overall: -1  };
        case 'season':      return { seasonCode: -1, overall: -1 };
        case 'name':        return { displayNameVi: 1 };
        default:            return { overall: -1, syncedAt: -1 };
      }
    })();

    const findRows = async () => {
      if (sort === 'reset') {
        const page = await findSoonestPage(PlayerEnrichment, { query: filtered && enrichmentQuery, ids: soonest, skip, limit: limitNum });
        return [page.cards, page.total];
      }
      return Promise.all([
        findCardPage(PlayerEnrichment, { query: enrichmentQuery, sort: enrichmentSort, skip, limit: limitNum }),
        PlayerEnrichment.countDocuments(enrichmentQuery),
      ]);
    };
    const [enrichmentRows, total] = await findRows();

    // Build response — simplified, no more Player/Alias joins
    const data = (await priceResets.attach(await expandCards(enrichmentRows))).map(e => ({
      _id: String(e._id),
      enrichment: e,
      // Compatibility fields for frontend if needed
      spid: e.sourceUid,
      name: e.displayNameVi || e.displayNameEn,
      seasonName: e.seasonName,
      overall: e.overall,
    }));

    res.json({
      success: true,
      count: data.length,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      data,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching players',
      error: error.message,
    });
  }
};

// GET /api/players/clubs?league=xxx - Career clubs filtered by league
export const getClubsByLeague = async (req, res) => {
  try {
    const { league } = req.query;
    if (!String(league || '').trim()) return res.json({ clubs: [] });

    const match = { source: 'fifaaddict-vn', overall: { $gt: 0 }, clubCareer: { $elemMatch: { team: { $nin: ['', null] } } }, league: { $regex: league, $options: 'i' } };
    const clubs = await PlayerEnrichment.aggregate([
      { $match: match },
      { $unwind: '$clubCareer' },
      { $match: { 'clubCareer.team': { $nin: ['', null] } } },
      { $group: { _id: '$clubCareer.team', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 200 },
      { $project: { _id: 0, club: '$_id' } },
    ]);
    const dbClubs = clubs.map(r => r.club).filter(Boolean);
    if (dbClubs.length) return res.json({ clubs: dbClubs });

    const sourceClubs = await fetchTeamsByLeague(league);
    res.json({ clubs: sourceClubs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// getPlayerMeta aggregates filter metadata across the whole collection (season list, leagues,
// nations, etc.) that barely changes minute to minute — cache it to avoid re-scanning on every request.
const PLAYER_META_CACHE_TTL_MS = 5 * 60 * 1000;
let playerMetaCache = null;
let playerMetaCacheAt = 0;

// GET /api/players/meta - Filter metadata
export const getPlayerMeta = async (req, res) => {
  try {
    if (playerMetaCache && Date.now() - playerMetaCacheAt < PLAYER_META_CACHE_TTL_MS) {
      return res.json(playerMetaCache);
    }

    const enrichmentMatch = { source: 'fifaaddict-vn', overall: { $gt: 0 } };
    const [dbSeasons, dbPositions, count, nexonSeasons, fifaAddictSeasons, dbNations, dbLeagues, dbHiddenTraits, dbTopClubs] = await Promise.all([
      PlayerEnrichment.aggregate([
        { $match: { ...enrichmentMatch, seasonCode: { $nin: ['', null] } } },
        // No $sort over all cards here: it exceeds the 32 MB the database allows for sorting.
        // $max prefers any text over an empty or missing one.
        {
          $group: {
            _id: '$seasonCode',
            seasonName: { $max: '$seasonName' },
            seasonImg: { $max: '$seasonImg' },
            count: { $sum: 1 },
          },
        },
        { $addFields: { seasonSort: { $convert: { input: '$_id', to: 'int', onError: 0, onNull: 0 } } } },
        { $sort: { seasonSort: -1, count: -1 } },
      ]),
      PlayerEnrichment.distinct('bestPosition', { ...enrichmentMatch, bestPosition: { $nin: ['', null] } }),
      PlayerEnrichment.countDocuments(enrichmentMatch),
      getNexonSeasons().catch(() => []),
      FifaAddictSeason.find({ isActive: true }).lean().catch(() => []),
      PlayerEnrichment.distinct('nation', { ...enrichmentMatch, nation: { $nin: ['', null] } }),
      PlayerEnrichment.distinct('league', { ...enrichmentMatch, league: { $nin: ['', null] } }),
      PlayerEnrichment.distinct('hiddenTraits', { ...enrichmentMatch }),
      PlayerEnrichment.aggregate([
        { $match: { ...enrichmentMatch, club: { $nin: ['', null] } } },
        { $group: { _id: '$club', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 150 },
        { $project: { _id: 0, club: '$_id' } },
      ]),
    ]);

    const seasonMetaById = new Map(nexonSeasons.map((season) => [String(season.seasonId), season]));

    // Enrichment aggregation keyed by the seasonCode that appears on players. This
    // is the source of per-season player counts and any player-derived labels/imgs.
    const enrichmentBySeasonCode = new Map(
      (dbSeasons || []).map((season) => [String(season._id || ''), season])
    );

    // Resolve the enrichment row for a catalog season: players carry either the
    // season `value` (any case) or its class id (the y-number in className).
    const takeEnrichmentForCatalog = (fifaAddictSeason, consumed) => {
      const value = String(fifaAddictSeason.value || '');
      const classId = getFifaAddictSeasonClassId(fifaAddictSeason);
      for (const key of [value, value.toUpperCase(), value.toLowerCase(), classId]) {
        if (key && enrichmentBySeasonCode.has(key)) {
          consumed.add(key);
          return { code: key, entry: enrichmentBySeasonCode.get(key) };
        }
      }
      return { code: value, entry: null };
    };

    const buildSeason = ({ seasonCode, enrichment, fifaAddictSeason, sortOrder }) => {
      const metaSeason = seasonMetaById.get(seasonCode);
      const seasonName = isWeakSeasonLabel(enrichment?.seasonName) && (fifaAddictSeason?.title || metaSeason?.seasonName)
        ? (fifaAddictSeason?.title || metaSeason?.seasonName)
        : enrichment?.seasonName || fifaAddictSeason?.title || metaSeason?.seasonName || `Season ${seasonCode}`;
      const seasonImg = enrichment?.seasonImg || metaSeason?.seasonImg || '';
      return {
        // seasonId is what the client sends back as ?seasonId= → matched against seasonCode
        seasonId: seasonCode,
        seasonName,
        seasonLabel: seasonName,
        seasonShortName: seasonName.split(/\s+/)[0] || seasonCode,
        seasonImg,
        seasonSprite: toSeasonSprite(fifaAddictSeason),
        sortOrder: Number.isFinite(sortOrder) ? sortOrder : null,
        seasonSort: enrichment?.seasonSort ?? 0,
        count: enrichment?.count || 0,
      };
    };

    // Drive the season list from the fifaaddictseasons catalog (the authoritative
    // list, maintained by the nightly sync) so every active season shows —
    // including ones with 0 players yet — ordered by the catalog's sortOrder.
    const consumedEnrichmentCodes = new Set();
    const catalogSeasons = (fifaAddictSeasons || []).map((fifaAddictSeason, index) => {
      const { code, entry } = takeEnrichmentForCatalog(fifaAddictSeason, consumedEnrichmentCodes);
      const sortOrder = Number.isFinite(fifaAddictSeason.sortOrder) ? fifaAddictSeason.sortOrder : index;
      return buildSeason({ seasonCode: code, enrichment: entry, fifaAddictSeason, sortOrder });
    });

    // Safety net: any season present on players but missing from the catalog still
    // shows (appended after catalog seasons), so no filterable season disappears.
    const orphanSeasons = (dbSeasons || [])
      .filter((season) => !consumedEnrichmentCodes.has(String(season._id || '')))
      .map((season) => buildSeason({
        seasonCode: String(season._id || ''),
        enrichment: season,
        fifaAddictSeason: null,
        sortOrder: null,
      }));

    const seasons = [...catalogSeasons, ...orphanSeasons].sort((a, b) => {
      const aOrder = Number.isFinite(a.sortOrder) ? a.sortOrder : Number.POSITIVE_INFINITY;
      const bOrder = Number.isFinite(b.sortOrder) ? b.sortOrder : Number.POSITIVE_INFINITY;
      if (aOrder !== bOrder) return aOrder - bOrder;
      if (a.seasonSort !== b.seasonSort) return b.seasonSort - a.seasonSort;
      return b.count - a.count;
    }).map(({ sortOrder, seasonSort, ...season }) => season);

    const payload = {
      success: true,
      totalPlayers: count,
      seasons,
      availablePositions: dbPositions.sort(),
      nations: (dbNations || []).filter(Boolean).sort((a, b) => a.localeCompare(b, 'vi')),
      leagues: (dbLeagues || []).filter(Boolean).sort((a, b) => a.localeCompare(b, 'vi')),
      hiddenTraits: (dbHiddenTraits || []).filter(Boolean).sort((a, b) => a.localeCompare(b)),
      topClubs: (dbTopClubs || []).map(r => r.club).filter(Boolean),
    };

    playerMetaCache = payload;
    playerMetaCacheAt = Date.now();

    res.json(payload);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching player metadata',
      error: error.message,
    });
  }
};

// GET /api/players/:id/detail - Player + enrichment
export const getPlayerDetail = async (req, res) => {
  try {
    const { id } = req.params;
    const mongoId = id.replace('enrichment-', '');

    let enrichment = await PlayerEnrichment.findById(mongoId).lean();
    if (!enrichment) {
      return res.status(404).json({ success: false, message: 'Player not found' });
    }

    // Self-healing: fetch missing detail on demand
    try {
      const updated = await ensureCardDetail(enrichment);
      if (updated) enrichment = updated;
    } catch (detailError) {
      // Serve cached data if live fetch fails
    }
    [enrichment] = await priceResets.attach(await expandCards([enrichment]));

    res.json({
      success: true,
      data: {
        player: {
          _id: String(enrichment._id),
          name: enrichment.displayNameVi || enrichment.displayNameEn,
          overall: enrichment.overall,
        },
        enrichment,
        relatedSeasons: await getRelatedSeasons(enrichment),
        usage: [],
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching player detail',
      error: error.message,
    });
  }
};

