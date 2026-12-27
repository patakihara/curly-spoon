import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AdapterError, type FetchLike } from '../http/fetch.js';
import { type Recording, recordingSchema } from '../http/recording.js';
import { replayFetch } from '../http/replay.js';
import type { FeedFetch } from '../http/publicFetch.js';
import { FEED_MAX_BYTES, parseFeed, readFeed, readNamedFeed } from './client.js';

const ADAPTERS = fileURLToPath(new URL('../', import.meta.url));

function recording(upstream: string, call: string): Recording {
  const file = join(ADAPTERS, upstream, 'recordings', `${call}.json`);
  return recordingSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

const feeds = [recording('feed', 'show-1-feed'), recording('feed', 'show-2-feed')];
const shows = [
  recording('audiobookshelf', 'index-show-1'),
  recording('audiobookshelf', 'index-show-2'),
];

function text(r: Recording): string {
  const b = r.response.body;
  if (b === null || !('text' in b)) throw new Error(`${r.call}: expected a text body`);
  return b.text;
}

function feedUrl(show: Recording): string {
  const b = show.response.body;
  if (b === null || !('json' in b)) throw new Error(show.call);
  return (b.json as { media: { metadata: { feedUrl: string } } }).media.metadata.feedUrl;
}

const rss = (channel: string) =>
  `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>${channel}</channel></rss>`;

describe('reading a show’s feed', () => {
  it('names the recorded serial show serial and the episodic one episodic', () => {
    expect(feeds.map((f) => parseFeed(text(f)).order)).toEqual(['serial', 'episodic']);
  });

  it('gives every recorded item its date, guid and enclosure URL, entities decoded, in feed order', () => {
    const feed = parseFeed(text(feeds[0]!));
    expect(feed.episodes.map((e) => e.publishedAt)).toEqual([
      Date.parse('Fri, 08 Sep 2023 04:00:00 +0000'),
      Date.parse('Thu, 07 Sep 2023 04:00:00 +0000'),
      Date.parse('Wed, 06 Sep 2023 04:00:00 +0000'),
      Date.parse('Tue, 05 Sep 2023 04:00:00 +0000'),
    ]);
    expect(feed.episodes[3]?.guid).toBe('61efe1aa-d65e-486e-b68b-b073017b8a9d');
    for (const episode of feed.episodes) {
      expect(episode.enclosureUrl).toMatch(/^https:\/\/.*\?utm_source=Podcast&in_playlist=/);
    }
    expect(parseFeed(text(feeds[1]!)).episodes).toHaveLength(15);
  });

  it("fetches a show's feed from the URL Audiobookshelf keeps for it", async () => {
    for (const [n, show] of shows.entries()) {
      const feed = await readFeed(replayFetch([feeds[n]!]), feedUrl(show));
      expect(feed.episodes.length).toBeGreaterThan(0);
    }
  });

  it('leaves the order unknown when the feed names none, or names something else', () => {
    expect(parseFeed(rss('<title>t</title>')).order).toBeNull();
    expect(parseFeed(rss('<itunes:type>weekly</itunes:type>')).order).toBeNull();
    expect(parseFeed(rss('<itunes:type> Serial </itunes:type>')).order).toBe('serial');
  });

  it('keeps an item with no date, guid or enclosure, with each left unknown', () => {
    const feed = parseFeed(rss('<item><title>Only a title</title><pubDate>soon</pubDate></item>'));
    expect(feed.episodes).toEqual([
      {
        guid: null,
        title: 'Only a title',
        enclosureUrl: null,
        publishedAt: null,
        description: null,
        enclosureLength: null,
        enclosureType: null,
        duration: null,
      },
    ]);
  });

  it('decodes a title’s character codes, once, and those in an address', () => {
    const [episode] = parseFeed(
      rss(
        `<item><title>He&#39;s &#34;just&#34; not &#x2019;t &#128512; &amp;#39;</title>` +
          `<enclosure url="https://a.invalid/1.mp3?a=1&#38;b=2"/></item>`,
      ),
    ).episodes;
    expect(episode?.title).toBe(`He's "just" not ’t 😀 &#39;`);
    expect(episode?.enclosureUrl).toBe('https://a.invalid/1.mp3?a=1&b=2');
  });

  it('takes the summary as the notes of an item with no description', () => {
    const summary = '<itunes:summary>Short</itunes:summary>';
    const feed = parseFeed(
      rss(`<item>${summary}</item><item><description>Long</description>${summary}</item>`),
    );
    expect(feed.episodes.map((e) => e.description)).toEqual(['Short', 'Long']);
  });

  it('takes the first guid and the first enclosure of an item that has two', () => {
    const feed = parseFeed(
      rss(
        '<item><guid>first</guid><guid>second</guid>' +
          '<enclosure url="https://a.invalid/1.mp3"/><enclosure url="https://a.invalid/2.mp3"/>' +
          '<pubDate>Fri, 08 Sep 2023 04:00:00 +0000</pubDate></item>',
      ),
    );
    expect(feed.episodes).toEqual([
      {
        title: '',
        guid: 'first',
        description: null,
        enclosureLength: null,
        enclosureType: null,
        duration: null,
        enclosureUrl: 'https://a.invalid/1.mp3',
        publishedAt: Date.parse('2023-09-08T04:00:00Z'),
      },
    ]);
  });

  it('skips an item it cannot read and keeps the rest', () => {
    const item = '<item><guid>g</guid><pubDate>Fri, 08 Sep 2023 04:00:00 +0000</pubDate></item>';
    for (const bad of ['<item>hello</item>', '<item></item>']) {
      expect(parseFeed(rss(`<itunes:type>serial</itunes:type>${bad}${item}`))).toEqual({
        title: null,
        order: 'serial',
        episodes: [
          {
            guid: 'g',
            title: '',
            description: null,
            enclosureUrl: null,
            enclosureLength: null,
            enclosureType: null,
            duration: null,
            publishedAt: Date.parse('2023-09-08T04:00:00Z'),
          },
        ],
      });
    }
  });

  it('refuses anything that is not an RSS feed', () => {
    expect(() => parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"></feed>')).toThrow();
    expect(() => parseFeed('not xml at all <')).toThrow();
  });

  it('fails as a parse error on a feed it cannot read, and on one past the byte cap', async () => {
    const answer =
      (body: string): FetchLike =>
      async () =>
        new Response(body, { status: 200, headers: { 'content-type': 'application/xml' } });
    await expect(readFeed(answer('<html></html>'), 'https://feeds.invalid/a.rss')).rejects.toThrow(
      AdapterError,
    );
    const huge = rss(`<title>${'x'.repeat(FEED_MAX_BYTES)}</title>`);
    await expect(readFeed(answer(huge), 'https://feeds.invalid/a.rss')).rejects.toMatchObject({
      kind: 'parse',
    });
  });

  it('asks only for http or https feeds', async () => {
    const never: FetchLike = async () => {
      throw new Error('fetched');
    };
    await expect(readFeed(never, 'file:///etc/passwd')).rejects.toThrow(/http/);
  });
});

describe('[M3.stubs/a] what a stub needs from a feed item', () => {
  it('gives the recorded test feed’s items their title, enclosure length and type, and duration', () => {
    const feed = parseFeed(text(recording('feed', 'subscribe-feed')));
    expect(feed.episodes[0]).toMatchObject({
      title: 'The Sacred Band of Thebes',
      enclosureLength: 81783306,
      enclosureType: 'audio/mpeg',
      duration: 56 * 60 + 48,
    });
    for (const episode of feed.episodes) {
      expect(episode.title).not.toBeNull();
      expect(episode.enclosureLength).toBeGreaterThan(0);
    }
  });

  it('reads a duration given as hours, minutes or seconds, and none from anything else', () => {
    const durations = ['1:02:03', '62:03', '3723', '3723.5', 'about an hour', ''].map(
      (d) =>
        parseFeed(rss(`<item><itunes:duration>${d}</itunes:duration></item>`)).episodes[0]
          ?.duration,
    );
    expect(durations).toEqual([3723, 3723, 3723, 3723.5, null, null]);
  });

  it('leaves a length that is not a positive number unknown', () => {
    const lengths = ['0', '-5', 'big', '12'].map(
      (l) =>
        parseFeed(rss(`<item><enclosure url="https://a.invalid/1.mp3" length="${l}"/></item>`))
          .episodes[0]?.enclosureLength,
    );
    expect(lengths).toEqual([null, null, null, 12]);
  });
});

describe('[M3.podcasts] reading a feed a client named', () => {
  const answering =
    (body: string | Uint8Array, url = 'https://feeds.invalid/a.rss'): FeedFetch =>
    async () => ({ response: new Response(body, { status: 200 }), url });

  it('gives the channel title and the address after permanent redirects', async () => {
    const read = await readNamedFeed(
      answering(rss('<title> Salt &amp; Signal </title>'), 'https://feeds.invalid/moved.rss'),
      'https://feeds.invalid/a.rss',
    );
    expect(read.feed.title).toBe('Salt & Signal');
    expect(read.url).toBe('https://feeds.invalid/moved.rss');
  });

  it('refuses a feed past the byte cap, and one that is not RSS', async () => {
    const huge = rss(`<title>${'x'.repeat(FEED_MAX_BYTES)}</title>`);
    await expect(
      readNamedFeed(answering(huge), 'https://feeds.invalid/a.rss'),
    ).rejects.toMatchObject({ kind: 'parse' });
    await expect(
      readNamedFeed(answering('<html></html>'), 'https://feeds.invalid/a.rss'),
    ).rejects.toMatchObject({ kind: 'parse' });
  });

  it('fails as a timeout when the feed takes longer than its limit', async () => {
    const stalls: FeedFetch = (_, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
      );
    await expect(
      readNamedFeed(stalls, 'https://feeds.invalid/a.rss', { timeoutMs: 20 }),
    ).rejects.toMatchObject({ kind: 'timeout' });
  });
});
