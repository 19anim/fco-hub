const MAIN_STATS = [
  ['ovr', 'Overall'], ['pace', 'Tốc độ'], ['shooting', 'Dứt điểm'], ['passing', 'Chuyền bóng'],
  ['dribbling', 'Kỹ thuật'], ['defending', 'Phòng thủ'], ['physical', 'Thể lực'],
];
const DETAIL_GROUPS = MAIN_STATS.slice(1);
const GK_STATS = [
  ['diving', 'Đổ người'], ['handling', 'Bắt bóng'], ['kicking', 'Phát bóng'],
  ['reflexes', 'Phản xạ'], ['speed', 'Tốc độ'], ['positioning', 'Chọn vị trí'],
];
const WORK_RATES = { high: 'Cao', mid: 'Trung bình', medium: 'Trung bình', low: 'Thấp' };

function bestOf(values, lowerIsBetter) {
  const known = values.filter((value) => value != null);
  if (known.length < 2 || known.every((value) => value === known[0])) return null;
  return lowerIsBetter ? Math.min(...known) : Math.max(...known);
}

function describeBody(player) {
  return [player.height && `${player.height}cm`, player.weight && `${player.weight}kg`].filter(Boolean).join(' / ') || null;
}

function describeWorkRate(player) {
  const rates = [WORK_RATES[player.workRateAttack], WORK_RATES[player.workRateDefense]];
  return rates.every(Boolean) ? rates.join(' / ') : null;
}

// Rows of the comparison table. `players` has one entry per column; a card that is still loading is null.
export function buildCompareRows(players) {
  const valuesOf = (read) => players.map((player) => (player ? read(player) ?? null : null));
  const number = (label, read, { type = 'stat', lowerIsBetter = false } = {}) => {
    const values = valuesOf(read);
    return { label, type, values, best: bestOf(values, lowerIsBetter) };
  };
  const text = (label, read) => ({ label, type: 'text', values: valuesOf(read), best: null });

  const loaded = players.filter(Boolean);
  const hasKeeper = loaded.some((player) => player.primaryPos === 'GK');
  const hasFieldPlayer = loaded.some((player) => player.primaryPos !== 'GK');

  const rows = [
    { section: 'Cơ bản' },
    ...MAIN_STATS.map(([key, label]) => number(label, (player) => player[key])),
    number('Lương', (player) => player.salary || null, { type: 'number', lowerIsBetter: true }),
    { section: 'Thông tin' },
    text('Vị trí', (player) => player.positions?.join(', ')),
    text('Thể hình', describeBody),
    text('Chân', (player) => `${player.foot === 'left' ? 'Trái' : 'Phải'} · nghịch ${player.weakFoot}/5`),
    number('Kỹ năng', (player) => player.skillMoves, { type: 'number' }),
    text('Workrate', describeWorkRate),
  ];

  if (hasFieldPlayer) {
    for (const [key, section] of DETAIL_GROUPS) {
      const labels = loaded.find((player) => player.detailed?.[key])?.detailed[key].map((stat) => stat.label) ?? [];
      if (labels.length) rows.push({ section });
      for (const label of labels) {
        rows.push(number(label, (player) => player.detailed?.[key]?.find((stat) => stat.label === label)?.value));
      }
    }
  }
  if (hasKeeper) {
    rows.push({ section: 'Thủ môn' }, ...GK_STATS.map(([key, label]) => number(label, (player) => player.detailed?.gk?.[key])));
  }
  return rows;
}
