import { useState, useMemo, useEffect, useRef } from 'react';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import SquadPitchEditor from '../components/SquadPitchEditor.jsx';
import {
  loadSquad,
  saveSquad,
  getActiveSquadSlots,
  getStartersFromSquad,
} from '../squadHelpers.js';
import { buildTeamColorPayload, getLiveTeamColorOvrBonusBySlot, getTeamColorPayloadHash, evaluateTeamColorLive } from '../teamColorLive.js';
import { TeamColorStrip } from '../components/TeamColorStrip.jsx';
import { DEFAULT_SALARY_CAP, MAX_SALARY_CAP, SQUAD_LEVEL_MAX, getLineAverages, getSquadLevelOvrBonus, getSquadSalaryTotal } from '../squadSummary.js';
import { computeSquadBonuses } from '../teamColor.js';
import { MIN_UPGRADE_LEVEL } from '../upgradeConfig.js';
import { SQUAD_PATH, squadSearch } from '../squadLink.js';
import { Button } from '../ui.jsx';
import * as I from '../Icons.jsx';
import MonetizationSlot from '../../components/monetization/MonetizationSlot.jsx';

// The squad with its salary, OVR and team colors. Shows the draft and, with readOnly, the squad of a link.
export function SquadBoard({ squad, onSquadChange, readOnly = false, title, subtitle, actions, notice }) {
  const [salaryCap, setSalaryCap] = useState(DEFAULT_SALARY_CAP);
  const [isEditingSalaryCap, setIsEditingSalaryCap] = useState(false);
  const [teamGrade, setTeamGrade] = useState(MIN_UPGRADE_LEVEL);
  const [activeTeamColorFocus, setActiveTeamColorFocus] = useState(null);
  const [squadLevelMaxed, setSquadLevelMaxed] = useState(false);
  const squadLevelBonus = useMemo(() => (squadLevelMaxed ? getSquadLevelOvrBonus(SQUAD_LEVEL_MAX) : 0), [squadLevelMaxed]);

  const { bySlotId } = squad;
  const slots = useMemo(() => getActiveSquadSlots(squad), [squad]);
  const starters = useMemo(() => getStartersFromSquad(bySlotId, slots), [bySlotId, slots]);
  const squadBonuses = useMemo(() => computeSquadBonuses(starters), [starters]);
  const salaryTotal = useMemo(() => getSquadSalaryTotal(starters), [starters]);

  const [liveTeamColor, setLiveTeamColor] = useState(null);
  const [liveTeamColorLoading, setLiveTeamColorLoading] = useState(false);
  const [liveTeamColorError, setLiveTeamColorError] = useState(false);
  const lastPayloadHashRef = useRef('');
  const liveOvrBonusBySlot = useMemo(() => getLiveTeamColorOvrBonusBySlot(liveTeamColor), [liveTeamColor]);
  const lineAverages = useMemo(() => getLineAverages(slots, bySlotId, squadBonuses.perPlayer, liveOvrBonusBySlot, squadLevelBonus), [slots, bySlotId, squadBonuses.perPlayer, liveOvrBonusBySlot, squadLevelBonus]);
  const salaryProgress = salaryCap > 0 ? Math.min(100, (salaryTotal / salaryCap) * 100) : 100;
  const isOverSalaryCap = salaryTotal > salaryCap;

  useEffect(() => {
    const payload = buildTeamColorPayload(slots, bySlotId, { squadLevel: 1 });
    if (!payload) {
      lastPayloadHashRef.current = '';
      const timer = setTimeout(() => {
        setLiveTeamColor(null);
        setLiveTeamColorError(false);
      }, 0);
      return () => clearTimeout(timer);
    }

    const hash = getTeamColorPayloadHash(payload);
    if (hash === lastPayloadHashRef.current) return;

    const timer = setTimeout(() => {
      lastPayloadHashRef.current = hash;
      setLiveTeamColorLoading(true);
      setLiveTeamColorError(false);
      evaluateTeamColorLive(payload)
        .then((result) => {
          setLiveTeamColor(result);
          setActiveTeamColorFocus(null);
        })
        .catch(() => setLiveTeamColorError(true))
        .finally(() => setLiveTeamColorLoading(false));
    }, 400);

    return () => clearTimeout(timer);
  }, [slots, bySlotId]);

  function handleSquadChange(next) {
    setActiveTeamColorFocus(null);
    onSquadChange(next);
  }

  return (
    <div className="fco-squad-view" style={{ '--accent-view': '#22d3ee' }}>
      <div className="fco-up-machine-head">
        <div>
          <h2 className="fco-h2">{title}</h2>
          <p className="fco-sub">{subtitle}</p>
        </div>
        {actions && <div className="fco-squad-head-actions">{actions}</div>}
      </div>
      {notice}

      <div className="fco-squad-summary-strip">
        <div className={`fco-squad-summary-card fco-squad-summary-card--fp${isOverSalaryCap ? ' is-over-limit' : ''}`}>
          <div className="fco-squad-summary-head">
            <span className="fco-squad-summary-eyebrow">Tổng lương</span>
          </div>
          <div className="fco-squad-summary-value">
            <span>{salaryTotal}</span>
            <span className="fco-squad-summary-divider">/</span>
            <span className="fco-squad-summary-cap-wrap">
              {isEditingSalaryCap ? (
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label="Lương tối đa"
                  min={0}
                  max={MAX_SALARY_CAP}
                  value={salaryCap}
                  autoFocus
                  onChange={(e) => {
                    const next = Math.max(0, Math.min(MAX_SALARY_CAP, Number(e.target.value) || 0));
                    setSalaryCap(next);
                  }}
                  onBlur={() => setIsEditingSalaryCap(false)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setIsEditingSalaryCap(false); }}
                  className="fco-squad-summary-cap-input"
                />
              ) : (
                <>
                  <span>{salaryCap}</span>
                  <button
                    type="button"
                    className="summary-edit-icon"
                    aria-label="Sửa lương tối đa"
                    onClick={() => setIsEditingSalaryCap(true)}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5Z" />
                    </svg>
                  </button>
                </>
              )}
            </span>
          </div>
          <div className="fco-squad-summary-caption">Hiện tại / Tối đa</div>
          <div
            className="fco-squad-summary-bar"
            role="progressbar"
            aria-label="Tổng lương"
            aria-valuenow={salaryTotal}
            aria-valuemin={0}
            aria-valuemax={salaryCap}
          >
            <span style={{ width: `${salaryProgress}%` }} />
          </div>
        </div>

        <div className="fco-squad-summary-card fco-squad-summary-card--ovr">
          <div className="fco-squad-summary-head">
            <span className="fco-squad-summary-eyebrow">OVR trung bình</span>
          </div>
          <div className="fco-squad-summary-ovr-grid">
            <div className="fco-squad-summary-ovr-rows">
              {['GK', 'DEF', 'MID', 'FWD'].map((key) => {
                const value = lineAverages[key];
                const progress = value == null ? 0 : Math.min(100, (value / 150) * 100);
                return (
                  <div key={key} className={`fco-squad-summary-ovr-row line-${key.toLowerCase()}`}>
                    <span
                      className="fco-squad-summary-ovr-bar"
                      role="progressbar"
                      aria-label={`OVR trung bình ${key}`}
                      aria-valuenow={value ?? 0}
                      aria-valuemin={0}
                      aria-valuemax={150}
                    ><span style={{ width: `${progress}%` }} /></span>
                    <span className="fco-squad-summary-ovr-value">{value ?? '—'}</span>
                  </div>
                );
              })}
            </div>
            <div className="fco-squad-summary-ovr-total-wrap"><div className="fco-squad-summary-ovr-total">{lineAverages.overall ?? '—'}</div></div>
          </div>
        </div>

        <TeamColorStrip result={liveTeamColor} loading={liveTeamColorLoading} error={liveTeamColorError} bySlotId={bySlotId} />
      </div>

      <SquadPitchEditor
        squad={squad}
        onChange={handleSquadChange}
        readOnly={readOnly}
        perPlayerBonus={squadBonuses.perPlayer}
        ovrBonusBySlot={liveOvrBonusBySlot}
        defaultAddLevel={teamGrade}
        headTeamGrade={teamGrade}
        onHeadTeamGradeChange={setTeamGrade}
        activeTeamColorFocus={activeTeamColorFocus}
        onTeamColorFocusChange={setActiveTeamColorFocus}
        teamColorResult={liveTeamColor}
        squadLevelMaxed={squadLevelMaxed}
        onSquadLevelMaxedChange={setSquadLevelMaxed}
        squadLevelBonus={squadLevelBonus}
        railTop={<MonetizationSlot placement="squad_top" limit={1} className="fco-squad-rail-ad" />}
        railBottom={<MonetizationSlot placement="squad_bottom" limit={1} className="fco-squad-rail-ad" />}
      />
    </div>
  );
}

export default function SquadView() {
  useDocumentMeta({
    title: 'Đội hình',
    description: 'Xây dựng và lưu đội hình FCOnline, tính toán chỉ số đồng đội và lương đội bóng.',
    path: SQUAD_PATH,
  });
  const [squad, setSquad] = useState(() => loadSquad());
  const [copied, setCopied] = useState(false);
  const linkSearch = useMemo(() => squadSearch(squad), [squad]);

  function handleSquadChange(next) {
    setSquad(next);
    saveSquad(next);
  }

  async function copyLink() {
    const url = `${window.location.origin}${SQUAD_PATH}${linkSearch}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Sao chép liên kết đội hình:', url);
    }
  }

  return (
    <SquadBoard
      squad={squad}
      onSquadChange={handleSquadChange}
      title="Xây dựng đội hình"
      subtitle="Chọn 11 cầu thủ đá chính, kéo thả để đổi vị trí và xem team color được kích hoạt."
      actions={linkSearch && (
        <Button variant="outline" size="sm" icon={copied ? I.Check : I.Share} onClick={copyLink}>
          {copied ? 'Đã sao chép' : 'Sao chép liên kết'}
        </Button>
      )}
    />
  );
}
