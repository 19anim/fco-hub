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

export function summarize({ seasons, players, details, seconds }) {
  const errors = [seasons?.problems, players?.problems, players?.aborted, details?.aborted].flat().filter(Boolean).map(hideDatabase);
  const { cards = 0, added = 0, changed = 0, rejected = 0, hidden = 0 } = players?.totals || {};
  const { saved = 0, failed = 0, left = 0 } = details?.totals || {};
  const parts = [
    players && `${cards} cards checked: ${added} new, ${changed} changed, ${hidden} hidden, ${players.pending.length} seasons left`,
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
  const { seasons, players, details, dryRun, seconds } = report;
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
