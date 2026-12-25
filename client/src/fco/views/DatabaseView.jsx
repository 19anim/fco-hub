import { useState, useRef, useMemo, useEffect } from 'react';
import { useDebouncedValue } from '../../hooks/useDebouncedValue.js';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { BACKEND_SEARCH_DEBOUNCE_MS, canRunBackendSearch, normalizeBackendSearch } from '../../utils/backendSearch.js';
import { usePlayersQuery, useMetaQuery, useClubsByLeagueQuery } from '../queries.js';
import { formatCoins, statColor, cleanName } from '../helpers.js';
import PlayerSearchForm from '../components/PlayerSearchForm.jsx';
import {
  PlayerAvatar, OvrBox, PosPill, SeasonChip, TrustBadge,
  Button, IconButton, FilterChip, EmptyState, SkeletonRow,
} from '../ui.jsx';
import { PriceResetTime } from '../components/PriceReset.jsx';
import * as I from '../Icons.jsx';
import { SEASONS_META } from '../constants.js';
import { getSeasonSprite, resolveSeasonSprite } from '../seasonSprites.js';
import { PLAYER_SORTS, RESET_FILTERS, pickOption, shouldClearCareerClubForLeagueChange } from './DatabaseView.filters.js';
import { useAssets } from '../assets/AssetProvider.jsx';

const MAIN_STATS = [
  { key: 'pace',      label: 'PAC' },
  { key: 'shooting',  label: 'SHO' },
  { key: 'passing',   label: 'PAS' },
  { key: 'dribbling', label: 'DRI' },
  { key: 'defending', label: 'DEF' },
  { key: 'physical',  label: 'PHY' },
];

const PAGE_SIZES = [12, 24, 48];
const DEFAULT_SORT     = 'ovr_desc';
const DEFAULT_OVR      = [50, 150];
const POSITION_GROUPS = {
  GK:  ['GK'],
  DEF: ['CB', 'LB', 'RB', 'LWB', 'RWB'],
  MID: ['CDM', 'CM', 'CAM', 'LM', 'RM'],
  FWD: ['ST', 'CF', 'LW', 'RW'],
};

function formatPosChipValue(selected) {
  if (selected.length === 0) return '';
  const displayParts = [];
  let remaining = [...selected];
  for (const [group, subs] of Object.entries(POSITION_GROUPS)) {
    if (subs.every(p => selected.includes(p))) {
      displayParts.push(group);
      remaining = remaining.filter(p => !subs.includes(p));
    }
  }
  displayParts.push(...remaining);
  return displayParts.join(', ');
}
const DEFAULT_SALARY   = 999999;
const DEFAULT_PRICE    = 999999;
const DEFAULT_PAGESIZE = 12;

// ── URL query-string ↔ filter helpers ────────────────────────────────────────
// We use the REAL URL search (?...), completely separate from the hash (#/db).
// This avoids any collision between route params and filter params.

function readQS() {
  return new URLSearchParams(window.location.search);
}

function writeQS(p) {
  const qs = p.toString();
  const next = qs ? `${window.location.pathname}?${qs}${window.location.hash}` : `${window.location.pathname}${window.location.hash}`;
  if (window.location.href !== next) window.history.replaceState(null, '', next);
}

