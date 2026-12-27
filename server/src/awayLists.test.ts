/**
 * A list added by a command while the upstream that holds its entries is away, through the real server
 * (`runsServer.ts`): the rest of the batch applies, and the list goes in as Auralis knows it.
 */
import type { CommandsAnswer, MediaRef } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import type { Told } from './adapters/http/commands.js';
import { ep, kara as listener, range, type Setup } from './adapters/http/runsServer.js';
import { album, tracks } from './adapters/http/sessionsServer.js';
import { LIST_KEPT } from './queues/sessions.js';
import { createList, setListItems } from './store/lists.js';

const PHONE = 'kara-phone';
const ids = (refs: readonly { ref: MediaRef }[]) => refs.map(({ ref }) => ref.id);

async function people(setup: Setup = {}) {
  const k = await listener(setup);
  const make = (kind: 'playlist' | 'music', refs: MediaRef[]) => {
    const { id } = createList(k.db, k.userId, { kind, name: 'A list' }, 1);
    setListItems(k.db, k.userId, id, refs, 1);
    return id;
  };
  const batch = (...commands: Told[]) => k.ok<CommandsAnswer>(k.send(PHONE, commands));
  const spoken = () => {
    const { current, user, context, line } = k.stored(PHONE).queues.spoken;
    return ids([current, ...user, ...(context?.items ?? []), ...line].flatMap((i) => i ?? []));
  };
  return Object.assign(k, { make, batch, spoken });
}
const whole = (list: string, how: 'now' | 'end' = 'now'): Told => ({
  type: 'add',
  refs: [],
  how,
  of: { kind: 'list', list },
});
const eps = (...of: number[]) => of.map((n) => ep(n));

describe('[M2.layers/a] a list added while an upstream is away', () => {
  it('goes in as Auralis knows it, without what was finished, and all else told with it applies', async () => {
    const k = await people({ heard: [2] });
    const list = k.make('playlist', eps(1, 2, 3));
    await k.put(PHONE, album, 'now');
    const { itemId } = k.stored(PHONE).queues.music.current!;
    k.down.add('/api/me');
    const { results } = await k.batch(
      { type: 'position', itemId, ms: 5000, listened: 5, paused: false },
      { type: 'next' },
      whole(list),
    );
    expect(results.map(({ outcome }) => outcome)).toEqual(['applied', 'applied', 'applied']);
    expect(k.stored(PHONE).queues.music.current?.ref).toEqual(tracks[1]);
    expect(k.spoken()).toEqual(ids(eps(1, 3).map((ref) => ({ ref }))));
    expect(k.logs).toContain(LIST_KEPT);
  });

  it('plays the one tapped, and those after it', async () => {
    const k = await people();
    const list = k.make('playlist', eps(4, 5, 6));
    k.down.add('/api/me');
    await k.batch({ ...whole(list), refs: [{ ref: ep(5) }] } as Told);
    expect(k.spoken()).toEqual([ep(5).id, ep(6).id]);
  });

  it('plays whole when Auralis knows of nothing left on it, sooner than not at all', async () => {
    const k = await people({ heard: range(1, 3) });
    const list = k.make('playlist', eps(1, 2));
    k.down.add('/api/me');
    expect((await k.batch(whole(list))).results).toMatchObject([{ outcome: 'applied' }]);
    expect(k.spoken()).toEqual([ep(1).id, ep(2).id]);
  });

  it('holds its songs of Jellyfin while that is away', async () => {
    const k = await people();
    const list = k.make('music', tracks.slice(0, 2));
    k.down.add('UserViews');
    expect((await k.batch(whole(list))).results).toMatchObject([{ outcome: 'applied' }]);
    expect(k.stored(PHONE).queues.music.current?.ref).toEqual(tracks[0]);
  });

  it('waits no longer for one that never answers than for autoplay, however many it is of', async () => {
    const k = await people({ slow: { '/api/me': 1500 }, autoplayWaitMs: 20 });
    const lists = [k.make('playlist', eps(1)), k.make('playlist', eps(2, 3))];
    await k.batch(whole(lists[0]!), whole(lists[1]!));
    expect(k.logs.filter((line) => line === LIST_KEPT)).toHaveLength(1);
    expect(k.spoken().slice(0, 2)).toEqual([ep(2).id, ep(3).id]);
  });

  it('is dropped for good when Auralis does not know it, and the rest applies', async () => {
    const k = await people();
    k.down.add('/api/me');
    const { results } = await k.batch(whole('nope'), {
      type: 'add',
      refs: [{ ref: ep(1) }],
      how: 'now',
    });
    expect(results).toMatchObject([
      { outcome: 'dropped', reason: 'not_found' },
      { outcome: 'applied' },
    ]);
  });
});
