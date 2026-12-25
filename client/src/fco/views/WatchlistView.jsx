import { useMemo, useState } from 'react';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { usePlayersQuery } from '../queries.js';
import { cleanName } from '../helpers.js';
import { PlayerAvatar, OvrBox, PosPill, SeasonChip, EmptyState, SkeletonRow, Button } from '../ui.jsx';
import { useNow } from '../../hooks/useNow.js';
import { PriceResetCell } from '../components/PriceReset.jsx';
import { sortByReset } from '../priceReset.js';
import * as I from '../Icons.jsx';

const SORTS = [['reset', 'Sắp reset giá'], ['ovr', 'OVR']];

export default function WatchlistView({ watch, onToggleWatch, onSelect }) {
  useDocumentMeta({
    title: 'Theo dõi',
    description: 'Danh sách cầu thủ FCOnline bạn đang theo dõi.',
    path: '/watchlist',
  });
  const queryFilters = useMemo(() => watch.length ? { ids: watch, pageSize: 100 } : null, [watch]);
  const { data: playersRes, isLoading: loading } = usePlayersQuery(queryFilters);
  const [sort, setSort] = useState('reset');
  const now = useNow(15_000);
  const watched = (playersRes?.players ?? []).filter(p => watch.includes(p.id));
  const players = sort === 'reset' ? sortByReset(watched, now) : watched;

  if (!watch.length) {
    return (
      <EmptyState icon={I.Star} title="Danh sách theo dõi trống"
        body="Bấm biểu tượng ★ ở bất kỳ cầu thủ nào trong Database để thêm vào đây."
      />
    );
  }

  return (
    <div className="fco-db" style={{ '--accent-view': '#ec4899' }}>
      <div className="fco-watch-head">
        <div>
          <h2 className="fco-h2" style={{ marginBottom: 4 }}>Theo dõi</h2>
          <p className="fco-sub" style={{ margin: 0 }}><b>{watch.length}</b> cầu thủ đang theo dõi</p>
        </div>
        <div className="fco-seg fco-watch-sort" role="group" aria-label="Sắp xếp">
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" className={`fco-seg-btn${sort === key ? ' on' : ''}`} aria-pressed={sort === key} onClick={() => setSort(key)}>{label}</button>
          ))}
        </div>
        <Button variant="ghost" size="sm" icon={I.X} onClick={() => { if (window.confirm('Xoá toàn bộ danh sách theo dõi?')) watch.forEach(id => onToggleWatch(id)); }}>
          Xoá tất cả
        </Button>
      </div>

      <div className="fco-rows">
        {loading
          ? Array.from({ length: Math.min(watch.length, 6) }).map((_, i) => <SkeletonRow key={i} />)
          : players.map(p => (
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
                <div style={{ display: 'flex', gap: 14, marginLeft: 'auto' }}>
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