function filtersFromQS() {
  const p = readQS();
  const ovrMinVal = p.get('ovrMin');
  const ovrMaxVal = p.get('ovrMax');
  const salVal = p.get('sal');
  const priceVal = p.get('price');
  const pageVal = p.get('page');
  const sizeVal = p.get('size');

  const ovrMin = ovrMinVal && !isNaN(ovrMinVal) ? Number(ovrMinVal) : DEFAULT_OVR[0];
  const ovrMax = ovrMaxVal && !isNaN(ovrMaxVal) ? Number(ovrMaxVal) : DEFAULT_OVR[1];
  const salaryMax = salVal && !isNaN(salVal) ? Number(salVal) : DEFAULT_SALARY;
  const priceMax = priceVal && !isNaN(priceVal) ? Number(priceVal) : DEFAULT_PRICE;
  const page = pageVal && !isNaN(pageVal) ? Number(pageVal) : 1;
  const pageSize = sizeVal && !isNaN(sizeVal) ? Number(sizeVal) : DEFAULT_PAGESIZE;

  return {
    search: p.get('q') || '',
    posGroups: p.get('pos') ? p.get('pos').split(',').map(x => x.trim()).filter(Boolean) : [],
    seasons: p.get('sea') ? p.get('sea').split(',').map(x => x.trim()).filter(Boolean) : [],
    ovr: [ovrMin, ovrMax],
    salaryMax,
    priceMax,
    resetWithin: pickOption(RESET_FILTERS, p.get('reset'), ''),
    sort: pickOption(PLAYER_SORTS, p.get('sort'), DEFAULT_SORT),
    page,
    pageSize,
    league: p.get('league') || '',
    nation: p.get('nation') || '',
    club: p.get('club') || '',
    preferredFoot: p.get('foot') || '',
    weakFoot: p.get('wf') || '',
    skillMoves: p.get('sm') || '',
    workRateAttack: p.get('wra') || '',
    workRateDefense: p.get('wrd') || '',
    heightMin: p.get('hMin') || '',
    heightMax: p.get('hMax') || '',
    weightMin: p.get('wtMin') || '',
    weightMax: p.get('wtMax') || '',
    reputation: p.get('rep') || '',
    statFilter: p.get('stat') || '',
    statMin: p.get('statMin') || '',
    statMax: p.get('statMax') || '',
  };
}

function filtersToQS(f) {
  const p = new URLSearchParams();
  if (f.search)                    p.set('q',      f.search);
  if (f.posGroups.length)          p.set('pos',    f.posGroups.join(','));
  if (f.seasons && f.seasons.length) p.set('sea',   f.seasons.join(','));
  if (f.ovr[0] > DEFAULT_OVR[0])  p.set('ovrMin', f.ovr[0]);
  if (f.ovr[1] < DEFAULT_OVR[1])  p.set('ovrMax', f.ovr[1]);
  if (f.salaryMax < DEFAULT_SALARY)p.set('sal',    f.salaryMax);
  if (f.priceMax  < DEFAULT_PRICE) p.set('price',  f.priceMax);
  if (f.resetWithin)               p.set('reset',  f.resetWithin);
  if (f.sort !== DEFAULT_SORT)     p.set('sort',   f.sort);
  if (f.page > 1)                  p.set('page',   f.page);
  if (f.pageSize !== DEFAULT_PAGESIZE) p.set('size', f.pageSize);
  if (f.league) p.set('league', f.league);
  if (f.nation) p.set('nation', f.nation);
  if (f.club) p.set('club', f.club);
  if (f.preferredFoot) p.set('foot', f.preferredFoot);
  if (f.weakFoot) p.set('wf', f.weakFoot);
  if (f.skillMoves) p.set('sm', f.skillMoves);
  if (f.workRateAttack) p.set('wra', f.workRateAttack);
  if (f.workRateDefense) p.set('wrd', f.workRateDefense);
  if (f.heightMin) p.set('hMin', f.heightMin);
  if (f.heightMax) p.set('hMax', f.heightMax);
  if (f.weightMin) p.set('wtMin', f.weightMin);
  if (f.weightMax) p.set('wtMax', f.weightMax);
  if (f.reputation) p.set('rep', f.reputation);
  if (f.statFilter) p.set('stat', f.statFilter);
  if (f.statMin) p.set('statMin', f.statMin);
  if (f.statMax) p.set('statMax', f.statMax);
  return p;
}
// ─────────────────────────────────────────────────────────────────────────────

