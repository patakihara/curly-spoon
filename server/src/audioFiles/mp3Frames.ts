/**
 * What two MP3 files share, by their frames. A host that puts adverts into an episode as it is fetched joins ready
 * MP3s, so what two fetches have in common is the same to the byte, and an advert that only one has is a run of
 * frames the other lacks.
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

/** The stretches of `file` that `other` lacks, in seconds from its start; null when they have too little in common. */
export function insertedIn(file: Frames, other: Frames): Span[] | null {
  const known = new Set(other.prints);
  const runs: (Span & { isShared: boolean })[] = [];
  let [at, shared] = [0, 0];
  for (const [n, print] of file.prints.entries()) {
    const [isShared, end] = [known.has(print), at + file.seconds[n]!];
    const last = runs.at(-1);
    if (last?.isShared === isShared) last.end = end;
    else runs.push({ isShared, start: at, end });
    if (isShared) shared += end - at;
    at = end;
  }
  if (at === 0 || shared < at * LEAST_SHARED) return null;
  const spans: (Span & { isShared: boolean })[] = [];
  for (const run of runs) {
    const last = spans.at(-1);
    if (last && (run.end - run.start < SHORTEST_S || last.isShared === run.isShared)) {
      last.end = run.end;
    } else spans.push({ ...run });
  }
  return spans
    .filter(({ isShared, start, end }) => !isShared && end - start >= SHORTEST_ADVERT_S)
    .map(({ start, end }) => ({ start, end }));
}
