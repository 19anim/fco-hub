import { describe, expect, it } from 'vitest';
import { buildCompareRows } from './compareRows.js';

const striker = {
  ovr: 100, pace: 90, salary: 20, height: 176, weight: 74, foot: 'left', weakFoot: 5, skillMoves: 4,
  workRateAttack: 'high', workRateDefense: 'mid', positions: ['ST', 'CF'], primaryPos: 'ST',
  detailed: { pace: [{ label: 'Tăng tốc', value: 95 }, { label: 'Tốc độ', value: 85 }], gk: { diving: 10 } },
};
const keeper = { ...striker, ovr: 98, salary: 15, primaryPos: 'GK', positions: ['GK'], detailed: { pace: [{ label: 'Tăng tốc', value: 50 }], gk: { diving: 99 } } };
const row = (rows, label, section) => {
  const start = section ? rows.findIndex((item) => item.section === section) : 0;
  return rows.slice(start).find((item) => item.label === label);
};

describe('buildCompareRows', () => {
  it('marks the highest value as best, but the lowest salary', () => {
    const rows = buildCompareRows([striker, { ...striker, ovr: 105, salary: 25 }]);
    expect(row(rows, 'Overall')).toMatchObject({ values: [100, 105], best: 105 });
    expect(row(rows, 'Lương')).toMatchObject({ values: [20, 25], best: 20 });
  });

  it('marks nothing as best when all are equal or only one is known', () => {
    expect(row(buildCompareRows([striker, striker]), 'Overall').best).toBeNull();
    expect(row(buildCompareRows([striker, null]), 'Overall')).toMatchObject({ values: [100, null], best: null });
  });

  it('lists the detailed stats of each group', () => {
    const rows = buildCompareRows([striker, { ...striker, detailed: null }]);
    expect(row(rows, 'Tăng tốc', 'Tốc độ')).toMatchObject({ values: [95, null], type: 'stat' });
  });

  it('shows goalkeeper stats only when a goalkeeper is compared', () => {
    expect(row(buildCompareRows([striker]), 'Đổ người')).toBeUndefined();
    expect(row(buildCompareRows([striker, keeper]), 'Đổ người').values).toEqual([10, 99]);
    expect(row(buildCompareRows([keeper]), 'Tăng tốc')).toBeUndefined();
  });

  it('describes the player in words', () => {
    const rows = buildCompareRows([striker]);
    expect(row(rows, 'Vị trí').values).toEqual(['ST, CF']);
    expect(row(rows, 'Thể hình').values).toEqual(['176cm / 74kg']);
    expect(row(rows, 'Chân').values).toEqual(['Trái · nghịch 5/5']);
    expect(row(rows, 'Workrate').values).toEqual(['Cao / Trung bình']);
  });
});
