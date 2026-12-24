// What the web server still asks FIFAAddict while a visitor waits: a missing card detail, the team colors
// of a squad and the clubs of a league. Everything else is loaded by the nightly sync (src/sync/).
import { buildDetailUpdate } from '../sync/detailParser.js';
import { normalizeText } from '../sync/parsers.js';
import { createSourceClient } from '../sync/sourceClient.js';
import { saveCard } from './cardStore.js';

// Gives up early instead of retrying for minutes.
const source = createSourceClient({ maxAttempts: 2, timeoutMs: 15_000, maxConsecutiveErrors: Infinity });

// Leagues whose name on the site is not simply the text of their link.
const LEAGUE_SLUGS = new Map([
  ['Spain Primera Division', 'spain-la-liga'],
  ['LaLiga', 'spain-la-liga'],
]);

export function getLeagueSlug(league) {
  const name = normalizeText(league);
  return LEAGUE_SLUGS.get(name) || name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function fetchTeamsByLeague(league, client = source) {
  const slug = getLeagueSlug(league);
  return slug ? client.listTeams(slug) : [];
}

export const fetchTeamColor = (payload) => source.fetchTeamColor(payload);

export async function ensureCardDetail(card, { client = source, save = saveCard } = {}) {
  // Many cards have no traits at all, so a missing trait does not mean the detail is missing.
  if (card.lastDetailSyncedAt && !card.detailStale) return card;
  return save({ _id: card._id }, buildDetailUpdate(await client.fetchCard(card.sourceUid), card));
}
