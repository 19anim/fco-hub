import test from 'node:test';
import assert from 'node:assert/strict';
import { toSeasonSprite } from './seasonSprite.js';

const season = {
  className: 'badgedss y5', spriteUrl: 'https://src.test/a.png', spriteImageSource: 'https://src.test/a.png', spriteImageUrl: 'https://cdn.test/a.png',
  backgroundPosition: '0 0', backgroundSize: '1800% 1200%', width: 30, height: 24,
};

test('toSeasonSprite exposes our own image together with its position', () => {
  assert.deepEqual(toSeasonSprite(season), {
    className: 'badgedss y5', spriteUrl: 'https://src.test/a.png', imageUrl: 'https://cdn.test/a.png',
    backgroundPosition: '0 0', backgroundSize: '1800% 1200%', width: 30, height: 24,
  });
});

test('toSeasonSprite leaves our image out when the position belongs to another sheet', () => {
  assert.equal(toSeasonSprite({ ...season, spriteUrl: 'https://src.test/new.png' }).imageUrl, '');
  assert.equal(toSeasonSprite({ ...season, spriteImageUrl: undefined, spriteImageSource: undefined }).imageUrl, '');
});

test('toSeasonSprite returns null without a season', () => {
  assert.equal(toSeasonSprite(null), null);
});
