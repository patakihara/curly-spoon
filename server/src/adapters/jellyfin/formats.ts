/**
 * Jellyfin's names for the formats the clients play, and the mime type a file plays as.
 */
import type { SUPPORTED_MIME_TYPES } from '../audiobookshelf/schemas.js';
import type { PlayableItem } from './schemas.js';

export type Mime = (typeof SUPPORTED_MIME_TYPES)[number];

/**
 * Jellyfin's container names for the formats the clients play: the mime type each plays as, and
 * the audio codecs (Jellyfin's names) the clients play inside it. ALAC in an m4a, say, is not.
 * `only` marks a container that holds nothing but its codec, so its name alone says it plays.
 */
const FORMAT_OF_CONTAINER: Readonly<
  Record<string, { mime: Mime; codecs: readonly string[]; only?: true }>
> = {
  flac: { mime: 'audio/flac', codecs: ['flac'], only: true },
  mp3: { mime: 'audio/mpeg', codecs: ['mp3'], only: true },
  m4a: { mime: 'audio/mp4', codecs: ['aac'] },
  m4b: { mime: 'audio/mp4', codecs: ['aac'] },
  mp4: { mime: 'audio/mp4', codecs: ['aac'] },
  mov: { mime: 'audio/mp4', codecs: ['aac'] },
  aac: { mime: 'audio/aac', codecs: ['aac'], only: true },
  ogg: { mime: 'audio/ogg', codecs: ['vorbis', 'opus'] },
  oga: { mime: 'audio/ogg', codecs: ['vorbis', 'opus'] },
  opus: { mime: 'audio/ogg', codecs: ['opus'], only: true },
  webm: { mime: 'audio/webm', codecs: ['opus', 'vorbis'] },
  webma: { mime: 'audio/webm', codecs: ['opus', 'vorbis'] },
};

const formatsOf = (container: string | null | undefined) =>
  (container ?? '')
    .toLowerCase()
    .split(',')
    .flatMap((name) => FORMAT_OF_CONTAINER[name.trim()] ?? []);

/**
 * The mime type a track's file plays as, or null when the clients do not play it: its container
 * and its audio stream's codec must both be ones they play. An unnamed codec is not played.
 */
export function mimeOf(item: Pick<PlayableItem, 'Container' | 'MediaStreams'>): Mime | null {
  const codec = item.MediaStreams?.find((s) => s.Type === 'Audio')?.Codec?.toLowerCase();
  if (codec === undefined) return null;
  return formatsOf(item.Container).find((f) => f.codecs.includes(codec))?.mime ?? null;
}

/** The mime type a container's name alone settles; null where its codec decides whether it plays. */
export function mimeOfContainer(container: string | null | undefined): Mime | null {
  return formatsOf(container).find((f) => f.only === true)?.mime ?? null;
}
