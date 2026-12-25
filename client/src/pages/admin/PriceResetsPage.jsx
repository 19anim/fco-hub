import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock } from 'lucide-react';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { adminPriceResets } from '../../services/adminPriceResets';

const LIST_KEY = ['adminPriceResets', 'list'];
const seasonKey = (code) => ['adminPriceResets', 'season', code];

const STATUS = {
  reliable: { label: 'Calculated', className: 'bg-emerald-500/15 text-emerald-400', help: 'The anchors agree, so every card with a player id has a time.' },
  rough: { label: 'Calculated, rough', className: 'bg-yellow-500/15 text-yellow-400', help: 'The anchors follow the player ids with a lot of noise. Times may be about 10 minutes off.' },
  perCard: { label: 'Card by card', className: 'bg-brand-blue/15 text-brand-blue', help: 'This season follows no order, so every time only counts for its own card.' },
  mismatch: { label: 'Anchors disagree', className: 'bg-red-500/15 text-red-400', help: 'The anchors do not follow the player ids. Visitors only see the cards that were entered here.' },
  few: { label: 'Needs 3 anchors', className: 'bg-yellow-500/15 text-yellow-400', help: 'Three cards with a known time are needed to calculate the others.' },
  none: { label: 'No data', className: 'bg-surface-3 text-ink-muted', help: 'Nothing is known about this season yet.' },
};
const SOURCES = { admin: 'Entered here', reference: 'Reference' };

const buttonClass = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const fieldClass = 'h-8 rounded-lg border border-hairline bg-canvas-dark px-2 text-xs text-ink outline-none focus:border-brand-blue';
const headClass = 'px-4 py-2 text-left text-xs font-medium text-ink-muted whitespace-nowrap';

const formatMinute = (minute) => `${minute < 60 ? 'Even' : 'Odd'} :${String(minute % 60).padStart(2, '0')}`;
const formatWindow = (window) => (window ? `${formatMinute(window.start)} – ${formatMinute(window.end)}` : '—');
const errorText = (error) => error.response?.data?.message || error.message;

function StatusBadge({ status }) {
  const { label, className, help } = STATUS[status] || STATUS.none;
  return <span title={help} className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}>{label}</span>;
}

function ErrorBox({ error }) {
  if (!error) return null;
  return <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">{errorText(error)}</p>;
}

