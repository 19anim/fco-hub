// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../netlify/edge-functions/player-preview.js';

const ID = '6b2d117f1669aa9bade12900';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function open(userAgent, enrichment) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    success: true,
    data: { player: { _id: ID, name: 'G. Müller', overall: 136 }, enrichment },
  })));
  return handler(
    new Request(`https://fcodaphim.netlify.app/players/${ID}`, { headers: { 'user-agent': userAgent } }),
    { next: async () => new Response(html, { headers: { 'content-type': 'text/html' } }) }
  ).then((response) => response.text());
}

const attribute = (page, pattern) => page.match(pattern)?.[1];

afterEach(() => vi.unstubAllGlobals());

describe('player page for crawlers', () => {
  const card = { club: 'Infinite Prime', imageUrl: 'https://s1.fifaaddict.com/fo4/players/ronagvwwz.png' };

  it('names itself as the canonical page, not the home page', async () => {
    const page = await open('Googlebot', card);
    expect(attribute(page, /<link rel="canonical" href="([^"]*)"/)).toBe(`https://fcodaphim.netlify.app/players/${ID}`);
  });

  it('shows the card image and the club', async () => {
    const page = await open('Zalo', card);
    expect(attribute(page, /property="og:image" content="([^"]*)"/)).toBe(card.imageUrl);
    expect(attribute(page, /<title>([^<]*)</)).toBe('G. Müller (Infinite Prime) · FCO Đá Phím');
  });

  it('leaves the page alone for visitors', async () => {
    expect(await open('Mozilla/5.0', card)).toBe(html);
  });
});
