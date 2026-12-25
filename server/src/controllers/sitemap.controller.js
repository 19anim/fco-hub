import PlayerEnrichment from '../models/PlayerEnrichment.js';

const SITE_ORIGIN = 'https://fcodaphim.netlify.app';
const NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';

// The format allows 50,000 addresses per file; smaller files keep each request fast.
export const CARDS_PER_SITEMAP = 10000;

// Opening a card without its detail asks FIFAAddict for it, so crawlers are only sent to complete cards.
const LISTED_CARDS = { source: 'fifaaddict-vn', lastDetailSyncedAt: { $exists: true } };

// Netlify's CDN ignores the query of proxied addresses unless told otherwise.
const HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Netlify-Vary': 'query=page' };
const CACHED = {
  'Cache-Control': 'public, max-age=3600',
  'Netlify-CDN-Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
};
const NOT_CACHED = { 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': 'no-store' };

const wrap = (tag, items) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<${tag} xmlns="${NAMESPACE}">\n${items.join('\n')}\n</${tag}>\n`;

async function sitemapIndex() {
  const total = await PlayerEnrichment.countDocuments(LISTED_CARDS);
  const pages = Array.from({ length: Math.ceil(total / CARDS_PER_SITEMAP) }, (_, i) => i + 1);
  return wrap('sitemapindex', pages.map((page) =>
    `<sitemap><loc>${SITE_ORIGIN}/sitemap-players.xml?page=${page}</loc></sitemap>`));
}

async function sitemapPage(page) {
  // New cards get the highest ids, so sorting by id keeps older cards on the same page.
  const cards = await PlayerEnrichment.find(LISTED_CARDS, { lastDetailSyncedAt: 1 })
    .sort({ _id: 1 })
    .skip((page - 1) * CARDS_PER_SITEMAP)
    .limit(CARDS_PER_SITEMAP)
    .lean();
  if (!cards.length) return null;
  return wrap('urlset', cards.map(({ _id, lastDetailSyncedAt }) => {
    const lastmod = lastDetailSyncedAt ? `<lastmod>${lastDetailSyncedAt.toISOString().slice(0, 10)}</lastmod>` : '';
    return `<url><loc>${SITE_ORIGIN}/players/${_id}</loc>${lastmod}</url>`;
  }));
}

// `/sitemap-players.xml` on the site: the list of files, or one file with `?page=`.
export const getPlayerSitemap = async (req, res) => {
  const { page } = req.query;
  try {
    let xml = null;
    if (page === undefined) xml = await sitemapIndex();
    else if (/^[1-9]\d{0,3}$/.test(page)) xml = await sitemapPage(Number(page));

    if (!xml) return res.status(404).set({ ...HEADERS, ...NOT_CACHED }).send('');
    return res.set({ ...HEADERS, ...CACHED }).send(xml);
  } catch (error) {
    console.error('Player sitemap failed:', error.message);
    return res.status(503).set({ ...HEADERS, ...NOT_CACHED }).send('');
  }
};
