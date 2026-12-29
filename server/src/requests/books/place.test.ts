/**
 * A book's folder work on a real temp folder, with real links: what the four `audiobook-*` commands
 * did by hand. Audible's answers and the photo are recordings from mediaserver.
 */
import {
  lstatSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  chmodSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AudibleClient, AUDIBLE_URL, type AudibleProduct } from '../../adapters/audible/client.js';
import { type Recording, recordingSchema } from '../../../record/http/recording.js';
import { replayFetch } from '../../../record/http/replay.js';
import { BookRefused } from './names.js';
import { type BookToPlace, placeBook, type PlaceBookInput } from './place.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), '../../adapters');
const recorded = (upstream: string, call: string): Recording =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );

async function productOf(call: string): Promise<AudibleProduct> {
  const rec = recorded('audible', call);
  const asin = /[^/]+$/.exec(rec.request.path)?.[0] as string;
  const client = new AudibleClient({ baseUrl: AUDIBLE_URL, fetch: replayFetch([rec]) });
  return (await client.product(asin)) as AudibleProduct;
}

const toBook = (product: AudibleProduct, more: Partial<BookToPlace> = {}): BookToPlace => ({
  title: product.title,
  authors: product.authors.map((one) => one.name),
  narrators: product.narrators,
  series: product.series,
  year: product.year,
  asin: product.asin,
  language: product.language,
  description: product.description,
  bitrateKbps: 64,
  ...more,
});

const plainBook = (more: Partial<BookToPlace> = {}): BookToPlace => ({
  title: 'A Quiet Book',
  authors: ['Ann Author'],
  narrators: ['Rob Reader'],
  series: [],
  year: 2001,
  asin: 'B000000001',
  language: 'english',
  description: null,
  bitrateKbps: 64,
  ...more,
});

