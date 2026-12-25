// Turns the report of a run into the stored result, and into the text shown on the GitHub Actions run page.
const CLOUDINARY_SETTINGS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];

export function missingSettings(env, { uploads }) {
  const needed = ['MONGODB_URI', ...(uploads && !env.CLOUDINARY_URL?.trim() ? CLOUDINARY_SETTINGS : [])];
  return needed.filter((name) => !env[name]?.trim());
}

// The repository is public, so everyone can read the log. Driver errors contain the server address.
export function hideDatabase(text) {
  return String(text)
    .replace(/mongodb(\+srv)?:\/\/\S+/g, '<database>')
    .replace(/[\w.-]+\.mongodb\.net(:\d+)?/g, '<database>');
}

// Game ids only improve the price reset times, so a problem there does not make the run fail.
export function summarize({ seasons, players, uic, ids, details, seconds }) {
  const errors = [seasons?.problems, players?.problems, players?.aborted, uic?.problems, uic?.aborted, details?.aborted].flat().filter(Boolean).map(hideDatabase);
  const { cards = 0, added = 0, changed = 0, rejected = 0, hidden = 0 } = players?.totals || {};
  const { saved = 0, failed = 0, left = 0 } = details?.totals || {};
  const parts = [
    players && `${cards} cards checked: ${added} new, ${changed} changed, ${hidden} hidden, ${players.pending.length} seasons left`,
    uic && `${uic.totals.saved} UICs added, ${uic.totals.corrected} corrected, ${uic.totals.left} left`,
    ids && (ids.aborted || `${ids.totals.saved} game ids added, ${ids.totals.notFound} not found`),
    details && `${saved} details read, ${failed} failed, ${left} left`,
  ].filter(Boolean);
  return {
    ok: !errors.length,
    errors,
    processed: cards + saved + failed,
    inserted: added,
    updated: changed + saved,
    failed: rejected + failed,
    message: `${parts.join('; ') || 'Seasons updated'} (${seconds}s)`,
  };
}

export function toMarkdown(report) {
  const { ok, errors } = summarize(report);
  const { seasons, players, uic, ids, details, dryRun, seconds } = report;
  const rows = [
    ...(seasons?.seasons ? [
      ['Seasons', seasons.seasons],
      ['New seasons', seasons.added.join(', ') || 0],
      ['Hidden seasons', seasons.hidden.join(', ') || 0],
    ] : []),
    ...(players ? [
      ['Cards checked', players.totals.cards],
      ['New cards', players.totals.added],
      ['Changed cards', players.totals.changed],
      ['Missing cards', players.totals.missing],
      ['Hidden cards', players.totals.hidden],
      ['Seasons left for the next run', players.pending.length],
    ] : []),
    ...(uic ? [
      ['UICs added', uic.totals.saved],
      ['UICs corrected', uic.totals.corrected],
      ['Cards without UIC', uic.totals.left],
    ] : []),
    ...(ids ? [
      ['Game ids added', ids.totals.saved],
      ['Players without game id', ids.totals.notFound],
    ] : []),
    ...(details ? [
      ['Details read', details.totals.saved],
      ['Details failed', details.totals.failed],
      ['Details left', details.totals.left],
    ] : []),
    ['Minutes', Math.round(seconds / 60)],
  ];
  return [
    `### Player sync finished${ok ? '' : ' with problems'}`,
    '',
    ...(dryRun ? ['Dry run: nothing was written.', ''] : []),
    '| | |',
    '|---|---|',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
    ...(ok ? [] : ['', '**Problems**', '', ...errors.map((error) => `- ${error}`)]),
    '',
  ].join('\n');
}

export const failureMarkdown = (error) => `### Player sync failed\n\n${hideDatabase(error.message)}\n`;
