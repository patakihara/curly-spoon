/**
 * The sidecar as it runs, on a filesystem of its own, with Audiobookshelf, a feed and its audio
 * played by a local server: asked for a pass, it stubs a new episode, returns one whole for 8 days to
 * a stub, and fills the one its listener reaches next, which only the sidecar's own answer to the
 * pass's read can do. It takes about 90 s, for the waits a pass makes for Audiobookshelf.
 *
 * Needs the privilege, so it runs only in CI's privileged job, as libc.privileged.test.ts does.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { adoptFile, isStub, XATTR } from './format.js';
import { getxattr, setxattr } from './libc.js';

const root = process.env.STUBS_TEST_ROOT;
const enclosurePath = process.env.STUBS_TEST_ENCLOSURE;
const DAY_MS = 24 * 3600 * 1000;
const PREFIX = 4096;

test(
  '[M3.stubs/b] the sidecar runs a pass it is asked for, in a process of its own',
  { skip: !root || !enclosurePath, timeout: 240_000 },
  async () => {
    const audio = readFileSync(enclosurePath!);
    const folder = join(root!, 'Show');
    mkdirSync(folder);
    const now = Date.now();
    const titles = ['Old', 'Next', 'Fresh'];
    const dateOf = (n: number) => now - (30 - n) * DAY_MS;

    const server = createServer((req, res) => {
      const { pathname } = new URL(req.url!, 'http://local');
      const json = (body: unknown) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const { port } = server.address() as AddressInfo;
      if (pathname.startsWith('/audio/')) {
        const range = /bytes=0-(\d+)/.exec(req.headers.range ?? '');
        const body = range ? audio.subarray(0, Number(range[1]) + 1) : audio;
        res.writeHead(range ? 206 : 200, {
          'content-type': 'audio/mpeg',
          'content-length': String(body.length),
          ...(range ? { 'content-range': `bytes 0-${body.length - 1}/${audio.length}` } : {}),
        });
        res.end(body);
      } else if (pathname === '/feed.xml') {
        res.writeHead(200, { 'content-type': 'application/rss+xml' });
        const items = titles.map(
          (title, n) =>
            `<item><title>${title}</title><pubDate>${new Date(dateOf(n)).toUTCString()}</pubDate>` +
            `<enclosure url="http://127.0.0.1:${port}/audio/${title}.mp3" length="${audio.length}" type="audio/mpeg"/></item>`,
        );
        res.end(
          `<rss version="2.0"><channel><title>Show</title>${items.reverse().join('')}</channel></rss>`,
        );
      } else if (req.headers.authorization !== 'Bearer the-key') {
        res.writeHead(401);
        res.end();
      } else if (pathname === '/api/libraries') {
        json({ libraries: [{ id: 'lib', mediaType: 'podcast' }] });
      } else if (pathname === '/api/libraries/lib/items') {
        const metadata = { title: 'Show', feedUrl: `http://127.0.0.1:${port}/feed.xml` };
        json({
          results: [{ id: 'show', path: '/data/Show', mediaType: 'podcast', media: { metadata } }],
        });
      } else if (pathname === '/api/items/show') {
        const episodes = ['Old', 'Next'].map((title, n) => ({
          id: title,
          title,
          publishedAt: dateOf(n),
          enclosure: { url: `http://127.0.0.1:${port}/audio/${title}.mp3` },
          audioFile: {
            duration: 60,
            metadata: {
              filename: `${title}.mp3`,
              path: `/data/Show/${title}.mp3`,
              size: statSync(join(folder, `${title}.mp3`)).size,
            },
          },
        }));
        json({ media: { episodes } });
      } else if (pathname === '/api/users') {
        json({ users: [{ id: 'me', username: 'me', type: 'user', isActive: true }] });
      } else if (pathname === '/api/users/me') {
        const row = { isFinished: true, currentTime: 60, lastUpdate: now - DAY_MS };
        json({ mediaProgress: [{ episodeId: 'Old', ...row }] });
      } else json({});
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const old = join(folder, 'Old.mp3');
    writeFileSync(old, Buffer.concat([audio, Buffer.alloc(200_000, 1)]));
    adoptFile(old, `${origin}/audio/Old.mp3`);
    setxattr(old, XATTR.hydratedAt, String(Math.floor((now - 8 * DAY_MS) / 1000)));
    const next = join(folder, 'Next.mp3');
    writeFileSync(next, audio.subarray(0, PREFIX));
    truncateSync(next, audio.length);
    setxattr(next, XATTR.url, `${origin}/audio/Next.mp3`);
    setxattr(next, XATTR.length, String(audio.length));
    setxattr(next, XATTR.prefixLen, String(PREFIX));

    const own = mkdtempSync(join(tmpdir(), 'stubs-main-'));
    const control = join(own, 'control');
    const requests = join(own, 'requests');
    mkdirSync(requests);
    writeFileSync(join(own, 'key'), 'the-key\n', { mode: 0o600 });
    const sidecar = spawn(process.execPath, ['--import', 'tsx', 'src/stubs/main.ts'], {
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        ...process.env,
        STUBS_ROOT: root,
        STUBS_CONTROL: control,
        STUBS_REQUESTS: requests,
        ABS_URL: origin,
        ABS_PROVISION_KEY_FILE: join(own, 'key'),
        FEEDS_ORIGIN: origin,
      },
    });
    let logs = '';
    sidecar.stdout.on('data', (chunk: Buffer) => (logs += chunk.toString()));
    const exited = new Promise<number | null>((done) => sidecar.on('exit', done));
    const logged = async (text: string) => {
      while (!logs.includes(text)) {
        assert.equal(sidecar.exitCode, null, logs);
        await sleep(200);
      }
    };
    try {
      await logged('stubs: armed');
      writeFileSync(join(requests, 'run-all'), '');
      await logged('read ahead');

      const fresh = join(folder, 'Fresh.mp3');
      assert.equal(getxattr(fresh, XATTR.url), `${origin}/audio/Fresh.mp3`, logs);
      assert.ok(isStub(old), logs);
      assert.ok(statSync(old).blocks * 512 < audio.length + 200_000, logs);
      assert.ok(!isStub(next), logs);
      assert.ok(readFileSync(next).equals(audio), 'the next episode is whole');
      assert.deepEqual(readdirSync(requests), []);
      assert.ok(!existsSync(join(control, 'pause-hydration')), logs);
      assert.doesNotMatch(logs, /failed: |could not/);
    } finally {
      sidecar.kill('SIGTERM');
      assert.equal(await exited, 0, logs);
      server.closeAllConnections();
      server.close();
    }
  },
);
