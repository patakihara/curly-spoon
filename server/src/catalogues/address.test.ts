import { expect, it } from 'vitest';
import { addressIn } from './shows.js';

it('takes a pasted feed link for an address however it was copied, and words for words', () => {
  const feed = 'https://www.example.com/rss/show?auth=abc';
  for (const pasted of [
    feed,
    ` ${feed} `,
    feed.replace('https', 'feed'),
    `feed:${feed}`,
    feed.slice(8),
  ]) {
    expect(addressIn(pasted)).toBe(feed);
  }
  for (const words of [
    'if books could kill',
    'AC/DC',
    'podcast: the ride',
    'no.1',
    'S.H.I.E.L.D.',
  ]) {
    expect(addressIn(words)).toBeNull();
  }
});
