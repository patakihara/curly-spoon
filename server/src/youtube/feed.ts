/**
 * A channel's feed, as an ordinary podcast's: one item per ready video, newest first, with its title,
 * description, date, length, picture and the size of its audio. Everything YouTube wrote is escaped,
 * and characters XML cannot hold are dropped.
 */
import type { YtChannel } from '../adapters/youtube/schemas.js';
import type { ReadyVideo } from '../store/youtube.js';
import { notesOf, xml } from '../text/xml.js';
import { channelFeedUrl, episodeAudioUrl } from '../libraryIndex/channelFeed.js';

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
