import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { registerSeasonSprites } from '../seasonSprites.js';
import { FcoPlayerCard } from './FcoPlayerCard.jsx';

vi.mock('../assets/AssetProvider.jsx', () => ({ useAssets: () => ({ getAssetUrl: () => null }) }));

const renderCard = (season) => renderToStaticMarkup(
  <FcoPlayerCard player={{ name: 'Player', season, ovr: 100, primaryPos: 'ST', salary: 20 }} />
);

describe('FcoPlayerCard season badge', () => {
  it('draws the badge from the season data of the API', () => {
    registerSeasonSprites([{
      seasonId: '881',
      seasonSprite: { spriteUrl: 'https://fifaaddict.com/ffaddv2/img/x.png', imageUrl: 'https://cdn.test/sheet.png', backgroundPosition: '5% 10%', backgroundSize: '1800% 1200%' },
    }]);
    const badge = renderCard('881').match(/<i class="fc-season-badge"[^>]*>/)[0];
    expect(badge).toContain('background-image:url(https://cdn.test/sheet.png)');
    expect(badge).toContain('background-position:5% 10%');
    expect(badge).toContain('background-size:1800% 1200%');
  });

  it('draws no badge for a season without a sprite', () => {
    expect(renderCard('99999')).not.toContain('fc-season-badge');
  });
});
