import { useNow } from '../../hooks/useNow.js';
import { cycleMinute, formatMinute, parseResetRange } from '../priceReset.js';
import { RESET_FILTERS } from '../views/DatabaseView.filters.js';

const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);
const FIRST_RANGE = 30; // minutes from now, when the visitor starts to choose a range

// The current time as players say it: "Lẻ 33".
export function CycleClock() {
  return <b>{formatMinute(cycleMinute(useNow(5_000)))}</b>;
}

// One end of the range: even or odd hour, and the minute.
function MinutePicker({ label, value, onChange }) {
  const hour = value < 60 ? 0 : 60;
  return (
    <>
      <select className="fa-select" aria-label={`${label} giờ`} value={hour} onChange={e => onChange(Number(e.target.value) + (value % 60))}>
        <option value={0}>Chẵn</option>
        <option value={60}>Lẻ</option>
      </select>
      <select className="fa-select" aria-label={`${label} phút`} value={value % 60} onChange={e => onChange(hour + Number(e.target.value))}>
        {MINUTES.map(minute => <option key={minute} value={minute}>{String(minute).padStart(2, '0')}</option>)}
      </select>
    </>
  );
}

// `value` is '', one of RESET_FILTERS, or a range like "93-10".
export default function ResetFilter({ value, onChange }) {
  const range = parseResetRange(value);
  const startRange = () => {
    const now = cycleMinute();
    onChange(`${now}-${(now + FIRST_RANGE) % 120}`);
  };
  return (
    <>
      <label>
        <span>Reset giá</span>
        <select
          className="fa-select"
          value={range ? 'range' : value}
          onChange={e => (e.target.value === 'range' ? startRange() : onChange(e.target.value))}
        >
          <option value="">Tất cả</option>
          {RESET_FILTERS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          <option value="range">Chọn khung giờ…</option>
        </select>
      </label>
      {range && (
        <>
          <div className="fco-resetrange" role="group" aria-label="Khung giờ reset">
            <span>Từ</span>
            <MinutePicker label="Từ" value={range[0]} onChange={from => onChange(`${from}-${range[1]}`)} />
            <span>đến</span>
            <MinutePicker label="Đến" value={range[1]} onChange={to => onChange(`${range[0]}-${to}`)} />
          </div>
          <p className="fco-resetrange-hint">
            {(range[1] - range[0] + 120) % 120 >= 20
              ? 'Thẻ có khung reset nằm trọn trong khoảng này'
              : 'Thẻ đang reset suốt khoảng này (mỗi khung reset dài 20 phút)'}
          </p>
        </>
      )}
    </>
  );
}
