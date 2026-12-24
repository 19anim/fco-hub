import FifaAddictSeason from '../models/FifaAddictSeason.js';

// GET /api/enrichment/fifaaddict/seasons
export const listSeasons = async (req, res) => {
  try {
    const query = req.query?.all === 'true' ? {} : { isActive: true };
    const seasons = await FifaAddictSeason.find(query).sort({ value: 1 }).lean();
    res.json({ success: true, count: seasons.length, data: seasons });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching seasons', error: error.message });
  }
};
