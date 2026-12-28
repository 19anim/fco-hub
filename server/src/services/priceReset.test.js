import test from 'node:test';
import assert from 'node:assert/strict';
import { cycleMinute, cycleNumber, fitsRange, resetDelay, scheduleSeason, suggestAnchors, windowFromReports } from './priceReset.js';

const cards = Array.from({ length: 101 }, (_, index) => ({ key: `u${index}`, playerId: 1000 + index * 7 }));
const anchor = (index, minute, source = 'reference') => ({ key: `u${index}`, minute, source });

test('the windows of a season follow from a few anchors', () => {
  const { windows, status } = scheduleSeason([...cards].reverse(), [anchor(100, 60), anchor(0, 10), anchor(50, 35)]);
  assert.equal(status, 'reliable');
  assert.deepEqual(windows.get('u20'), { start: 20, end: 40, kind: 'estimated' });
  assert.equal(windows.size, 101);
});

test('a season may run past the end of the cycle', () => {
  const { windows, status } = scheduleSeason(cards, [anchor(0, 100), anchor(50, 115), anchor(100, 10)]);
  assert.equal(status, 'reliable');
  assert.deepEqual(windows.get('u80'), { start: 4, end: 24, kind: 'estimated' });
  assert.deepEqual(windows.get('u30'), { start: 109, end: 9, kind: 'estimated' });
});

test('cards outside of the anchors follow the same line', () => {
  const { windows } = scheduleSeason(cards, [anchor(20, 20), anchor(40, 30), anchor(80, 50)]);
  assert.equal(windows.get('u0').start, 10);
  assert.equal(windows.get('u100').start, 60);
});

test('anchors that contradict each other say nothing about other cards', () => {
  const { windows, status, errors } = scheduleSeason(cards, [anchor(0, 44), anchor(50, 80, 'admin'), anchor(100, 48)]);
  assert.equal(status, 'mismatch');
  assert.deepEqual([...windows.keys()].sort(), ['u50']);
  assert.equal(windows.get('u50').kind, 'measured');
  assert.equal(errors.get('u50'), 34);
  // A line that falls is not the order of the player ids either.
  assert.equal(scheduleSeason(cards, [anchor(0, 50), anchor(50, 35), anchor(100, 20)]).status, 'mismatch');
});

test('a few wrong anchors among many are left out of the line', () => {
  const anchors = Array.from({ length: 11 }, (_, index) => anchor(index * 10, index * 10));
  anchors[5].minute = 80;
  const { windows, status, errors } = scheduleSeason(cards, anchors);
  assert.equal(status, 'reliable');
  assert.equal(errors.get('u50'), 30);
  assert.equal(errors.get('u40'), 0);
  assert.equal(windows.get('u51').start, 51);
  assert.equal(windows.get('u50').start, 50, 'a reference off the line is not shown');

  anchors[5].source = 'admin';
  assert.deepEqual(scheduleSeason(cards, anchors).windows.get('u50'), { start: 80, end: 100, kind: 'measured' });

  anchors[2].minute = 60;
  anchors[8].minute = 20;
  assert.equal(scheduleSeason(cards, anchors).status, 'mismatch', 'too many are wrong');
});

test('a season may be refreshed all at once, around the end of the cycle', () => {
  const { windows, status } = scheduleSeason(cards, [anchor(0, 1), anchor(30, 0), anchor(60, 1), anchor(100, 0)]);
  assert.equal(status, 'reliable');
  assert.equal(windows.get('u50').start, 1);
});

test('the error of an anchor is right when its neighbours are more than an hour apart', () => {
  const { errors } = scheduleSeason(cards, [anchor(0, 0), anchor(50, 50), anchor(100, 100)]);
  assert.equal(errors.get('u50'), 0);
});

test('many anchors also give the times of a season with jumps and wrong anchors', () => {
  const minuteOf = (index) => (index < 50 ? 20 + index / 2 : 70 + (index - 50) / 2);
  const anchors = Array.from({ length: 26 }, (_, index) => anchor(index * 4, Math.round(minuteOf(index * 4))));
  anchors[3].minute = 110;
  anchors[17].minute = 5;
  anchors[21].minute = 40;
  const { windows, status } = scheduleSeason(cards, anchors);
  assert.equal(status, 'reliable');
  assert.ok(Math.abs(windows.get('u13').start - minuteOf(13)) <= 1);
  assert.ok(Math.abs(windows.get('u86').start - minuteOf(86)) <= 1);
  assert.equal(windows.get('u86').kind, 'estimated');
});

