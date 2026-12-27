import { describe, expect, it } from 'vitest';
import type { SponsorSegment } from '../adapters/sponsorblock/schemas.js';
import { KEPT_MS, skipsOf, VideoSkips } from './skips.js';

const part = (start: number, end: number, more: Partial<SponsorSegment> = {}): SponsorSegment => ({
  category: 'sponsor',
  actionType: 'skip',
  segment: [start, end],
  videoDuration: 600,
  ...more,
});

describe('[M3.ytshows] what players pass over in a YouTube episode', () => {
  it('is its sponsors, self-promotion and reminders, in order, and nothing else', () => {
    const segments = [
      part(300, 310, { category: 'interaction' }),
      part(100, 160),
      part(200, 220, { category: 'selfpromo' }),
      part(0, 20, { category: 'intro' }),
      part(400, 420, { actionType: 'mute' }),
    ];
    expect(skipsOf(segments, 600)).toEqual([
      { kind: 'sponsor', start: 100, end: 160 },
      { kind: 'selfpromo', start: 200, end: 220 },
      { kind: 'reminder', start: 300, end: 310 },
    ]);
  });

  it('joins parts that overlap or touch, and leaves out one too short to jump', () => {
    const segments = [part(100, 160), part(120, 130), part(160.5, 180), part(300, 300.4)];
    expect(skipsOf(segments, 600)).toEqual([{ kind: 'sponsor', start: 100, end: 180 }]);
  });

  it('leaves out what was marked when the video was longer or shorter, and ends with the episode', () => {
    const segments = [
      part(100, 160, { videoDuration: 640 }),
      part(200, 260, { videoDuration: 0 }),
      part(590, 601.5, { videoDuration: 602 }),
    ];
    expect(skipsOf(segments, 600)).toEqual([
      { kind: 'sponsor', start: 200, end: 260 },
      { kind: 'sponsor', start: 590, end: 600 },
    ]);
    expect(skipsOf(segments, null)).toHaveLength(3);
  });
});

describe('[M3.ytshows] asking SponsorBlock', () => {
  const setUp = () => {
    const state = { now: 0, asked: 0, fails: false, segments: [part(1, 5)] };
    const skips = new VideoSkips({
      now: () => state.now,
      client: {
        segments: async () => {
          state.asked += 1;
          if (state.fails) throw new Error('away');
          return state.segments;
        },
      },
    });
    return { state, skips };
  };

  it('happens once an hour for a video, and once for all who ask together', async () => {
    const { state, skips } = setUp();
    await Promise.all([skips.of('a', 600), skips.of('a', 600)]);
    state.now = KEPT_MS - 1;
    await skips.of('a', 600);
    expect(state.asked).toBe(1);
    state.now = KEPT_MS;
    state.segments = [part(1, 5), part(50, 60)];
    expect(await skips.of('a', 600)).toHaveLength(2);
    expect(state.asked).toBe(2);
  });

  it('falls back on the last answer, and fails when there was none', async () => {
    const { state, skips } = setUp();
    await skips.of('a', 600);
    state.fails = true;
    state.now = KEPT_MS;
    expect(await skips.of('a', 600)).toHaveLength(1);
    await expect(skips.of('b', 600)).rejects.toThrow('away');
  });
});
