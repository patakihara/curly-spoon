/**
 * A fetch that reaches only the public internet, at the address it checked. No real name is looked
 * up here: a test's answer stands in.
 */
import { describe, expect, it } from 'vitest';
import { publicFetch, type PinnedRequest, readCapped } from './publicFetch.js';

const PUBLIC = '93.184.216.34';

/** The request's options as `https.request` would be given them, answering nothing. */
function capturing() {
  const asked: { url: URL; lookup: (...args: unknown[]) => void }[] = [];
  const request = ((url: URL, options: { lookup: (...args: unknown[]) => void }) => {
    asked.push({ url, lookup: options.lookup });
    return { on: () => undefined, end: () => undefined };
  }) as unknown as PinnedRequest;
  return { asked, request };
}

describe('a fetch of a public address', () => {
  it('never asks a name that resolves to a private address, even among public ones', async () => {
    const { asked, request } = capturing();
    const fetch = publicFetch({ lookup: async () => [PUBLIC, '10.0.0.8'], request });
    await expect(fetch('https://images.example/a.jpg')).rejects.toThrow('a private address');
    expect(asked).toEqual([]);
  });

  it('never asks a name that resolves to nothing', async () => {
    const { asked, request } = capturing();
    const fetch = publicFetch({ lookup: async () => [], request });
    await expect(fetch('https://images.example/a.jpg')).rejects.toThrow('a private address');
    expect(asked).toEqual([]);
  });

  it('looks the name up once, and the connection is held to that answer however the name rebinds', async () => {
    const { asked, request } = capturing();
    const answers = [[PUBLIC], ['10.0.0.8']];
    let lookups = 0;
    const fetch = publicFetch({
      lookup: async () => answers[lookups++] ?? [],
      request,
    });
    void fetch('https://images.example/a.jpg');
    await new Promise((done) => setImmediate(done));
    expect(lookups).toBe(1);
    const held = asked[0]!.lookup;
    const one = await new Promise((done) =>
      held('images.example', { all: false }, (_: unknown, address: string) => done(address)),
    );
    const all = await new Promise((done) =>
      held('images.example', { all: true }, (_: unknown, found: unknown) => done(found)),
    );
    expect(one).toBe(PUBLIC);
    expect(all).toEqual([{ address: PUBLIC, family: 4 }]);
    expect(lookups).toBe(1);
  });

  it('reads no further than the cap', async () => {
    expect(await readCapped(new Response(new Uint8Array(10)), 20)).toHaveLength(10);
    expect(await readCapped(new Response(new Uint8Array(30)), 20)).toBeNull();
  });
});
