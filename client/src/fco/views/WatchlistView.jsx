import { useState } from 'react';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { usePlayersByIdsQuery } from '../queries.js';
import { cleanName, formatCoins } from '../helpers.js';
import { WATCH_GROUPS, WATCH_SORTS, buildWatchRows, readWatchView, saveWatchView } from '../watchlistRows.js';
import { PlayerAvatar, OvrBox, PosPill, SeasonChip, EmptyState, SkeletonRow, Button } from '../ui.jsx';
import { useNow } from '../../hooks/useNow.js';
import { PriceResetCell } from '../components/PriceReset.jsx';
import * as I from '../Icons.jsx';

export default function WatchlistView({ watch, onToggleWatch, onSelect }) {
  useDocumentMeta({
    title: 'Theo dõi',
    description: 'Danh sách cầu thủ FCOnline bạn đang theo dõi.',
    path: '/watchlist',
  });
  const [view, setView] = useState(readWatchView);
  const { data, isLoading: loading, isError, isFetching, isPlaceholderData, refetch } = usePlayersByIdsQuery(watch);
  // A card just removed from the list is still in the previous answer while the new one loads.
  const players = (data ?? []).filter(p => watch.includes(p.id));
  const now = useNow(15_000);
  const rows = buildWatchRows(players, watch, view, now);
  const found = new Set(players.map(p => p.id));
  const gone = data && !isPlaceholderData ? watch.filter(id => !found.has(id)) : [];

  function changeView(change) {
    const next = { ...view, ...change };
    setView(next);
    saveWatchView(next);
  }

  if (!watch.length) {
    return (
      <EmptyState icon={I.Star} title="Danh sách theo dõi trống"
        body="Bấm biểu tượng ★ ở bất kỳ cầu thủ nào trong Database để thêm vào đây."
      />
    );
  }

  if (isError && !data) {
    return (
      <div role="alert">
        <EmptyState icon={I.Alert} title="Không tải được danh sách"
          body="Máy chủ chưa trả lời. Các cầu thủ bạn theo dõi vẫn được giữ, hãy thử lại sau ít phút."
          action={<Button variant="primary" size="sm" icon={I.Refresh} loading={isFetching} onClick={() => refetch()}>Thử lại</Button>}
        />
      </div>
    );
  }

  return (
    <div className="fco-db" style={{ '--accent-view': '#ec4899' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <h2 className="fco-h2" style={{ marginBottom: 4 }}>Theo dõi</h2>
          <p className="fco-sub" style={{ margin: 0 }}><b>{watch.length}</b> cầu thủ đang theo dõi</p>
        </div>
        <Button variant="ghost" size="sm" icon={I.X} onClick={() => { if (window.confirm('Xoá toàn bộ danh sách theo dõi?')) watch.forEach(id => onToggleWatch(id)); }}>
          Xoá tất cả
        </Button>
      </div>

      <div className="fco-watch-tools">
        <div className="fco-seg" role="group" aria-label="Lọc theo tuyến">
          {WATCH_GROUPS.map(({ value, label }) => (
            <button key={value} type="button" className={`fco-seg-btn${view.group === value ? ' on' : ''}`}
              aria-pressed={view.group === value} onClick={() => changeView({ group: value })}>
              {label}
            </button>
          ))}
        </div>
        <label className="fco-watch-sort">
          Sắp xếp
          <select className="fa-select" value={view.sort} onChange={e => changeView({ sort: e.target.value })}>
            {WATCH_SORTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      {gone.length > 0 && (
        <div className="fco-watch-gone" role="status">
          <span><b>{gone.length}</b> thẻ không còn trong dữ liệu nên không hiện ở đây.</span>
          <Button variant="outline" size="sm" onClick={() => gone.forEach(id => onToggleWatch(id))}>Bỏ khỏi danh sách</Button>
        </div>
      )}

      {players.length > 0 && rows.length === 0 && (
        <p className="fco-sub">
          Chưa theo dõi {WATCH_GROUPS.find(({ value }) => value === view.group).label.toLowerCase()} nào.
        </p>
      )}

      <div className="fco-rows">
        {loading
          ? Array.from({ length: Math.min(watch.length, 6) }).map((_, i) => <SkeletonRow key={i} />)
          : rows.map(p => (
              <div key={p.id} className="fco-row fco-watch-row" role="button" tabIndex={0}
                onClick={() => onSelect(p.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.id); } }}>
                <PlayerAvatar player={p} size={40} />
                <div className="fco-row-player">
                  <div>
                    <div className="fco-row-name">{cleanName(p.name)}</div>
                    <div className="fco-row-sub">
                      <SeasonChip code={p.season} img={p.seasonImg} />
                      {' '}<PosPill pos={p.primaryPos} />
                      {p.club && <span style={{ marginLeft: 4 }}>{p.club}</span>}
                    </div>
                  </div>
                </div>
                <PriceResetCell reset={p.priceReset} now={now} />
                <OvrBox value={p.ovr} pos={p.primaryPos} size="sm" />
                <div className="fco-watch-nums">
                  {p.price > 0 && (
                    <div className="fco-watch-price" style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-faint)' }}>Giá</div>
                      <div style={{ fontFamily: 'var(--mono)', fontWeight: 700, fontSize: 13 }}>{formatCoins(p.price)}</div>
                    </div>
                  )}
                  {p.salary > 0 && (
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-faint)' }}>Lương</div>
                      <div style={{ fontFamily: 'var(--mono)', fontWeight: 700, fontSize: 13 }}>{Number(p.salary).toLocaleString('en-US')}</div>
                    </div>
                  )}
                </div>
                <button className="fco-star on"
                  onClick={e => { e.stopPropagation(); onToggleWatch(p.id); }}
                  aria-label="Bỏ theo dõi"
                  title="Bỏ theo dõi">
                  <I.StarFill size={14} />
                </button>
                <I.ChevronRight size={16} className="fco-row-chev" aria-hidden="true" style={{ color: 'var(--text-faint)', flex: '0 0 16px' }} />
              </div>
            ))
        }
      </div>
    </div>
  );
}