function SeasonList({ onOpen }) {
  const { data: seasons, error } = useQuery({ queryKey: LIST_KEY, queryFn: adminPriceResets.list });
  if (error) return <ErrorBox error={error} />;
  if (!seasons) return <p className="text-sm text-ink-muted">Loading...</p>;
  return (
    <section className="overflow-x-auto rounded-xl border border-hairline bg-surface-1">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-hairline">
            {['Season', 'Status', 'Anchors', 'Cards with a time', 'Visitors'].map((title) => <th key={title} scope="col" className={headClass}>{title}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline text-ink-muted">
          {seasons.map((season) => (
            <tr key={season.code} className="hover:bg-surface-2">
              <th scope="row" className="px-4 py-2 text-left font-medium">
                <button type="button" className="text-ink hover:text-brand-blue" onClick={() => onOpen(season)}>{season.name}</button>
              </th>
              <td className="px-4 py-2"><StatusBadge status={season.status} /></td>
              <td className="px-4 py-2 tabular-nums">{season.anchors}</td>
              <td className="px-4 py-2 tabular-nums">{season.known} of {season.cards}</td>
              <td className="px-4 py-2 text-xs">{season.hidden ? 'Hidden' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function AnchorForm({ card, saving, onSave }) {
  const current = card.minute;
  const [odd, setOdd] = useState(current !== null && current >= 60);
  const [minute, setMinute] = useState(current === null ? '' : String(current % 60));
  const value = Number(minute);
  const valid = minute !== '' && Number.isInteger(value) && value >= 0 && value < 60;
  return (
    <form
      className="flex items-center justify-end gap-1.5"
      onSubmit={(event) => { event.preventDefault(); if (valid) onSave(card.uic, value + (odd ? 60 : 0)); }}
    >
      <select aria-label={`Hour of ${card.name}`} className={fieldClass} value={odd ? 'odd' : 'even'} onChange={(event) => setOdd(event.target.value === 'odd')}>
        <option value="even">Even</option>
        <option value="odd">Odd</option>
      </select>
      <input
        aria-label={`Minute of ${card.name}`}
        className={`${fieldClass} w-14`}
        type="number" min="0" max="59" placeholder="min"
        value={minute}
        onChange={(event) => setMinute(event.target.value)}
      />
      <button type="submit" className={buttonClass} disabled={!valid || saving}>Save</button>
      {card.source && <button type="button" className={buttonClass} disabled={saving} onClick={() => onSave(card.uic, null)}>Remove</button>}
    </form>
  );
}

function SeasonDetail({ season, mayEdit, onBack }) {
  const [all, setAll] = useState(false);
  const queryClient = useQueryClient();
  const { data, error } = useQuery({ queryKey: seasonKey(season.code), queryFn: () => adminPriceResets.getSeason(season.code) });
  const save = useMutation({
    mutationFn: (work) => work(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['adminPriceResets'] }),
  });
  const cards = data?.cards ?? [];
  const shown = all ? cards : cards.filter((card) => card.source || card.suggested || card.reported);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass} onClick={onBack}><ArrowLeft className="h-3 w-3" /> Seasons</button>
        <h2 className="text-base font-semibold text-ink">{season.name}</h2>
        {data && <StatusBadge status={data.status} />}
        {data && mayEdit && (
          <button
            type="button"
            className={`${buttonClass} ml-auto`}
            disabled={save.isPending}
            onClick={() => save.mutate(() => adminPriceResets.setHidden(season.code, !data.hidden))}
          >
            {data.hidden ? 'Show to visitors' : 'Hide from visitors'}
          </button>
        )}
      </div>
      <ErrorBox error={error || save.error} />
      {!data && !error && <p className="text-sm text-ink-muted">Loading...</p>}
      {data && (
        <>
          <p className="text-xs text-ink-muted">
            {(STATUS[data.status] || STATUS.none).help} Enter the first minute of the window, in Vietnam time. Suggested cards help the most.
          </p>
          <section className="overflow-x-auto rounded-xl border border-hairline bg-surface-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-hairline">
                  {['Card', 'Window', 'Source', 'Off the line', 'Visitors say', ''].map((title) => <th key={title} scope="col" className={headClass}>{title}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-ink-muted">
                {shown.map((card) => (
                  <tr key={card.uic}>
                    <th scope="row" className="px-4 py-2 text-left font-medium text-ink whitespace-nowrap">
                      {card.name} <span className="text-xs font-normal text-ink-subtle">{card.position} {card.overall}</span>
                      {card.suggested && <span className="ml-2 text-xs font-normal text-brand-blue">Suggested</span>}
                    </th>
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">{formatWindow(card.window)}</td>
                    <td className="px-4 py-2 text-xs whitespace-nowrap">{SOURCES[card.source] || (card.window ? 'Calculated' : card.playerId ? '' : 'No player id')}</td>
                    <td className={`px-4 py-2 text-xs whitespace-nowrap ${card.error > 2 ? 'text-red-400' : ''}`}>{card.error === null ? '' : `${card.error.toFixed(1)} min`}</td>
                    <td className="px-4 py-2 text-xs whitespace-nowrap">{card.reported ? formatWindow(card.reported) : ''}</td>
                    <td className="px-4 py-2">
                      {mayEdit && (
                        <AnchorForm
                          // A saved value replaces what was typed.
                          key={`${card.source}-${card.minute}`}
                          card={card}
                          saving={save.isPending}
                          onSave={(uic, minute) => save.mutate(() => adminPriceResets.setAnchor(season.code, uic, minute))}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-hairline px-5 py-2.5 text-xs text-ink-muted hover:text-ink">
              {all ? 'Show only anchors and suggestions' : `Show all ${cards.length} cards`}
            </button>
          </section>
        </>
      )}
    </div>
  );
}

export default function PriceResetsPage() {
  const { user } = useAdminAuth();
  const mayEdit = user?.role === 'owner' || Boolean(user?.permissions?.includes('priceResets.edit'));
  const [season, setSeason] = useState(null);
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-blue/15">
          <Clock className="h-5 w-5 text-brand-blue" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-ink">Price Resets</h1>
          <p className="text-xs text-ink-subtle">Known times of a few cards give the times of a whole season</p>
        </div>
      </div>
      {season
        ? <SeasonDetail key={season.code} season={season} mayEdit={mayEdit} onBack={() => setSeason(null)} />
        : <SeasonList onOpen={setSeason} />}
    </div>
  );
}
