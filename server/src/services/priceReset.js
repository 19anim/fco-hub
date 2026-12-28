// When the price of a card changes. Every card has its own window in a cycle of two hours, and the
// cards of a season are refreshed in the order of their player ids. So the windows of a few cards
// (anchors) give the windows of the whole season, as long as the anchors agree with each other.
//
// A minute of the cycle is 0-119 in Vietnam time: 0-59 is an even hour, 60-119 an odd one.
export const CYCLE = 120;
export const WINDOW = 20;
export const MIN_ANCHORS = 3;
export const MIN_REPORTERS = 3;
// How far an anchor may be from the line between its neighbours, and how many anchors may be wrong.
const TOLERANCE = 2;
const MAX_WRONG = 0.2;
// With this many anchors, a season with jumps or more wrong anchors can be judged as well.
const MANY_ANCHORS = 12;
const MAX_STEP = 60;
const VIETNAM_OFFSET = 7 * 60;

const toMinute = (value) => ((Math.round(value) % CYCLE) + CYCLE) % CYCLE;

// The shortest way from one minute to another, -60 to 59.
const distance = (from, to) => ((to - from + 1.5 * CYCLE) % CYCLE) - CYCLE / 2;

const vietnamMinutes = (date) => Math.floor(date.getTime() / 60_000) + VIETNAM_OFFSET;
export const cycleMinute = (date) => vietnamMinutes(date) % CYCLE;
export const cycleNumber = (date) => Math.floor(vietnamMinutes(date) / CYCLE);

// How soon a price can change, in seconds: below 0 while the window is open (the one that closes
// first is the lowest), then the time until it opens. The client sorts the watchlist the same way.
export function resetDelay({ start, end }, date) {
  const cycle = CYCLE * 60;
  const second = (Math.floor(date.getTime() / 1000) + VIETNAM_OFFSET * 60) % cycle;
  const until = (minute) => (minute * 60 - second + cycle) % cycle || cycle;
  return until(end) < until(start) ? until(end) - cycle : until(start);
}

const forward = (from, to) => (to - from + CYCLE) % CYCLE;

// Whether a window lies completely between two minutes of the cycle. A window is 20 minutes long, so
// a shorter range asks the other way round: whether the window is open during the whole range.
export function fitsRange({ start, end }, from, to) {
  const range = forward(from, to);
  const length = forward(start, end);
  return range >= length ? forward(from, start) + length <= range : forward(start, from) + range <= length;
}

const toWindow = (minute, kind) => ({ start: toMinute(minute), end: toMinute(minute + WINDOW), kind });
const between = (a, b, rank) => a.minute + ((rank - a.rank) / (b.rank - a.rank)) * (b.minute - a.minute);
const byPlayerId = (cards) => cards.filter((card) => card.playerId).sort((a, b) => a.playerId - b.playerId);

// The anchors on one line. Minutes past the end of the cycle go on counting, so that the line does
// not jump back to 0.
const toLine = (points) => {
  const line = [];
  for (const point of points) {
    const last = line.at(-1);
    line.push(last ? { ...point, minute: last.minute + distance(toMinute(last.minute), point.minute) } : point);
  }
  return line;
};

// How far each anchor is from the line between its neighbours. The first and the last have only one.
const lineErrors = (line) => line.slice(1, -1)
  .map((point, index) => Math.abs(between(line[index], line[index + 2], point.rank) - point.minute));
const sum = (values) => values.reduce((total, value) => total + value, 0);

// A wrong anchor also bends the line for its neighbours, so the wrong ones are left out one by one:
// each time the one without which the others fit best.
function fitLine(points) {
  let line = toLine(points);
  for (let left = Math.floor(points.length * MAX_WRONG); left && lineErrors(line).some((error) => error > TOLERANCE); left -= 1) {
    line = line
      .map((_, index) => toLine(line.toSpliced(index, 1)))
      .map((rest) => ({ rest, error: sum(lineErrors(rest)) }))
      .reduce((best, item) => (item.error < best.error ? item : best)).rest;
  }
  return line;
}

// The minute of a rank. Outside of the anchors, the slope of the whole season is steadier than that
// of the last two.
function minuteAt(line, rank) {
  const next = line.findIndex((point) => point.rank >= rank);
  return next > 0 ? between(line[next - 1], line[next], rank) : between(line[0], line.at(-1), rank);
}