describe('a book placed in Books', () => {
  let media: string;
  let save: string;
  let books: string;
  const errors: string[] = [];
  const log = {
    error: (_details: Record<string, unknown>, message: string) => errors.push(message),
  };

  beforeEach(() => {
    media = mkdtempSync(join(tmpdir(), 'auralis-place-'));
    save = join(media, 'Downloads');
    books = join(media, 'Books');
    mkdirSync(save, { recursive: true });
    mkdirSync(books, { recursive: true });
    errors.length = 0;
  });
  afterEach(() => {
    chmodAll(books);
    rmSync(media, { recursive: true, force: true });
  });

  const chmodAll = (dir: string) => {
    if (!existsSync(dir)) return;
    chmodSync(dir, 0o755);
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (lstatSync(path).isDirectory()) chmodAll(path);
    }
  };

  /** Files under the save path, and the file list qBittorrent would give for them. */
  const download = (...names: string[]) => {
    for (const name of names) {
      mkdirSync(dirname(join(save, name)), { recursive: true });
      writeFileSync(join(save, name), `bytes of ${name}`);
    }
    return names.map((name) => ({ name, size: 1 }));
  };

  const place = (input: Pick<PlaceBookInput, 'files'> & Partial<PlaceBookInput>) =>
    placeBook({ mediaDir: media, savePath: save, key: 'key-1', book: plainBook(), log, ...input });

  /** Every path under Books, relative to it. */
  const tree = (dir = books, prefix = ''): string[] =>
    readdirSync(dir)
      .sort()
      .flatMap((name) => {
        const path = join(dir, name);
        const rel = `${prefix}${name}`;
        return statSync(path).isDirectory() ? [`${rel}/`, ...tree(path, `${rel}/`)] : [rel];
      });
  const metadataAt = (relPath: string) =>
    JSON.parse(readFileSync(join(books, relPath, 'metadata.json'), 'utf8')) as Record<
      string,
      unknown
    >;

  /** An earlier edition of the book already in Books, with its own metadata. */
  const shelved = (
    folder: string,
    metadata: Record<string, unknown> | null,
    author = 'Ann Author',
  ) => {
    const dir = join(books, author, folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'old.mp3'), 'older audio');
    if (metadata !== null) writeFileSync(join(dir, 'metadata.json'), JSON.stringify(metadata));
    return dir;
  };

  const refusal = async (attempt: Promise<unknown>) => {
    const error: unknown = await attempt.then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(BookRefused);
    return (error as BookRefused).reason;
  };

  const expectNothingLeft = () => {
    expect(tree()).toEqual([]);
    expect(existsSync(join(save, '.auralis-import', 'key-1'))).toBe(false);
  };

  it('a download becomes the expected folder: layout, plain title, series, every file a link', async () => {
    const files = download(
      'Dune Audio/CD1/01.mp3',
      'Dune Audio/CD2/02.mp3',
      'Dune Audio/cover.jpg',
      'Dune Audio/dune.cue',
      'Dune Audio/notes.nfo',
      'Dune Audio/.hidden.mp3',
    );
    const product = await productOf('product-dune');
    const placed = await place({ files, book: toBook(product) });

    const folder = `${product.year} - ${product.title} (${product.narrators[0]?.split(' ').pop()}) 64k`;
    const author = product.authors[0]?.name as string;
    expect(placed).toEqual({
      outcome: 'placed',
      relPath: `${author}/${folder}`,
      authorDir: join(books, author),
    });
    expect(tree(join(books, placed.relPath)).sort()).toEqual(
      ['CD1/', 'CD1/01.mp3', 'CD2/', 'CD2/02.mp3', 'cover.jpg', 'dune.cue', 'metadata.json'].sort(),
    );
    const metadata = metadataAt(placed.relPath);
    expect(metadata).toMatchObject({
      title: product.title,
      series: ['The Dune Sequence #12', 'Dune #1'],
      publishedYear: String(product.year),
      asin: product.asin,
      authors: product.authors.map((one) => one.name),
      narrators: product.narrators,
      language: 'english',
      tags: [],
      genres: [],
    });
    expect(metadata).not.toHaveProperty('chapters');
    expect(metadata.title).not.toMatch(/\[/);
  });

  it('no audio file is copied or moved: each is the same inode, and the download stays', async () => {
    const files = download('Book/01.mp3', 'Book/02.mp3');
    const placed = await place({ files });
    for (const name of ['01.mp3', '02.mp3']) {
      const source = statSync(join(save, 'Book', name));
      const linked = statSync(join(books, placed.relPath, name));
      expect(linked.ino).toBe(source.ino);
      expect(source.nlink).toBe(2);
    }
    expect(existsSync(join(save, '.auralis-import'))).toBe(false);
  });

  it('a failure part way leaves nothing half-made, and a new author folder goes with it', async () => {
    const files = download('Book/01.mp3', 'Book/02.mp3');
    let calls = 0;
    const { link: realLink } = await import('node:fs/promises');
    const link = async (from: string, to: string) => {
      calls += 1;
      if (calls === 2) throw new Error('the disk said no');
      await realLink(from, to);
    };
    expect(await refusal(place({ files, link }))).toBe('linkFailed');
    expectNothingLeft();
  });

  it('a book already there is left alone, and the request answers that folder', async () => {
    const files = download('Book/01.mp3');
    const dir = shelved('2001 - A Quiet Book (Reader) 64k', {
      title: 'A Quiet Book',
      narrators: ['Rob Reader'],
    });
    const before = tree();
    const stamp = readFileSync(join(dir, 'metadata.json'), 'utf8');

    const placed = await place({ files });

    expect(placed.outcome).toBe('existing');
    expect(placed.relPath).toBe('Ann Author/2001 - A Quiet Book (Reader) 64k');
    expect(tree()).toEqual(before);
    expect(readFileSync(join(dir, 'metadata.json'), 'utf8')).toBe(stamp);
    expect(statSync(join(save, 'Book/01.mp3')).nlink).toBe(1);
  });

  it('a hostile title or author stays inside Books, under a safe name', async () => {
    const book = plainBook({
      title: '../../../etc/passwd\u202e\u0000',
      authors: ['..\\..\\Ann／Author\u200b'],
    });
    const placed = await place({ files: download('Book/01.mp3'), book });
    expect(placed.relPath).toBe('Ann-Author/2001 - etc-passwd (Reader) 64k');
    expect(existsSync(join(books, placed.relPath, '01.mp3'))).toBe(true);
    expect(tree().every((path) => path.startsWith('Ann-Author/'))).toBe(true);
  });

  it('two files that become one name fail rather than lose one', async () => {
    const files = download('Book/one\u200b.mp3', 'Book/one.mp3');
    expect(await refusal(place({ files }))).toBe('unexpectedLayout');
    expectNothingLeft();
  });

  describe('what the import must not do to a shelf already there', () => {
    it('an abort before the rename leaves nothing in Books and nothing in staging, and a repeat places it whole', async () => {
      const files = download('Book/01.mp3', 'Book/02.mp3');
      const { link: realLink } = await import('node:fs/promises');
      const limit = new AbortController();
      const link = async (from: string, to: string) => {
        await realLink(from, to);
        limit.abort();
      };
      expect(await refusal(place({ files, link, signal: limit.signal }))).toBe('timedOut');
      expect(tree()).toEqual([]);
      expect(existsSync(join(save, '.auralis-import'))).toBe(false);
      const placed = await place({ files });
      expect(tree(join(books, placed.relPath))).toEqual(['01.mp3', '02.mp3', 'metadata.json']);
    });

    it('one audio file with no bytes among whole ones keeps the whole book out', async () => {
      const files = download('Book/01.mp3', 'Book/02.mp3');
      writeFileSync(join(save, 'Book/02.mp3'), '');
      expect(await refusal(place({ files }))).toBe('noAudioBytes');
      expect(tree()).toEqual([]);
    });
  });
});
