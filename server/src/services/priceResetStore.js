// Reads what is known about price resets from the database and keeps the calculated seasons for a while.
import crypto from 'node:crypto';
import PlayerEnrichment from '../models/PlayerEnrichment.js';
import PlayerGameId from '../models/PlayerGameId.js';
import PriceResetReport from '../models/PriceResetReport.js';
import PriceResetSeason from '../models/PriceResetSeason.js';
import { cycleMinute, cycleNumber, fitsRange, resetDelay, scheduleSeason, windowFromReports } from './priceReset.js';

const CACHE_MS = 5 * 60 * 1000;
const REPORTS_PER_HOUR = 30;
const VISIBLE = 'fifaaddict-vn';

const failure = (status, message) => Object.assign(new Error(message), { status });

export function createPriceResetStore({
  Card = PlayerEnrichment, GameId = PlayerGameId, Season = PriceResetSeason, Report = PriceResetReport, now = () => new Date(),
} = {}) {
  const cache = new Map();
  let allWindows = null; // the windows of every card, see readWindows

  const forget = (code) => {
    cache.delete(code);
    allWindows = null;
  };

  const schedule = (rows, season) => scheduleSeason(
    rows,
    (season?.anchors ?? []).map(({ uic, minute, source }) => ({ key: uic, minute, source })),
    { perCard: season?.perCard }
  );

  // The cards of a season with their player ids and windows, as the admin page needs them.
  async function loadSeason(code) {
    const [season, cards] = await Promise.all([
      Season.findById(code).lean(),
      Card.find({ source: VISIBLE, seasonCode: code }, { uic: 1, displayNameVi: 1, overall: 1, bestPosition: 1 }).lean(),
    ]);
    const known = cards.filter((card) => card.uic);
    const ids = await GameId.find({ _id: { $in: known.map((card) => card.uic) } }).lean();
    const playerIds = new Map(ids.map((item) => [item._id, item.playerId]));
    const rows = known.map((card) => ({ ...card, key: card.uic, playerId: playerIds.get(card.uic) }));
    return {
      cards: rows,
      anchors: season?.anchors ?? [],
      hidden: Boolean(season?.hidden),
      ...schedule(rows, season),
    };
  }

  function readSeason(code) {
    const cached = cache.get(code);
    if (cached && now() - cached.at < CACHE_MS) return cached.season;
    const season = loadSeason(code);
    cache.set(code, { at: now(), season });
    // A failed read must not stay in the cache.
    season.catch(() => cache.delete(code));
    return season;
  }

  async function windowsFromReports(ids) {
    if (!ids.length) return new Map();
    const reports = await Report.find({ card: { $in: ids } }).sort({ createdAt: 1 }).lean();
    const byCard = Map.groupBy(reports, (report) => String(report.card));
    return new Map([...byCard].map(([id, items]) => [id, windowFromReports(items)]));
  }

  // Every card whose window is known: { id, overall, window }. Reads all seasons at once, because one
  // by one they take several seconds.
  async function loadWindows() {
    const [seasons, reports] = await Promise.all([Season.find().lean(), Report.find().sort({ createdAt: 1 }).lean()]);
    const hidden = seasons.filter((season) => season.hidden).map((season) => season._id);
    const open = seasons.filter((season) => !season.hidden && season.anchors?.length);
    const byReport = Map.groupBy(reports, (report) => String(report.card));
    const fields = { uic: 1, overall: 1, seasonCode: 1 };
    const [cards, gameIds, reportedCards] = await Promise.all([
      Card.find({ source: VISIBLE, seasonCode: { $in: open.map((season) => season._id) } }, fields).lean(),
      GameId.find({}, { playerId: 1 }).lean(),
      Card.find({ source: VISIBLE, _id: { $in: [...byReport.keys()] }, seasonCode: { $nin: hidden } }, fields).lean(),
    ]);
    const playerIds = new Map(gameIds.map((item) => [item._id, item.playerId]));
    const rows = cards.filter((card) => card.uic).map((card) => ({ ...card, key: card.uic, playerId: playerIds.get(card.uic) }));
    const bySeason = Map.groupBy(rows, (card) => card.seasonCode);

    const known = new Map();
    const add = ({ _id, overall }, window) => {
      if (window && overall > 0) known.set(String(_id), { id: String(_id), overall, window });
    };
    for (const card of reportedCards) add(card, windowFromReports(byReport.get(String(card._id))));
    // The calculated window of a card replaces the reported one, as in `attach`.
    for (const season of open) {
      const seasonCards = bySeason.get(season._id) ?? [];
      const { windows } = schedule(seasonCards, season);
      for (const card of seasonCards) add(card, windows.get(card.uic));
    }
    return [...known.values()];
  }

  // An old list is still good enough while the new one is being read, so only the first visitor waits.
  async function readWindows() {
    allWindows ??= { at: -Infinity };
    const state = allWindows;
    if (!state.loading && now() - state.at >= CACHE_MS) {
      state.loading = loadWindows()
        .then((cards) => { Object.assign(state, { at: now(), cards }); })
        .finally(() => { state.loading = null; });
      if (state.cards) state.loading.catch((error) => console.error('[PriceReset]', error.message));
    }
    if (!state.cards) await state.loading;
    return state.cards;
  }

  return {
    readSeason,
    windowsFromReports,
    forget,

    // The ids of the cards with a known window, the soonest first. `ahead` keeps the cards whose
    // window is open that many minutes from now, `range` those whose window fits { from, to }.
    async soonest({ ahead, range } = {}) {
      const at = now();
      const then = new Date(at.getTime() + (ahead ?? 0) * 60_000);
      return (await readWindows())
        .filter(({ window }) => ahead === undefined || resetDelay(window, then) < 0)
        .filter(({ window }) => !range || fitsRange(window, range.from, range.to))
        .map((card) => ({ ...card, delay: resetDelay(card.window, at) }))
        .sort((a, b) => a.delay - b.delay || b.overall - a.overall || (a.id < b.id ? -1 : 1))
        .map((card) => card.id);
    },

    // Adds `priceReset` to the cards whose window is known. Players matter more than their reset
    // time, so a problem here leaves the cards as they are.
    async attach(cards) {
      try {
        const codes = [...new Set(cards.map((card) => card.seasonCode).filter(Boolean))];
        const seasons = new Map(await Promise.all(codes.map(async (code) => [code, await readSeason(code)])));
        const windowOf = (card) => seasons.get(card.seasonCode)?.windows.get(card.uic);
        const open = cards.filter((card) => !seasons.get(card.seasonCode)?.hidden);
        const reported = await windowsFromReports(open.filter((card) => !windowOf(card)).map((card) => card._id));
        const visible = new Set(open);
        return cards.map((card) => {
          const priceReset = visible.has(card) && (windowOf(card) || reported.get(String(card._id)));
          return priceReset ? { ...card, priceReset } : card;
        });
      } catch (error) {
        console.error('[PriceReset]', error.message);
        return cards;
      }
    },

    async report(cardId, address) {
      if (!/^[a-f\d]{24}$/i.test(String(cardId))) throw failure(400, 'Mã cầu thủ không hợp lệ');
      const at = now();
      const reporter = crypto.createHash('sha256').update(`${process.env.SESSION_SECRET || ''}:${address}`).digest('hex').slice(0, 32);
      const [card, recent] = await Promise.all([
        Card.exists({ _id: cardId, source: VISIBLE }),
        Report.countDocuments({ reporter, createdAt: { $gt: new Date(at - 3600_000) } }),
      ]);
      if (!card) throw failure(404, 'Không tìm thấy cầu thủ');
      if (recent >= REPORTS_PER_HOUR) throw failure(429, 'Bạn đã báo quá nhiều lần, hãy thử lại sau');
      // The first report of a cycle counts: a second click does not move it.
      await Report.updateOne(
        { card: cardId, reporter, cycle: cycleNumber(at) },
        { $setOnInsert: { minute: cycleMinute(at), createdAt: at } },
        { upsert: true }
      );
    },

    async setAnchor(code, uic, minute) {
      if (minute !== null && !(Number.isInteger(minute) && minute >= 0 && minute < 120)) {
        throw failure(400, 'The minute must be a whole number from 0 to 119');
      }
      if (!await Card.exists({ source: VISIBLE, seasonCode: code, uic })) throw failure(404, 'This season has no such card');
      await Season.updateOne({ _id: code }, { $pull: { anchors: { uic } } }, { upsert: true });
      if (minute !== null) {
        await Season.updateOne({ _id: code }, { $push: { anchors: { uic, minute, source: 'admin', updatedAt: now() } } });
      }
      forget(code);
    },

    async setHidden(code, hidden) {
      await Season.updateOne({ _id: code }, { $set: { hidden } }, { upsert: true });
      forget(code);
    },
  };
}

export const priceResets = createPriceResetStore();