// The longest row of anchors whose minutes never go back, within one cycle. Unlike a line, it may
// have jumps: some seasons were released in several parts.
function longestRise(points) {
  let best = [];
  for (let first = 0; first < points.length - best.length; first += 1) {
    const ends = [{ length: 1, minute: points[first].minute, from: -1 }];
    for (let index = 1; first + index < points.length; index += 1) {
      const { minute } = points[first + index];
      ends.push(null);
      for (let from = 0; from < index; from += 1) {
        const end = ends[from];
        if (!end) continue;
        const step = toMinute(minute - end.minute + 1) - 1; // one minute back is only rounding
        const next = { length: end.length + 1, minute: end.minute + step, from };
        const fits = step <= MAX_STEP && next.minute - points[first].minute < CYCLE - 1;
        const current = ends[index];
        if (fits && (!current || next.length > current.length || (next.length === current.length && next.minute < current.minute))) ends[index] = next;
      }
    }
    ends.forEach((end, index) => {
      if (!end || end.length <= best.length) return;
      best = [];
      for (let at = index; at !== -1; at = ends[at].from) best.unshift({ ...points[first + at], minute: ends[at].minute });
    });
  }
  return best;
}

// Hides each anchor in turn and guesses it from the others. Returns the errors in minutes.
const hiddenErrors = (points) => points.map(({ rank, minute }, index) => {
  const line = longestRise(points.toSpliced(index, 1));
  return Math.abs(distance(toMinute(riseAt(line, rank)), minute));
});

// Before the first and after the last anchor nothing says how the row goes on, so it stays flat.
function riseAt(line, rank) {
  if (rank <= line[0].rank) return line[0].minute;
  return rank >= line.at(-1).rank ? line.at(-1).minute : minuteAt(line, rank);
}

// 'reliable' when a hidden card is nearly always found within 5 minutes, 'rough' within 10.
function judgeRise(errors) {
  const within = (minutes) => errors.filter((error) => error <= minutes).length / errors.length;
  if (within(5) >= 0.8) return 'reliable';
  return within(10) >= 0.75 ? 'rough' : 'mismatch';
}

// `cards`: { key, playerId }; `anchors`: { key, minute, source }. Returns the window of every card
// that is known, and how far each anchor is from the line of the others.
// With `perCard` the season follows no order: every anchor only speaks for its own card.
export function scheduleSeason(cards, anchors, { perCard = false } = {}) {
  if (perCard) {
    const windows = new Map(anchors.map(({ key, minute, source }) => [key, toWindow(minute, source === 'admin' ? 'measured' : 'reference')]));
    return { windows, status: 'perCard', errors: new Map() };
  }
  const ordered = byPlayerId(cards);
  const ranks = new Map(ordered.map((card, rank) => [card.key, rank]));

  const points = anchors.filter((anchor) => ranks.has(anchor.key))
    .map((anchor) => ({ ...anchor, rank: ranks.get(anchor.key) }))
    .sort((a, b) => a.rank - b.rank);
  const line = fitLine(points);

  const errors = new Map();
  for (const { key, rank, minute } of points) {
    const others = line.filter((point) => point.key !== key);
    const inside = others.some((point) => point.rank < rank) && others.some((point) => point.rank > rank);
    if (inside) errors.set(key, Math.abs(distance(toMinute(minuteAt(others, rank)), minute)));
  }
  // In some seasons all cards are refreshed at about the same minute, and none takes a whole cycle.
  const span = line.length > 1 ? line.at(-1).minute - line[0].minute : 0;
  const rising = span >= -TOLERANCE && span < CYCLE;
  let status = line.length >= MIN_ANCHORS && rising && lineErrors(line).every((error) => error <= TOLERANCE) ? 'reliable' : 'mismatch';
  let find = (rank) => minuteAt(line, rank);
  if (status === 'mismatch' && points.length >= MANY_ANCHORS) {
    const hidden = hiddenErrors(points);
    status = judgeRise(hidden);
    const rise = longestRise(points);
    find = (rank) => riseAt(rise, rank);
    hidden.forEach((error, index) => errors.set(points[index].key, error));
  }
  if (points.length < MIN_ANCHORS) status = 'few';

  const windows = new Map();
  const kind = { reliable: 'estimated', rough: 'rough' }[status];
  if (kind) ordered.forEach((card, rank) => windows.set(card.key, toWindow(find(rank), kind)));
  // What an admin saw in the game counts more than the line. A reference is only as good as the line.
  for (const { key, minute, source } of anchors) {
    if (source === 'admin') windows.set(key, toWindow(minute, 'measured'));
  }
  return { windows, status, errors };
}

// The cards whose windows say most about a season: spread evenly over the player ids.
export function suggestAnchors(cards, count = MIN_ANCHORS) {
  const ordered = byPlayerId(cards);
  if (ordered.length <= count) return ordered.map((card) => card.key);
  return Array.from({ length: count }, (_, index) => ordered[Math.round((index * (ordered.length - 1)) / (count - 1))].key);
}

// A visitor sees the new price some time after it changed, so the first report is closest to the start.
export function windowFromReports(reports) {
  const minutes = [...new Map(reports.map(({ reporter, minute }) => [reporter, minute])).values()];
  if (minutes.length < MIN_REPORTERS) return null;
  const offsets = minutes.map((minute) => distance(minutes[0], minute));
  const first = Math.min(...offsets);
  if (Math.max(...offsets) - first > WINDOW) return null;
  return toWindow(minutes[0] + first, 'reported');
}