export default function DatabaseView({ isAdmin, watch, onToggleWatch, onSelect }) {
  useDocumentMeta({
    title: 'Cầu thủ',
    description: 'Tra cứu chỉ số, giá thị trường và thông tin chi tiết của tất cả cầu thủ FCOnline.',
    path: '/players',
  });
  const { getAssetUrl } = useAssets();

  // Init from URL query string
  const init = filtersFromQS();
  const [search,    setSearch]    = useState(init.search);
  const debouncedSearch = useDebouncedValue(search, BACKEND_SEARCH_DEBOUNCE_MS);
  const normalizedSearch = normalizeBackendSearch(debouncedSearch);
  const canLoadSearch = canRunBackendSearch(debouncedSearch);
  const [posGroups, setPosGroups] = useState(init.posGroups);
  const [seasons,   setSeasons]   = useState(init.seasons || []);
  const [ovr,       setOvr]       = useState(init.ovr);
  const [salaryMax, setSalaryMax] = useState(init.salaryMax);
  const [priceMax,  setPriceMax]  = useState(init.priceMax);
  const [league,          setLeague]          = useState(init.league || '');
  const [nation,          setNation]          = useState(init.nation || '');
  const [club,            setClub]            = useState(init.club || '');
  const [preferredFoot,   setPreferredFoot]   = useState(init.preferredFoot || '');
  const [weakFoot,        setWeakFoot]        = useState(init.weakFoot || '');
  const [skillMoves,      setSkillMoves]      = useState(init.skillMoves || '');
  const [workRateAttack,  setWorkRateAttack]  = useState(init.workRateAttack || '');
  const [workRateDefense, setWorkRateDefense] = useState(init.workRateDefense || '');
  const [heightMin,       setHeightMin]       = useState(init.heightMin || '');
  const [heightMax,       setHeightMax]       = useState(init.heightMax || '');
  const [weightMin,       setWeightMin]       = useState(init.weightMin || '');
  const [weightMax,       setWeightMax]       = useState(init.weightMax || '');
  const [reputation,      setReputation]      = useState(init.reputation || '');
  const [statFilter,      setStatFilter]      = useState(init.statFilter || '');
  const [statMin,         setStatMin]         = useState(init.statMin || '');
  const [statMax,         setStatMax]         = useState(init.statMax || '');
  const [trait,           setTrait]           = useState(init.trait || '');
  const [resetWithin, setResetWithin] = useState(init.resetWithin);
  const [sort,      setSort]      = useState(init.sort);
  const [page,      setPage]      = useState(init.page);
  const [pageSize,  setPageSize]  = useState(init.pageSize);

  const previousLeagueRef = useRef(undefined);

  const { data: meta } = useMetaQuery();
  const allSeasons = (meta?.success && meta?.seasons) || [];
  const allNations = meta?.nations || [];
  const allLeagues = meta?.leagues || [];
  const allTraits = meta?.hiddenTraits || [];

  const { data: allTopClubs = [] } = useClubsByLeagueQuery(league);

  useEffect(() => {
    if (shouldClearCareerClubForLeagueChange(previousLeagueRef.current, league)) {
      setClub('');
      setPage(1);
    }
    previousLeagueRef.current = league;
  }, [league]);

  // Sync filter state → URL query string (replaceState = no history spam)
  useEffect(() => {
    writeQS(filtersToQS({
      search, posGroups, seasons, ovr, salaryMax, priceMax,
      league, nation, club, preferredFoot, weakFoot, skillMoves,
      workRateAttack, workRateDefense, heightMin, heightMax,
      weightMin, weightMax, reputation, statFilter, statMin, statMax,
      resetWithin, sort, page, pageSize,
    }));
  }, [search, posGroups, seasons, ovr, salaryMax, priceMax,
      league, nation, club, preferredFoot, weakFoot, skillMoves,
      workRateAttack, workRateDefense, heightMin, heightMax,
      weightMin, weightMax, reputation, statFilter, statMin, statMax, trait,
      resetWithin, sort, page, pageSize]);

  const queryFilters = useMemo(() => ({
    search: normalizedSearch, posGroups, seasons, ovr, salaryMax, priceMax,
    league, nation, club, preferredFoot, weakFoot, skillMoves,
    workRateAttack, workRateDefense, heightMin, heightMax,
    weightMin, weightMax, reputation, statFilter, statMin, statMax,
    traits: trait ? [trait] : [],
    resetWithin, sort, page, pageSize,
  }), [normalizedSearch, posGroups, seasons, ovr, salaryMax, priceMax,
      league, nation, club, preferredFoot, weakFoot, skillMoves,
      workRateAttack, workRateDefense, heightMin, heightMax,
      weightMin, weightMax, reputation, statFilter, statMin, statMax, trait,
      resetWithin, sort, page, pageSize]);

  const { data: playersRes, isLoading: loading, isPlaceholderData, refetch } = usePlayersQuery(
    canLoadSearch ? queryFilters : null
  );
  const players = playersRes?.players ?? [];
  const total = playersRes?.total ?? 0;
  const totalPages = playersRes?.totalPages ?? 1;

  const byReset = Boolean(resetWithin) || sort === 'reset';

  // The list by reset time gets shorter by itself, so the current page may no longer exist.
  if (byReset && playersRes && !isPlaceholderData && page > totalPages) setPage(totalPages);

  function load() { refetch(); }

  function resetFilters() {
    setSearch('');
    setPosGroups([]);
    setSeasons([]);
    setOvr(DEFAULT_OVR);
    setSalaryMax(DEFAULT_SALARY);
    setPriceMax(DEFAULT_PRICE);
    setLeague('');
    setNation('');
    setClub('');
    setPreferredFoot('');
    setWeakFoot('');
    setSkillMoves('');
    setWorkRateAttack('');
    setWorkRateDefense('');
    setHeightMin('');
    setHeightMax('');
    setWeightMin('');
    setWeightMax('');
    setReputation('');
    setStatFilter('');
    setStatMin('');
    setStatMax('');
    setTrait('');
    setResetWithin('');
    setSort(DEFAULT_SORT);
    setPage(1);
  }

  const hasFilters = search || posGroups.length || seasons.length ||
    ovr[0] > DEFAULT_OVR[0] || ovr[1] < DEFAULT_OVR[1] ||
    salaryMax < DEFAULT_SALARY || priceMax < DEFAULT_PRICE || resetWithin;

  const activeChips = [
    posGroups.length > 0 && {
      key: 'pos', label: 'Vị trí', value: formatPosChipValue(posGroups),
      onRemove: () => { setPosGroups([]); setPage(1); },
    },
    seasons.length > 0 && {
      key: 'sea', label: 'Mùa',
      value: seasons.length <= 2
        ? seasons.map(id => allSeasons.find(s => String(s.seasonId) === id)?.seasonName || id).join(', ')
        : `${seasons.length} mùa`,
      onRemove: () => { setSeasons([]); setPage(1); },
    },
    (ovr[0] > DEFAULT_OVR[0] || ovr[1] < DEFAULT_OVR[1]) && {
      key: 'ovr', label: 'OVR', value: `${ovr[0]}–${ovr[1]}`,
      onRemove: () => { setOvr(DEFAULT_OVR); setPage(1); },
    },
    salaryMax < DEFAULT_SALARY && {
      key: 'sal', label: 'Lương ≤', value: String(salaryMax),
      onRemove: () => { setSalaryMax(DEFAULT_SALARY); setPage(1); },
    },
    priceMax < DEFAULT_PRICE && {
      key: 'price', label: 'Giá ≤', value: formatCoins(priceMax),
      onRemove: () => { setPriceMax(DEFAULT_PRICE); setPage(1); },
    },
    resetWithin && {
      key: 'reset', label: 'Reset giá', value: RESET_FILTERS.find(option => option.id === resetWithin).label,
      onRemove: () => { setResetWithin(''); setPage(1); },
    },
  ].filter(Boolean);

  const start = (page - 1) * pageSize + 1;
  const end   = Math.min(page * pageSize, total);

  return (
    <div className="fco-db">
      <PlayerSearchForm
        search={search}
        setSearch={val => { setSearch(val); setPage(1); }}
        positions={posGroups}
        setPositions={val => { setPosGroups(val); setPage(1); }}
        ovr={ovr}
        setOvr={val => { setOvr(val); setPage(1); }}
        salaryMax={salaryMax}
        setSalaryMax={val => { setSalaryMax(val); setPage(1); }}
        league={league}
        setLeague={val => { setLeague(val); setPage(1); }}
        leagueOptions={allLeagues}
        nation={nation}
        setNation={val => { setNation(val); setPage(1); }}
        nationOptions={allNations}
        club={club}
        clubOptions={allTopClubs}
        setClub={val => { setClub(val); setPage(1); }}
        preferredFoot={preferredFoot}
        setPreferredFoot={val => { setPreferredFoot(val); setPage(1); }}
        weakFoot={weakFoot}
        setWeakFoot={val => { setWeakFoot(val); setPage(1); }}
        skillMoves={skillMoves}
        setSkillMoves={val => { setSkillMoves(val); setPage(1); }}
        workRateAttack={workRateAttack}
        setWorkRateAttack={val => { setWorkRateAttack(val); setPage(1); }}
        workRateDefense={workRateDefense}
        setWorkRateDefense={val => { setWorkRateDefense(val); setPage(1); }}
        heightMin={heightMin}
        setHeightMin={val => { setHeightMin(val); setPage(1); }}
        heightMax={heightMax}
        setHeightMax={val => { setHeightMax(val); setPage(1); }}
        weightMin={weightMin}
        setWeightMin={val => { setWeightMin(val); setPage(1); }}
        weightMax={weightMax}
        setWeightMax={val => { setWeightMax(val); setPage(1); }}
        reputation={reputation}
        setReputation={val => { setReputation(val); setPage(1); }}
        statFilter={statFilter}
        setStatFilter={val => { setStatFilter(val); setPage(1); }}
        statMin={statMin}
        setStatMin={val => { setStatMin(val); setPage(1); }}
        statMax={statMax}
        setStatMax={val => { setStatMax(val); setPage(1); }}
        trait={trait}
        setTrait={val => { setTrait(val); setPage(1); }}
        traitOptions={allTraits}
        onReset={resetFilters}
        onSearch={load}
      />


      {/* Filter bar */}
      <div className="fco-filterbar" style={{ gap: 12 }}>

        {/* Season selector - Display all seasons in a grid with images/fallback badges */}
        <div className="fco-season-ext-list">
           <div className="fco-season-ext-head">
             <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-faint)', textTransform: 'uppercase' }}>Mùa thẻ</span>
             <button onClick={() => { setSeasons([]); setPage(1); }} style={{ fontSize: 10, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer' }}>Xoá chọn</button>
           </div>
           <div className="fco-seasons-grid">
              {allSeasons.map(s => {
                const isSelected = seasons.includes(String(s.seasonId));
                const seasonCode = String(s.seasonId || '');
                const seasonSprite = getSeasonSprite(seasonCode, getAssetUrl) || resolveSeasonSprite(s.seasonSprite, getAssetUrl);
                const seasonMeta = s.seasonImg || seasonSprite ? null : (SEASONS_META[seasonCode] || SEASONS_META[seasonCode.toUpperCase()] || SEASONS_META.NG);
                return (
                  <button key={s.seasonId}
                    className={`fco-season-opt${isSelected ? ' on' : ''}`}
                    title={s.seasonName}
                    aria-label={s.seasonName}
                    aria-pressed={isSelected}
                    onClick={() => {
                      const sid = String(s.seasonId);
                      setSeasons(prev => prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid]);
                      setPage(1);
                    }}>
                    {seasonSprite ? (
                      <span
                        className="fco-season-sprite fco-season-opt-sprite"
                        aria-hidden="true"
                        style={{
                          ...(seasonSprite.spriteUrl ? { '--season-sprite-url': `url(${seasonSprite.spriteUrl})` } : {}),
                          '--season-sprite-position': seasonSprite.backgroundPosition,
                          '--season-sprite-size': seasonSprite.backgroundSize || 'auto',
                          '--season-sprite-width': `${seasonSprite.width || 30}px`,
                          '--season-sprite-height': `${seasonSprite.height || 24}px`,
                        }}
                      />
                    ) : s.seasonImg ? (
                      <img src={s.seasonImg} alt="" width={42} height={22} className="fco-season-opt-img" onError={e => { e.currentTarget.style.display = 'none'; }} />
                    ) : (
                      <div className="fco-season-opt-badge" style={{ background: seasonMeta?.bg, color: seasonMeta?.fg, borderColor: seasonMeta?.ring }}>
                        <span>{seasonMeta?.name || seasonCode}</span>
                      </div>
                    )}
                    {isSelected && (
                      <span className="fco-check-icon">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M9 16.17l-3.42-3.42a1.5 1.5 0 1 0-2.12 2.12l9 9a1.5 1.5 0 0 0 2.12 0l9-9a1.5 1.5 0 1 0-2.12-2.12L9 16.17z"/>
                        </svg>
                      </span>
                    )}
                  </button>
                );
              })}
           </div>
        </div>
      </div>

      {/* Result count + active filter chips */}
      <div className="fco-resultbar">
        <div className="fco-resultcount">
          Hiển thị&nbsp;<b>{total > 0 ? `${start}–${end}` : '0'}</b>&nbsp;/&nbsp;<b>{total.toLocaleString()}</b> cầu thủ
          {byReset && <span className="fco-resultnote"> · chỉ gồm thẻ đã biết giờ reset</span>}
        </div>
        {activeChips.length > 0 && (
          <div className="fco-chips">
            {activeChips.map(c => (
              <FilterChip key={c.key} label={c.label} value={c.value} onRemove={c.onRemove} />
            ))}
            <button className="fco-clearall" onClick={resetFilters}>
              <I.X size={12} /> Xoá tất cả
            </button>
          </div>
        )}
        <div className="fco-listtools">
          <label>
            <span>Reset giá</span>
            <select className="fa-select" value={resetWithin} onChange={e => { setResetWithin(e.target.value); setPage(1); }}>
              <option value="">Tất cả</option>
              {RESET_FILTERS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label>
            <span>Sắp xếp</span>
            <select className="fa-select" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
              {PLAYER_SORTS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      {/* Column headers */}
      <div className="fco-rowhead">
        <div style={{ flex: '0 0 48px' }} />
        <div style={{ flex: 1, minWidth: 160 }}>Cầu thủ</div>
        <div className="fco-hide-sm" style={{ width: 56 }}>OVR</div>
        {isAdmin && <div className="fco-hide-md" style={{ width: 96 }}>Trust</div>}
        <div className="fco-hide-md" style={{ width: 220 }}>Chỉ số</div>
        <div className="fco-hide-sm fco-col-reset">Reset giá</div>
        <div className="fco-hide-sm" style={{ width: 80, textAlign: 'right' }}>Lương</div>
        <div style={{ width: 16 }} />
        <div style={{ width: 32 }} />
      </div>

      {/* Rows */}
      <div className="fco-rows">
        {loading
          ? Array.from({ length: Math.min(pageSize, 12) }).map((_, i) => <SkeletonRow key={i} />)
          : players.length === 0
            ? (
              <EmptyState
                icon={I.Search}
                title="Không tìm thấy cầu thủ"
                body="Thử thay đổi bộ lọc hoặc từ khoá tìm kiếm."
                action={hasFilters
                  ? <Button variant="outline" size="sm" icon={I.X} onClick={resetFilters}>Xoá bộ lọc</Button>
                  : null}
              />
            )
            : players.map(p => (
              <PlayerRow
                key={p.id}
                player={p}
                isAdmin={isAdmin}
                watched={watch.includes(p.id)}
                onToggleWatch={() => onToggleWatch(p.id)}
                onClick={() => onSelect(p.id)}
              />
            ))
        }
      </div>

      {/* Pagination */}
      {!loading && total > pageSize && (
        <div className="fco-pager">
          <div className="fco-pager-info">
            <span className="fco-pagesize">
              {PAGE_SIZES.map(n => (
                <button
                  key={n}
                  className={`fco-pagesize-btn${pageSize === n ? ' on' : ''}`}
                  onClick={() => { setPageSize(n); setPage(1); }}>
                  {n}
                </button>
              ))}
            </span>
            <span>trang <b>{page}</b> / <b>{totalPages}</b></span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <IconButton
              icon={I.ChevronLeft} label="Trang trước"
              disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}
            />
            <span className="fco-pagenum">{page} / {totalPages}</span>
            <IconButton
              icon={I.ChevronRight} label="Trang sau"
              disabled={page >= totalPages}
              onClick={() => setPage(p => p + 1)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const SKILL_MOVES_MAX = 6;
function MiniStars({ n }) {
  return (
    <span className="fco-mini-badge-stars">
      {Array.from({ length: SKILL_MOVES_MAX }, (_, i) => (
        <svg key={i} width="9" height="9" viewBox="0 0 24 24" className={`fco-mini-star${i < n ? ' on' : ''}`} fill="inherit">
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
        </svg>
      ))}
    </span>
  );
}

const FOOT_SPRITE_FALLBACK = '/fco/icons/foot.png';
const FOOT_FRAME_W = 46;
const FOOT_FRAME_H = 91;
const FOOT_SHEET_H = 364;
function MiniFootIcon({ active, mirror, size, rating, spriteUrl }) {
  const scale = size / FOOT_FRAME_W;
  return (
    <span className={`fco-foot-icon${active ? ' on' : ''}`} style={{ width: size, height: FOOT_FRAME_H * scale }}>
      <span
        className="fco-foot-icon-img"
        style={{
          backgroundImage: `url(${spriteUrl})`,
          backgroundSize: `${size}px ${FOOT_SHEET_H * scale}px`,
          backgroundPosition: `0 ${active ? -(FOOT_FRAME_H + 1) * scale : 0}px`,
          transform: mirror ? 'scaleX(-1)' : undefined,
        }}
      />
      <span className="fco-foot-icon-num">{rating}</span>
    </span>
  );
}

const WR_TIER = { high: 3, medium: 2, mid: 2, low: 1 };
function WorkRateGauge({ value, color, flip }) {
  const tier = WR_TIER[String(value || '').toLowerCase()] || 1;
  return (
    <span className="fco-wr-gauge" style={{ color }}>
      {Array.from({ length: tier }, (_, i) => (
        <I.ChevronUp key={i} size={13} style={flip ? { transform: 'scaleY(-1)' } : undefined} />
      ))}
    </span>
  );
}

// ── Player row ────────────────────────────────────────────────────────────────
function PlayerRow({ player: p, isAdmin, watched, onToggleWatch, onClick }) {
  const { getAssetUrl } = useAssets();
  if (!p || !p.name) return null; // Safety check for malformed data
  const footSpriteUrl = getAssetUrl('playerDetailAsset', 'foot') || FOOT_SPRITE_FALLBACK;
  const href = `/players/${encodeURIComponent(p.id)}`;

  function handleClick(e) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onClick();
  }

  return (
    <div className="fco-row">
      <a className="fco-row-link" href={href} onClick={handleClick}>
        <div className="fco-row-core">
          <PlayerAvatar player={p} size={52} />

          <div className="fco-row-player">
            <div className="fco-row-mainline">
              <div className="fco-row-name">
                {cleanName(p.name)}
                {isAdmin && p.koreanRaw && <span className="fco-kr-flag">KR</span>}
              </div>
              <div className="fco-row-ovr-mobile">
                <OvrBox value={p.ovr} pos={p.primaryPos} size="sm" />
              </div>
            </div>
            <div className="fco-row-sub">
              <SeasonChip code={p.season} name={p.seasonName} img={p.seasonImg} />
              <PosPill pos={p.primaryPos} />
              {p.positions?.slice(1, 3).map(pos => (
                <PosPill key={pos} pos={pos} faded />
              ))}
              {p.club && <span className="fco-row-club">{p.club}</span>}
            </div>
            <div className="fco-row-meta-inline">
              <span className="fco-mini-badge wf" title={`Chân thuận: ${p.foot === 'left' ? 'Trái' : 'Phải'} · Chân nghịch ${p.weakFoot}/5`}>
                <MiniFootIcon active={p.foot === 'left'} size={13} rating={p.foot === 'left' ? 5 : p.weakFoot} spriteUrl={footSpriteUrl} />
                <MiniFootIcon active={p.foot === 'right'} mirror size={13} rating={p.foot === 'right' ? 5 : p.weakFoot} spriteUrl={footSpriteUrl} />
              </span>
              <span className="fco-mini-badge sm" title={`Kỹ năng ${p.skillMoves}/5`}>
                <MiniStars n={p.skillMoves} />
              </span>
              <span className="fco-mini-badge wr" title={`Cường độ chạy: Tấn công ${p.workRateAttack} · Phòng ngự ${p.workRateDefense}`}>
                <WorkRateGauge value={p.workRateAttack} color="#ff5c4d" />
                <WorkRateGauge value={p.workRateDefense} color="#3b8bff" flip />
              </span>
            </div>
            <div className="fco-row-secondary">
              <span>{p.salary ? `Lương ${Number(p.salary).toLocaleString('en-US')}` : 'Lương —'}</span>
              <PriceResetTime reset={p.priceReset} variant="badge" />
            </div>
          </div>
        </div>

        <div className="fco-hide-sm" style={{ width: 56 }}>
          <OvrBox value={p.ovr} pos={p.primaryPos} size="sm" />
        </div>

        {isAdmin && (
          <div className="fco-hide-md" style={{ width: 96 }}>
            <TrustBadge id={p.trust} variant="soft" size="sm" />
          </div>
        )}

        <div className="fco-hide-md fco-statstrip" style={{ width: 220 }}>
          {MAIN_STATS.map(s => {
            const v = p[s.key];
            const c = v != null && v > 0 ? statColor(v) : 'var(--text-faint)';
            return (
              <div key={s.key} className="fco-statcell">
                <div className="fco-statcell-lab">{s.label}</div>
                <div className="fco-statcell-val" style={{ color: c }}>
                  {v != null && v > 0 ? v : '—'}
                </div>
                <div className="fco-minibar">
                  {v != null && v > 0 &&
                    <div style={{ width: `${Math.min(100, v)}%`, height: '100%', background: c, borderRadius: 99 }} />}
                </div>
              </div>
            );
          })}
        </div>

        <div className="fco-hide-sm fco-col-reset">
          <PriceResetTime reset={p.priceReset} />
        </div>

        <div className="fco-hide-sm fco-row-salary" style={{ width: 80 }}>
          {p.salary ? (
            <span className="fco-mini-salary" title={`Lương ${Number(p.salary).toLocaleString('en-US')}`}>
              <svg className="fco-mini-salary-hex" width="26" height="28" viewBox="0 0 17 17">
                <path d="M8.5,16.5 L0.5,13 L0.5,4 L8.5,0.5 L16.5,4 L16.5,13 L8.5,16.5 Z" />
              </svg>
              <span className="fco-mini-salary-num">{Number(p.salary).toLocaleString('en-US')}</span>
            </span>
          ) : <span className="fco-num" style={{ color: 'var(--text-faint)' }}>—</span>}
        </div>

        <I.ChevronRight size={16} className="fco-row-chevron" aria-hidden="true" />
      </a>

      <button
        className={`fco-star${watched ? ' on' : ''}`}
        onClick={e => { e.stopPropagation(); onToggleWatch(); }}
        aria-label={watched ? 'Bỏ theo dõi' : 'Theo dõi'}
        title={watched ? 'Bỏ theo dõi' : 'Theo dõi'}>
        {watched ? <I.StarFill size={14} /> : <I.Star size={14} />}
      </button>
    </div>
  );
}
