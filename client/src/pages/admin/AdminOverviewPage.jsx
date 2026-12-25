import { useQuery } from '@tanstack/react-query';
import { Shield } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { useAdminAnalyticsSummaryQuery } from '../../fco/queries.js';
import { adminMonetizationService } from '../../services/adminMonetization';
import { adminPlacementsService } from '../../services/adminPlacements';
import { adminSync } from '../../services/adminSync';

const ANALYTICS_DAYS = 30;
const JOB_LABELS = { players: 'Player data', events: 'Event data' };

const QUICK_ACTIONS = [
  { to: '/admin/monetization/new', label: '+ New Monetization Item', permission: 'monetization.create', primary: true },
  { to: '/admin/monetization', label: 'View All Items', permission: 'monetization.view' },
  { to: '/admin/placements', label: 'Manage Placements', permission: 'placements.view' },
  { to: '/admin/users', label: 'Manage Users', permission: 'users.view' },
];

const formatNumber = (value) => (value ?? 0).toLocaleString('en-US');
const formatTime = (value) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

// `value` and `note` read the loaded data; until then the card shows its state.
function StatCard({ to, label, query, value, note, warn = false }) {
  const loaded = query.data != null;
  return (
    <Link to={to} className="block rounded-xl border border-hairline bg-surface-1 p-5 hover:bg-surface-2 transition-colors">
      <p className="text-sm text-ink-muted mb-1">{label}</p>
      <p className={`text-2xl font-semibold ${warn ? 'text-amber-300' : 'text-ink'}`}>{loaded ? value(query.data) : '—'}</p>
      <p className="text-xs text-ink-subtle mt-1">{loaded ? note(query.data) : query.isError ? 'Could not load' : 'Loading…'}</p>
    </Link>
  );
}

function PublishedItemsCard() {
  const query = useQuery({
    queryKey: ['adminOverview', 'publishedItems'],
    queryFn: async () => (await adminMonetizationService.list({ status: 'published', limit: 1 })).data,
  });
  return <StatCard to="/admin/monetization" label="Published items" query={query} value={(data) => formatNumber(data.total)} note={() => 'Shown to visitors'} />;
}

function PlacementsCard() {
  const query = useQuery({
    queryKey: ['adminOverview', 'placements'],
    queryFn: async () => (await adminPlacementsService.list()).data.placements,
  });
  return (
    <StatCard to="/admin/placements" label="Active placements" query={query}
      value={(rows) => `${rows.filter((row) => row.enabled).length} / ${rows.length}`} note={() => 'Enabled of all'} />
  );
}

function AnalyticsCards() {
  const query = useAdminAnalyticsSummaryQuery(ANALYTICS_DAYS);
  const period = `Last ${ANALYTICS_DAYS} days`;
  return (
    <>
      <StatCard to="/admin/analytics" label="Impressions" query={query} value={(data) => formatNumber(data.impressions)} note={() => period} />
      <StatCard to="/admin/analytics" label="Clicks" query={query} value={(data) => formatNumber(data.clicks)} note={(data) => `${period} · CTR ${data.ctr}%`} />
    </>
  );
}

function SyncCards() {
  const query = useQuery({ queryKey: ['adminSync', 'status'], queryFn: adminSync.getStatus });
  return Object.entries(JOB_LABELS).map(([name, label]) => {
    const job = query.data?.jobs.find((item) => item.name === name);
    return (
      <StatCard key={name} to="/admin/data-ops" label={label} query={{ data: job, isError: query.isError }} warn={job?.overdue && !job.running}
        value={(data) => (data.running ? 'Running' : data.overdue ? 'Overdue' : 'Up to date')}
        note={(data) => (data.lastSuccessAt ? `Last success ${formatTime(data.lastSuccessAt)}` : 'Never succeeded')} />
    );
  });
}

export default function AdminOverviewPage() {
  const { user } = useAdminAuth();
  const may = (permission) => user?.role === 'owner' || Boolean(user?.permissions?.includes(permission));
  const actions = QUICK_ACTIONS.filter((action) => may(action.permission));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-blue/15">
          <Shield className="h-6 w-6 text-brand-blue" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold text-ink">
            Welcome back, {user?.name ?? 'Admin'}
          </h1>
          <p className="text-sm text-ink-muted">
            {user?.role === 'owner' ? 'Owner' : 'Manager'} · {user?.email}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {may('dataOps.view') && <SyncCards />}
        {may('monetization.view') && <PublishedItemsCard />}
        {may('placements.view') && <PlacementsCard />}
        {may('analytics.view') && <AnalyticsCards />}
      </div>

      {actions.length > 0 && (
        <div className="rounded-xl border border-hairline bg-surface-1 p-5">
          <h2 className="mb-4 text-base font-semibold text-ink">Quick Actions</h2>
          <div className="flex flex-wrap gap-3">
            {actions.map(({ to, label, primary }) => (
              <Link key={to} to={to} className={primary
                ? 'btn-primary text-sm px-4 py-2 rounded-lg'
                : 'rounded-lg border border-hairline bg-surface-2 px-4 py-2 text-sm text-ink hover:bg-surface-3 transition-colors'}>
                {label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
