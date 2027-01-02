/**
 * The adverts in an MP3, by its frames. A host that puts adverts into an episode as it is fetched joins ready MP3s, so
 * what two fetches have in common is the same to the byte, and so is an advert wherever it is put.
 */

/** MPEG 1's, in kbit/s and Hz, by their place in a frame's header. */
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
/** MPEG 2's and 2.5's. */
const LOW_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = [44_100, 48_000, 32_000];

const HEADER_BYTES = 4;

/** A file's frames in order: a number that stands for each one's bytes, and how long it plays, in seconds. */
export interface Frames {
  prints: number[];
  seconds: number[];
}

export interface Span {
  start: number;
  end: number;
}

/** A layer III frame's bytes and length by the header at `at`, or null when none is there. */
function frameAt(bytes: Buffer, at: number): { size: number; seconds: number } | null {
  const [sync, version, rates] = [bytes[at]!, bytes[at + 1]!, bytes[at + 2]!];
  if (sync !== 0xff || (version & 0xe6) !== 0xe2) return null;
  const mpeg = (version >> 3) & 3;
  const bitrate = (mpeg === 3 ? BITRATES : LOW_BITRATES)[rates >> 4];
  const fullRate = SAMPLE_RATES[(rates >> 2) & 3];
  if (mpeg === 1 || !bitrate || fullRate === undefined) return null;
  const rate = fullRate / (mpeg === 3 ? 1 : mpeg === 2 ? 2 : 4);
  const samples = mpeg === 3 ? 1152 : 576;
  const size = Math.floor((samples * 125 * bitrate) / rate) + ((rates >> 1) & 1);
  return { size, seconds: samples / rate };
}

/** 53 bits of two FNV-1a hashes, started apart. */
function printOf(bytes: Buffer, from: number, to: number): number {
  let [a, b] = [0x811c9dc5, 0x01234567];
  for (let at = from; at < to; at++) {
    a = Math.imul(a ^ bytes[at]!, 0x01000193);
    b = Math.imul(b ^ bytes[at]!, 0x01000193) + at - from;
  }
  return (a >>> 0) * 0x200000 + (b >>> 11);
}

/** Reads a file's frames as it comes. What is no frame, such as its tags, is stepped over. */
export async function readFrames(chunks: AsyncIterable<Uint8Array>): Promise<Frames> {
  const frames: Frames = { prints: [], seconds: [] };
  let left = Buffer.alloc(0);
  let tag: number | null = null;
  for await (const chunk of chunks) {
    const bytes = Buffer.concat([left, chunk]);
    let at = 0;
    if (tag === null) {
      if (bytes.length < 10) {
        left = bytes;
        continue;
      }
      // A picture in an ID3 tag can look like frames.
      tag =
        bytes.toString('latin1', 0, 3) === 'ID3'
          ? 10 + bytes.subarray(6, 10).reduce((size, byte) => size * 128 + (byte & 127), 0)
          : 0;
    }
    if (tag > 0) {
      at = Math.min(tag, bytes.length);
      tag -= at;
    }
    while (at + HEADER_BYTES <= bytes.length) {
      const frame = frameAt(bytes, at);
      if (frame === null) {
        at += 1;
        continue;
      }
      if (at + frame.size > bytes.length) break;
      frames.prints.push(printOf(bytes, at + HEADER_BYTES, at + frame.size));
      frames.seconds.push(frame.seconds);
      at += frame.size;
    }
    left = bytes.subarray(at);
  }
  return frames;
}

/** Shorter than this, a stretch is a join or chance, and shared sound between two adverts does not part them. */
const SHORTEST_S = 2;
/** An advert is longer than this. */
const SHORTEST_ADVERT_S = 5;
/** With less than this in common, the two are no copies of one episode, or one was encoded anew. */
const LEAST_SHARED = 0.5;
/** Where two adverts are joined, a few frames are their own each time. */
const JOIN_S = 0.3;
/**
 * What recurs is an advert from this much sound on. An episode's own jingle may come twice too, and is shorter. Silence
 * is one frame over and over, and counts once.
 */
const SHORTEST_KNOWN_S = 8;

/** A stretch of frames: `to` is the first after it. */
interface Run {
  from: number;
  to: number;
}

const secondsIn = ({ seconds }: Frames, { from, to }: Run) =>
  seconds.slice(from, to).reduce((sum, one) => sum + one, 0);

/** The stretches of frames that `is` holds for, over gaps of up to `gap` seconds, that last `SHORTEST_ADVERT_S`. */
function runsOf(file: Frames, is: (n: number) => boolean, gap: number): Run[] {
  const runs: Run[] = [];
  let since = Infinity;
  for (const [n, length] of file.seconds.entries()) {
    if (is(n)) {
      if (since <= gap) runs.at(-1)!.to = n + 1;
      else runs.push({ from: n, to: n + 1 });
      since = 0;
    } else since += length;
  }
  return runs.filter((run) => secondsIn(file, run) >= SHORTEST_ADVERT_S);
}

/** The stretches of `file` that `other` lacks; null when they have too little in common. */
export function lackedBy(other: Frames, file: Frames): Run[] | null {
  const known = new Set(other.prints);
  const isShared = file.prints.map((print) => known.has(print));
  const all = secondsIn(file, { from: 0, to: isShared.length });
  const shared = file.seconds.reduce((sum, one, n) => (isShared[n] ? sum + one : sum), 0);
  if (all === 0 || shared < all * LEAST_SHARED) return null;
  return runsOf(file, (n) => !isShared[n], SHORTEST_S);
}

/**
 * The adverts in `file`. Each is what one of the `others`, copies of the same episode, lacks, or a stretch that comes
 * twice in the file or is in an advert known from elsewhere: an episode's own sound is never the same to the byte
 * again, but a host puts one advert into many places, and maybe into every copy.
 */
export function advertsIn(
  file: Frames,
  others: readonly Frames[],
  known: ReadonlySet<number>,
): Run[] {
  const isAdvert = new Uint8Array(file.prints.length);
  const mark = ({ from, to }: Run) => isAdvert.fill(1, from, to);
  for (const other of others) lackedBy(other, file)?.forEach(mark);
  const times = new Map<number, number>();
  for (const print of file.prints) times.set(print, (times.get(print) ?? 0) + 1);
  const recurs = (n: number) => known.has(file.prints[n]!) || times.get(file.prints[n]!)! > 1;
  for (const run of runsOf(file, recurs, JOIN_S)) {
    const distinct = new Set(file.prints.slice(run.from, run.to)).size;
    if (distinct * file.seconds[run.from]! >= SHORTEST_KNOWN_S) mark(run);
  }
  return runsOf(file, (n) => isAdvert[n] === 1, SHORTEST_S);
}

/** When each of these starts and ends, in seconds from the file's start. */
export function spansOf(file: Frames, runs: readonly Run[]): Span[] {
  return runs.map((run) => {
    const start = secondsIn(file, { from: 0, to: run.from });
    return { start, end: start + secondsIn(file, run) };
  });
}

/** What stands for the frames of these stretches. */
export const printsIn = (file: Frames, runs: readonly Run[]): number[] =>
  runs.flatMap(({ from, to }) => file.prints.slice(from, to));
