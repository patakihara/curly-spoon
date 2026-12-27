/**
 * A channel's feed, as an ordinary podcast's: one item per ready video, newest first, with its title,
 * description, date, length, picture and the size of its audio. Everything YouTube wrote is escaped,
 * and characters XML cannot hold are dropped.
 */
import type { YtChannel } from '../adapters/youtube/schemas.js';
import type { ReadyVideo } from '../store/youtube.js';
import { channelFeedUrl, episodeAudioUrl } from './address.js';

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Text as XML may hold it, in an element or an attribute. */
export const xml = (text: string): string =>
  text
    .replace(/\p{Cs}/gu, '')
    // eslint-disable-next-line no-control-regex -- these are what XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"']/g, (c) => ENTITIES[c]!);

/** A video's description as HTML, in the paragraphs and lines it was written in. */
export const notesOf = (text: string): string => xml(text).replace(/\r?\n/g, '<br/>');

function item(origin: string, channelId: string, video: ReadyVideo): string {
  const url = episodeAudioUrl(origin, channelId, video);
  return `    <item>
      <title>${xml(video.title)}</title>
      <description>${xml(notesOf(video.description))}</description>
      <guid isPermaLink="false">youtube:${video.id}</guid>
      <link>https://www.youtube.com/watch?v=${video.id}</link>
      <pubDate>${new Date(video.publishedAt).toUTCString()}</pubDate>
      <enclosure url="${xml(url)}" length="${video.size}" type="${xml(video.mime)}"/>
      <itunes:duration>${video.duration}</itunes:duration>${
        video.art === null ? '' : `\n      <itunes:image href="${xml(video.art)}"/>`
      }
    </item>`;
}

export function channelFeed(
  origin: string,
  channel: YtChannel,
  videos: readonly ReadyVideo[],
): string {
  const about = xml(channel.description ?? '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(channel.title)}</title>
    <description>${about}</description>
    <link>https://www.youtube.com/channel/${channel.id}</link>
    <atom:link href="${xml(channelFeedUrl(origin, channel.id))}" rel="self" type="application/rss+xml"/>
    <itunes:author>${xml(channel.handle ?? channel.title)}</itunes:author>
    <itunes:type>episodic</itunes:type>${
      channel.art === null ? '' : `\n    <itunes:image href="${xml(channel.art)}"/>`
    }
${videos.map((video) => item(origin, channel.id, video)).join('\n')}
  </channel>
</rss>
`;
}
