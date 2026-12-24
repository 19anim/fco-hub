import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Database, ExternalLink, Play, RefreshCw } from 'lucide-react';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { adminSync } from '../../services/adminSync';

const STATUS_KEY = ['adminSync', 'status'];
const REFRESH_MS = 15_000;
const SEASONS_SHOWN = 12;

const JOBS = {
  players: { label: 'Players', schedule: 'Every night at 03:17', desc: 'Seasons, badges and card images, the card list, then the details of new and changed cards.' },
  events: { label: 'Events', schedule: 'Every two hours', desc: 'Event pages of Garena, with the dates from their guide popup.' },
};
const SOURCE_LABELS = { 'player-sync': 'Players', 'event-scan': 'Events' };

const STATUS_STYLES = {
  success: 'bg-emerald-500/15 text-emerald-400',
  running: 'bg-yellow-500/15 text-yellow-400',
  failed: 'bg-red-500/15 text-red-400',
  stopped: 'bg-surface-3 text-ink-muted',
};

const buttonClass = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const formatNumber = (value) => (value ?? 0).toLocaleString('en-US');
const formatTime = (value) => (value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');
const percent = (part, whole) => (whole ? Math.floor((part / whole) * 100) : 0);

function formatAge(value) {
  const hours = Math.floor((Date.now() - new Date(value)) / 3600_000);
  if (hours < 1) return 'less than an hour';
  return hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
}

function duration({ startedAt, finishedAt }) {
  if (!finishedAt) return '—';
  const minutes = Math.round((new Date(finishedAt) - new Date(startedAt)) / 60_000);
  return minutes < 1 ? '< 1 min' : `${minutes} min`;
}

function StatusBadge({ status }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] || STATUS_STYLES.stopped}`}>{status}</span>;
}

function LogLink({ url }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-blue hover:underline">
      Log <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function StatCard({ label, value, note }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-1 p-4">
      <p className="text-2xl font-semibold text-ink">{value}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{label}</p>
      {note && <p className="mt-1 text-xs text-ink-subtle">{note}</p>}
    </div>
  );
}

function JobCard({ job, canStart, mayRun, starting, onStart }) {
  const { label, schedule, desc } = JOBS[job.name];
  const { latest } = job;
  return (
    <section className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">{label}</h2>
          <p className="mt-0.5 text-xs text-ink-subtle">{schedule}</p>
        </div>
        {mayRun && canStart && (
          <button type="button" className={buttonClass} disabled={job.running || starting} onClick={() => onStart(job.name)}>
            <Play className="h-3 w-3" /> {job.running ? 'Running' : `Sync ${label.toLowerCase()} now`}
          </button>
        )}
        {mayRun && !canStart && (
          <a className={buttonClass} href={job.workflowUrl} target="_blank" rel="noopener noreferrer">
            Start on GitHub <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      <p className="text-xs text-ink-muted">{desc}</p>

      {job.overdue && (
        <p className="flex items-center gap-2 rounded-lg bg-yellow-500/10 px-3 py-2 text-xs text-yellow-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {job.lastSuccessAt ? `No successful run for ${formatAge(job.lastSuccessAt)}` : 'No successful run yet'}
        </p>
      )}
      {latest ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-ink-muted">
            <StatusBadge status={latest.status} /> {formatTime(latest.startedAt)} <LogLink url={latest.url} />
          </div>
          {latest.message && <p className="text-xs text-ink-muted">{latest.message}</p>}
          {latest.errors.length > 0 && (
            <ul className="space-y-1 text-xs text-red-400">
              {latest.errors.slice(0, 5).map((error) => <li key={error}>{error}</li>)}
              {latest.errors.length > 5 && <li>and {latest.errors.length - 5} more</li>}
            </ul>
          )}
        </div>
      ) : <p className="text-xs text-ink-subtle">This job has not run yet.</p>}
    </section>
  );
}

const headClass = 'px-4 py-2 text-left text-xs font-medium text-ink-muted';

function Seasons({ seasons }) {
  const [all, setAll] = useState(false);
  return (
    <section className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
      <div className="border-b border-hairline px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">Seasons</h2>
        <p className="text-xs text-ink-subtle">The least complete come first</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-hairline">
              {['Season', 'Cards', 'With details', 'With UIC', 'Card list read', 'Notes'].map((title) => <th key={title} scope="col" className={headClass}>{title}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline text-ink-muted">
            {(all ? seasons : seasons.slice(0, SEASONS_SHOWN)).map((season) => (
              <tr key={season.code}>
                <th scope="row" className="px-4 py-2 text-left font-medium text-ink whitespace-nowrap">{season.name}</th>
                <td className="px-4 py-2 tabular-nums">{formatNumber(season.cards)}</td>
                <td className="px-4 py-2 tabular-nums">{percent(season.details, season.cards)}%</td>
                <td className="px-4 py-2 tabular-nums">{percent(season.uic, season.cards)}%</td>
                <td className="px-4 py-2 whitespace-nowrap">{formatTime(season.scannedAt)}</td>
                <td className="px-4 py-2 text-xs text-yellow-400">
                  {[!season.complete && 'Card list not complete', !season.hasSprite && 'No badge'].filter(Boolean).join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {seasons.length > SEASONS_SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-hairline px-5 py-2.5 text-xs text-ink-muted hover:text-ink">
          {all ? 'Show fewer' : `Show all ${seasons.length} seasons`}
        </button>
      )}
    </section>
  );
}

function Runs({ runs }) {
  return (
    <section className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
      <h2 className="border-b border-hairline px-5 py-3 text-sm font-semibold text-ink">Latest runs</h2>
      <div className="divide-y divide-hairline">
        {runs.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-xs text-ink-muted">
            <StatusBadge status={run.status} />
            <span className="font-medium text-ink">{SOURCE_LABELS[run.source] || run.source}</span>
            <span>{formatTime(run.startedAt)}</span>
            <span>{duration(run)}</span>
            <span className="min-w-0 flex-1 truncate" title={run.message}>{run.message}</span>
            <LogLink url={run.url} />
          </div>
        ))}
        {!runs.length && <p className="px-5 py-4 text-xs text-ink-subtle">No runs yet.</p>}
      </div>
    </section>
  );
}

export default function DataOpsPage() {
  const { user } = useAdminAuth();
  const mayRun = user?.role === 'owner' || Boolean(user?.permissions?.includes('dataOps.run'));
  const queryClient = useQueryClient();
  const { data, error, isFetching, refetch } = useQuery({ queryKey: STATUS_KEY, queryFn: adminSync.getStatus, refetchInterval: REFRESH_MS });

  const action = useMutation({
    mutationFn: (run) => run(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: STATUS_KEY }),
  });
  const confirmAndRun = (question, run) => {
    if (window.confirm(question)) action.mutate(run);
  };
  const { totals } = data || {};

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-blue/15">
            <Database className="h-5 w-5 text-brand-blue" />
          </div>
          <h1 className="text-xl font-semibold text-ink">Data Ops</h1>
        </div>
        <button type="button" onClick={() => refetch()} className={buttonClass}>
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          Could not load the sync status: {error.response?.data?.message || error.message}
        </p>
      )}
      {(action.data || action.error) && (
        <p role="status" className={`rounded-xl border border-hairline bg-surface-1 px-4 py-3 text-sm ${action.error ? 'text-red-400' : 'text-ink-muted'}`}>
          {action.error ? action.error.response?.data?.message || action.error.message : action.data}
        </p>
      )}
      {!data && !error && <p className="text-sm text-ink-muted">Loading...</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Cards" value={formatNumber(totals.cards)} note={totals.failed ? `${formatNumber(totals.failed)} could not be read last time` : ''} />
            <StatCard label="With details" value={`${percent(totals.details, totals.cards)}%`} note={`${formatNumber(totals.cards - totals.details)} left`} />
            <StatCard label="With UIC (team colors)" value={`${percent(totals.uic, totals.cards)}%`} note={`${formatNumber(totals.cards - totals.uic)} left`} />
            <StatCard
              label="Seasons"
              value={formatNumber(totals.seasons)}
              note={[totals.incompleteSeasons && `${totals.incompleteSeasons} not complete`, totals.withoutSprite && `${totals.withoutSprite} without a badge`].filter(Boolean).join(', ')}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {data.jobs.map((job) => (
              <JobCard
                key={job.name}
                job={job}
                canStart={data.canStart}
                mayRun={mayRun}
                starting={action.isPending}
                onStart={(name) => confirmAndRun(`Start the ${JOBS[name].label.toLowerCase()} sync now?`, () => adminSync.start(name))}
              />
            ))}
          </div>

          <Runs runs={data.runs} />
          <Seasons seasons={data.seasons} />

          {mayRun && (
            <section className="flex items-center justify-between gap-4 rounded-xl border border-hairline bg-surface-1 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">UIC</h2>
                <p className="mt-0.5 text-xs text-ink-muted">Team colors need the base player of every card. This still runs on the web server and is not part of the nightly sync.</p>
              </div>
              <button type="button" className={buttonClass} disabled={action.isPending} onClick={() => confirmAndRun('Fill in the missing UIC now?', adminSync.backfillUic)}>
                <Play className="h-3 w-3" /> Fill in missing UIC
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
