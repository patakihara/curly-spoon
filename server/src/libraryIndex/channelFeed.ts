/**
 * The address of a channel's feed: `<origin>/feeds/youtube/<channel>.xml`, and of an episode's audio in it,
 * `<origin>/feeds/youtube/<channel>/<video>.<webm|m4a>`. A podcast is a YouTube channel exactly when
 * its feed address has this path, whatever origin it was subscribed under.
 */
const FEED_PATH = /^\/feeds\/youtube\/(UC[\w-]{22})\.xml$/;
const AUDIO_PATH = /^\/feeds\/youtube\/(UC[\w-]{22})\/([\w-]{11})\.(?:webm|m4a)$/;

const pathOf = (address: string): string | null =>
  URL.canParse(address) ? new URL(address).pathname : null;

export const channelFeedUrl = (origin: string, channelId: string): string =>
  `${origin}/feeds/youtube/${channelId}.xml`;

export const episodeAudioUrl = (
  origin: string,
  channelId: string,
  video: { id: string; mime: string },
): string =>
  `${origin}/feeds/youtube/${channelId}/${video.id}.${video.mime === 'audio/webm' ? 'webm' : 'm4a'}`;

/** The channel a feed address or its path names; null for any other feed. */
export const channelOfFeed = (address: string): string | null =>
  FEED_PATH.exec(pathOf(address) ?? address)?.[1] ?? null;

/** The channel and video an episode's audio address or its path names; null for any other. */
export function videoOfAudio(address: string): { channelId: string; videoId: string } | null {
  const found = AUDIO_PATH.exec(pathOf(address) ?? address);
  return found === null ? null : { channelId: found[1]!, videoId: found[2]! };
}
