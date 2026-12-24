// Finds every card of a season although the source returns at most one page of rows and has no paging.
//
// A request is complete only when it returns less than a full page. A full one is split into smaller,
// non-overlapping requests: first by OVR, then by height, then by position. The parts are always
// requested; the rows of the parent are never assumed to cover any of them.

const PAGE_SIZE = 100;
const OVR_RANGE = [1, 200];
const HEIGHT_RANGE = [1, 250];
// Nearly all players are within these heights, so cutting here gives parts of similar size.
const COMMON_HEIGHTS = [170, 194];

export const POSITIONS = ['gk', 'cb', 'lb', 'rb', 'lwb', 'rwb', 'cdm', 'cm', 'cam', 'lm', 'rm', 'lw', 'rw', 'cf', 'st'];

const middle = (low, high) => Math.floor((low + high) / 2);
const cutAt = ([low, high], cut) => [[low, cut], [cut + 1, high]];

function splitOvr(range, rows) {
  const [low, high] = range;
  // Rows normally come sorted by OVR, so everything above the last one probably fits in one request.
  // Live seasons show another OVR than the one being filtered; then the value may be useless as a cut.
  const last = Math.min(...rows.map((row) => Number(row.attrB)));
  if (last >= low && last < high) return cutAt(range, last);
  if (last === high) return cutAt(range, high - 1);
  return cutAt(range, middle(low, high));
}

function splitHeight(range) {
  const [low, high] = range;
  const cut = middle(Math.max(low, COMMON_HEIGHTS[0]), Math.min(high, COMMON_HEIGHTS[1]));
  return cutAt(range, cut >= low && cut < high ? cut : middle(low, high));
}

function split({ ovr, height, pos }, rows) {
  if (pos) return null;
  if (ovr[0] < ovr[1]) return splitOvr(ovr, rows).map((part) => ({ ovr: part }));
  if (!height) return splitHeight(HEIGHT_RANGE).map((part) => ({ ovr, height: part }));
  if (height[0] < height[1]) return splitHeight(height).map((part) => ({ ovr, height: part }));
  return POSITIONS.map((position) => ({ ovr, height, pos: position }));
}

// `ovr` limits the walk to a part of the season.
export async function walkSeason({ listCards, season, ovr = OVR_RANGE, pageSize = PAGE_SIZE }) {
  const rows = new Map();
  const overflows = [];
  const inconsistencies = [];

  // Returns the ids found for these filters, including all smaller requests.
  async function visit(filters) {
    const page = await listCards({ season, ...filters });
    const found = new Set(page.map((row) => row.uid));
    page.forEach((row) => rows.set(row.uid, row));
    if (page.length < pageSize) return found;

    const parts = split(filters, page);
    if (!parts) {
      overflows.push(filters);
      return found;
    }

    const visitAll = async (list) => new Set((await Promise.all(list.map(visit))).flatMap((ids) => [...ids]));
    const inParts = await visitAll(parts);
    let lost = [...found].filter((uid) => !inParts.has(uid));

    // Cards without a height match no height range, so ask for this OVR by position as well.
    if (lost.length && filters.ovr[0] === filters.ovr[1] && !filters.height) {
      const byPosition = await visitAll(POSITIONS.map((pos) => ({ ovr: filters.ovr, pos })));
      byPosition.forEach((uid) => inParts.add(uid));
      lost = lost.filter((uid) => !byPosition.has(uid));
    }
    if (lost.length) inconsistencies.push({ ...filters, uids: lost });

    lost.forEach((uid) => inParts.add(uid));
    return inParts;
  }

  await visit({ ovr });
  return { rows, overflows, inconsistencies };
}