test('a season with noisy anchors is only rough, and one without order gives nothing', () => {
  const noisy = Array.from({ length: 26 }, (_, index) => anchor(index * 4, 20 + index * 3 + [0, 7, -6, 3][index % 4]));
  const { windows, status } = scheduleSeason(cards, noisy);
  assert.equal(status, 'rough');
  assert.equal(windows.get('u50').kind, 'rough');
  const random = Array.from({ length: 26 }, (_, index) => anchor(index * 4, (index * 47) % 120));
  assert.equal(scheduleSeason(cards, random).status, 'mismatch');
  assert.equal(scheduleSeason(cards, random).windows.size, 0);
});

test('a season without order can show the cards that were read one by one', () => {
  const { windows, status } = scheduleSeason(cards, [anchor(1, 5), anchor(2, 90, 'admin')], { perCard: true });
  assert.equal(status, 'perCard');
  assert.deepEqual([...windows], [['u1', { start: 5, end: 25, kind: 'reference' }], ['u2', { start: 90, end: 110, kind: 'measured' }]]);
});

test('two anchors are not enough, and a card without player id stays unknown', () => {
  assert.equal(scheduleSeason(cards, [anchor(0, 1), anchor(100, 9)]).status, 'few');
  const { windows } = scheduleSeason([...cards, { key: 'new' }], [anchor(0, 0), anchor(50, 25), anchor(100, 50)]);
  assert.equal(windows.has('new'), false);
});

test('suggested anchors are spread over the player ids', () => {
  assert.deepEqual(suggestAnchors([...cards].reverse()), ['u0', 'u50', 'u100']);
  assert.deepEqual(suggestAnchors(cards.slice(0, 2)), ['u0', 'u1']);
});

test('reports count once per visitor and must agree', () => {
  const reports = (...minutes) => minutes.map((minute, index) => ({ reporter: `r${index}`, minute }));
  assert.deepEqual(windowFromReports(reports(5, 118, 2)), { start: 118, end: 18, kind: 'reported' });
  assert.equal(windowFromReports(reports(5, 118)), null);
  assert.equal(windowFromReports(reports(5, 40, 2)), null);
  assert.equal(windowFromReports([1, 2, 3].map((minute) => ({ reporter: 'same', minute }))), null);
});

test('odd and even hours are those of Vietnam', () => {
  assert.equal(cycleMinute(new Date('2026-12-25T00:00:00+07:00')), 0);
  assert.equal(cycleMinute(new Date('2026-12-25T19:57:30+07:00')), 117);
  assert.equal(cycleNumber(new Date('2026-12-25T19:59:59+07:00')) + 1, cycleNumber(new Date('2026-12-25T20:00:00+07:00')));
});

test('an open window comes before the next ones, also past the end of the cycle', () => {
  const at = new Date('2026-12-25T20:05:00+07:00'); // minute 5
  assert.equal(resetDelay({ start: 0, end: 20 }, at), 15 * 60 - 7200);
  assert.equal(resetDelay({ start: 110, end: 10 }, at), 5 * 60 - 7200);
  assert.equal(resetDelay({ start: 5, end: 25 }, at), 20 * 60 - 7200);
  assert.equal(resetDelay({ start: 15, end: 35 }, at), 10 * 60);
  assert.equal(resetDelay({ start: 105, end: 5 }, at), 100 * 60);
});

test('a window fits a range when it lies inside, or covers a range shorter than itself', () => {
  const fits = (start, from, to) => fitsRange({ start, end: (start + 20) % 120 }, from, to);
  // Odd 33 to odd 55
  assert.deepEqual([92, 93, 95, 96].map((start) => fits(start, 93, 115)), [false, true, true, false]);
  // Odd 50 to even 30, past the end of the cycle
  assert.deepEqual([109, 110, 0, 10, 11, 60].map((start) => fits(start, 110, 30)), [false, true, true, true, false, false]);
  // Even 10 to even 15
  assert.deepEqual([114, 115, 10, 11].map((start) => fits(start, 10, 15)), [false, true, true, false]);
  assert.equal(fits(110, 5, 5), true);
});
