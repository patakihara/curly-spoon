/**
 * The plays in a history export: Spotify's extended streaming history (its `Streaming_History_Audio_*`
 * files) and YouTube's `watch-history.html`. Only music comes out. An episode, an audiobook, a video on
 * YouTube, and anything played in a private session is left here, and only counted.
 */
import { z } from 'zod';
import type { ImportedPlay } from '../store/importedPlays.js';

export interface ReadExport {
  plays: ImportedPlay[];
  /** What was left out, by why. */
  left: Record<string, number>;
}

/** The export is not one this reads, such as Spotify's one-year file, which marks no private session. */
export class UnknownExport extends Error {
  override readonly name = 'UnknownExport';
}

const spotifyPlay = z.object({
  ts: z.string().datetime(),
  ms_played: z.number().int().nonnegative(),
  spotify_track_uri: z.string().nullable(),
  master_metadata_track_name: z.string().nullable(),
  master_metadata_album_artist_name: z.string().nullable(),
  master_metadata_album_album_name: z.string().nullish(),
  skipped: z.boolean().nullable(),
  incognito_mode: z.boolean().nullable(),
});

const TRACK = /^spotify:track:([0-9A-Za-z]{22})$/;

export function readSpotify(text: string): ReadExport {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const parsed = z.array(spotifyPlay).safeParse(json);
  if (!parsed.success) throw new UnknownExport('not a Spotify extended streaming history');
  const read: ReadExport = { plays: [], left: {} };
  const leave = (why: string) => {
    read.left[why] = (read.left[why] ?? 0) + 1;
  };
  for (const row of parsed.data) {
    const id = TRACK.exec(row.spotify_track_uri ?? '')?.[1];
    const title = row.master_metadata_track_name;
    const artist = row.master_metadata_album_artist_name;
    // One that does not say it was no private session is taken for one.
    if (row.incognito_mode !== false) leave('private');
    else if (id === undefined || !title || !artist) leave('not a song');
    else {
      read.plays.push({
        trackId: id,
        title,
        artist,
        album: row.master_metadata_album_album_name || null,
        at: Date.parse(row.ts),
        playedMs: row.ms_played,
        skipped: row.skipped === true,
      });
    }
  }
  return read;
}

const CELL = '<div class="outer-cell';
const WATCHED =
  /Watched\s<a href="https:\/\/(?:music|www)\.youtube\.com\/watch\?v=([\w-]{11})">([^<]*)<\/a><br><a href="[^"]*">([^<]*)<\/a><br>([^<]+)<br>/;
const ZONES: Record<string, string> = { EEST: '+0300', EET: '+0200', UTC: '+0000', GMT: '+0000' };
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

const plain = (html: string) =>
  html
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .trim();

function timeOf(text: string): number | null {
  const [, when, zone] = /^(.*)\s([A-Z]+)$/.exec(plain(text)) ?? [];
  const offset = ZONES[zone ?? ''];
  if (when === undefined || offset === undefined) return null;
  const at = Date.parse(`${when.replace(',', '')} ${offset}`);
  return Number.isNaN(at) ? null : at;
}

export function readYoutube(html: string): ReadExport {
  const [, ...cells] = html.split(CELL);
  if (cells.length === 0) throw new UnknownExport('not a YouTube watch history');
  const read: ReadExport = { plays: [], left: {} };
  const leave = (why: string) => {
    read.left[why] = (read.left[why] ?? 0) + 1;
  };
  for (const cell of cells) {
    if (!/<p class="mdl-typography--title">YouTube Music<br>/.test(cell)) {
      leave('a video');
      continue;
    }
    const [, id, title, channel, when] = WATCHED.exec(cell) ?? [];
    const at = when === undefined ? null : timeOf(when);
    if (id === undefined || !title || !channel || at === null) {
      leave('not understood');
      continue;
    }
    // An artist's songs are on a channel YouTube names after them.
    const artist = plain(channel).replace(/ - Topic$/, '');
    read.plays.push({
      trackId: id,
      title: plain(title),
      artist,
      at,
      playedMs: null,
      skipped: false,
    });
  }
  return read;
}
