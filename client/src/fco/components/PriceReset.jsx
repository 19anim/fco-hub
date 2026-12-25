import { useMutation } from '@tanstack/react-query';
import { useNow } from '../../hooks/useNow.js';
import { reportPriceReset } from '../api.js';
import { RESET_KINDS, formatCountdown, formatMinutes, formatResetWindow, getResetState } from '../priceReset.js';
import * as I from '../Icons.jsx';

function ReportButton({ cardId }) {
  const report = useMutation({ mutationFn: () => reportPriceReset(cardId) });
  if (report.isSuccess) return <span className="fco-reset-note" role="status">Đã ghi nhận, cảm ơn bạn</span>;
  return (
    <>
      <button
        type="button"
        className="fco-reset-report"
        disabled={report.isPending}
        onClick={() => report.mutate()}
        title="Bấm ngay khi bạn thấy giá thẻ này đổi trong game"
      >
        Giá vừa đổi?
      </button>
      {report.isError && (
        <span className="fco-reset-note error" role="alert">
          {report.error.response?.data?.message || 'Chưa gửi được, hãy thử lại'}
        </span>
      )}
    </>
  );
}

function Countdown({ reset }) {
  const { open, seconds } = getResetState(reset, useNow(1000));
  return (
    <span className={`fco-reset-count${open ? ' open' : ''}`}>
      {open ? 'Đang trong khung, còn' : 'Còn'} <b>{formatCountdown(seconds)}</b>
    </span>
  );
}

// The line on the page of a card.
export function PriceResetLine({ cardId, reset }) {
  const kind = RESET_KINDS[reset?.kind];
  return (
    <div className="fco-reset">
      <I.Clock size={13} aria-hidden="true" />
      <span className="fco-reset-label">Giờ reset giá</span>
      {reset ? (
        <>
          <b className="fco-reset-window">{formatResetWindow(reset)}</b>
          {kind && <span className="fco-reset-kind" title={kind.title}>{kind.label}</span>}
          <Countdown reset={reset} />
        </>
      ) : <span className="fco-reset-kind">chưa có số liệu</span>}
      {/* A new card must not keep the thanks for the last one. */}
      <ReportButton key={cardId} cardId={cardId} />
    </div>
  );
}

// The time in the player list. It keeps its own clock, so that the page around it does not redraw.
export function PriceResetTime({ reset, variant = 'column' }) {
  const now = useNow(15_000);
  if (variant === 'badge') {
    if (!reset) return null;
    const { open, seconds } = getResetState(reset, now);
    return (
      <span className={`fco-reset-badge${open ? ' open' : ''}`} title={RESET_KINDS[reset.kind]?.title}>
        <I.Clock size={11} aria-label="Giờ reset giá" />
        {formatResetWindow(reset)} · {open ? 'đang reset' : `còn ${Math.ceil(seconds / 60)} phút`}
      </span>
    );
  }
  return reset ? <PriceResetCell reset={reset} now={now} /> : <span className="fco-num" style={{ color: 'var(--text-faint)' }}>—</span>;
}

// The column in a list of cards.
export function PriceResetCell({ reset, now }) {
  if (!reset) return <div className="fco-reset-cell muted">Chưa có giờ reset</div>;
  const { open, seconds } = getResetState(reset, now);
  return (
    <div className="fco-reset-cell" title={RESET_KINDS[reset.kind]?.title}>
      <span>{formatResetWindow(reset)}</span>
      <b className={open ? 'open' : ''}>{open ? 'Đang reset' : `còn ${formatMinutes(seconds)}`}</b>
    </div>
  );
}
