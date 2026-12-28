// Price reset windows: { start, end, kind }. A minute is 0-119 in the two-hour cycle of Vietnam time,
// 0-59 is an even hour and 60-119 an odd one.
const CYCLE_SECONDS = 120 * 60;
const VIETNAM_OFFSET_SECONDS = 7 * 60 * 60;

export const RESET_KINDS = {
  measured: { label: 'đã đo', title: 'Khung giờ đã được đo cho đúng thẻ này' },
  estimated: { label: 'ước tính', title: 'Tính từ các thẻ khác cùng mùa, có thể lệch vài phút' },
  rough: { label: 'ước tính thô', title: 'Tính từ các thẻ khác cùng mùa, nhưng số liệu của mùa này không đều: có thể lệch khoảng 10 phút' },
  reference: { label: 'tham khảo', title: 'Số liệu tham khảo của riêng thẻ này, chưa được đo lại trong game' },
  reported: { label: 'người chơi báo', title: 'Dựa trên ít nhất 3 người chơi báo giá vừa đổi' },
};

const hourName = (minute) => (minute < 60 ? 'Chẵn' : 'Lẻ');
const clock = (minute) => String(minute % 60).padStart(2, '0');

// The minute of the cycle right now, 0-119.
export const cycleMinute = (now = Date.now()) => Math.floor((Math.floor(now / 1000) + VIETNAM_OFFSET_SECONDS) / 60) % 120;

export const formatMinute = (minute) => `${hourName(minute)} ${clock(minute)}`;

export function formatResetWindow({ start, end }) {
  const sameHour = hourName(start) === hourName(end) && start < end;
  return `${hourName(start)} ${clock(start)} – ${sameHour ? '' : `${hourName(end)} `}${clock(end)}`;
}

// A chosen range is kept as text, "93-10" for odd 33 to even 10. Returns [from, to], or null.
export function parseResetRange(value) {
  const range = /^(\d{1,3})-(\d{1,3})$/.exec(value ?? '')?.slice(1).map(Number);
  return range?.every((minute) => minute < 120) ? range : null;
}

// Whether the price may change right now, and the seconds until the window ends or begins.
export function getResetState({ start, end }, now = Date.now()) {
  const second = (Math.floor(now / 1000) + VIETNAM_OFFSET_SECONDS) % CYCLE_SECONDS;
  const until = (minute) => (minute * 60 - second + CYCLE_SECONDS) % CYCLE_SECONDS || CYCLE_SECONDS;
  const open = until(end) < until(start);
  return { open, seconds: open ? until(end) : until(start) };
}

export function formatCountdown(seconds) {
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const rest = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

export const formatMinutes = (seconds) => {
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? `${minutes} phút` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
};

// Cards that change now come first, then the next ones; cards without a known window come last.
export function sortByReset(players, now = Date.now()) {
  const key = ({ priceReset }) => {
    if (!priceReset) return Infinity;
    const { open, seconds } = getResetState(priceReset, now);
    return open ? seconds - CYCLE_SECONDS : seconds;
  };
  return players
    .map((player) => [key(player), player])
    .sort(([a], [b]) => (a === b ? 0 : a - b))
    .map(([, player]) => player);
}
