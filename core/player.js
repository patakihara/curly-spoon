// Backdrop Nav — PLAYER MODEL (implements api.d.ts §13)
// Core owns WHAT should play; shells own MAKING SOUND and report facts back.
// createPlayer() → { getState, dispatch(intent) → PlayerCommand[], current }

const RESTART_THRESHOLD_MS = 3000;
export const PLAYER_INTENT_TYPES = ['playQueue', 'enqueue', 'play', 'pause', 'toggle', 'next', 'previous', 'seek', 'setRepeat', 'setShuffle', 'toggleShuffle', 'cycleRepeat', 'playIndex', 'move', 'moveNext', 'remove', 'clearNext', 'undoRemove', 'seekBy', 'setSpeed', 'setSleep', 'reported'];
const TRANSPORT = ['play', 'pause', 'toggle', 'next', 'previous', 'seek', 'playIndex', 'move', 'moveNext', 'remove', 'seekBy', 'setSleep'];
const REPEAT_CYCLE = { off: 'all', all: 'one', one: 'off' };

function permutation(n, seed) {
  const a = Array.from({ length: n }, (_, i) => i);
  let x = seed || 1;
  for (let i = n - 1; i > 0; i--) { x = (x * 1103515245 + 12345) & 0x7fffffff; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// what a track plays at: a spoken one takes the player's speed, any other plays at 1
export const speedOf = (state, track) => track && track.spoken ? state.speed : 1;

export function createPlayer(seed = 7, now = () => Date.now()) {
  let s = { queue: [], index: -1, status: 'idle', positionMs: 0, repeat: 'off', shuffle: false, order: [], speed: 1, sleep: 'off', sleepMs: 0, sleepMinutes: 0 };
  let sleepEndsAt = 0;   // when the sleep timer runs out, on the clock
  const NO_SLEEP = { sleep: 'off', sleepMs: 0, sleepMinutes: 0 };
  const linear = n => Array.from({ length: n }, (_, i) => i);
  let removed = null;   // the queue before the last removal, for undoRemove; kept: the old index of each entry that stayed
  const pos = (x = s) => x.order.indexOf(x.index);            // position of current track in play order
  const load = (autoplay, positionMs = 0) => {
    const t = s.queue[s.index];
    s = { ...s, status: 'loading', positionMs };
    return [{ type: 'load', track: t, autoplay, positionMs, speed: speedOf(s, t) }];
  };

  function step(dir) {
    if (s.index < 0) return [];
    const p = pos(), n = s.order.length;
    let q = p + dir;
    if (q >= n || q < 0) {
      if (s.repeat === 'all') q = (q + n) % n;
      else { s = { ...s, status: dir > 0 ? 'ended' : s.status }; return dir > 0 ? [{ type: 'stop' }] : []; }
    }
    s = { ...s, index: s.order[q] };
    return load(true);
  }

  // the entry at queue index from takes the play place of the one at to: the queue's own order, or the shuffled play order
  function move(from, to) {
    const n = s.queue.length; if (!(from >= 0 && from < n && to >= 0 && to < n) || from === to) return [];
    removed = null;
    if (s.shuffle) { const order = s.order.slice(), at = order.indexOf(to); order.splice(order.indexOf(from), 1); order.splice(at, 0, from); s = { ...s, order }; return []; }
    const queue = s.queue.slice(), [t] = queue.splice(from, 1); queue.splice(to, 0, t);
    const index = k => k === from ? to : from < to ? (k > from && k <= to ? k - 1 : k) : (k >= to && k < from ? k + 1 : k);
    s = { ...s, queue, index: s.index < 0 ? -1 : index(s.index), order: linear(n) };
    return [];
  }
  // take entries out; where the one in use goes, the next in play order takes over (at the end, the one before it, stopped)
  function remove(indices) {
    if (!indices.length) return [];
    const gone = new Set(indices), before = s, kept = linear(s.queue.length).filter(k => !gone.has(k));
    const now = k => kept.indexOf(k), order = s.order.filter(k => !gone.has(k)).map(now), playing = s.status === 'playing' || s.status === 'loading';
    let index = now(s.index), commands = [], took = null;
    s = { ...s, queue: kept.map(k => s.queue[k]), order, index };
    if (gone.has(before.index)) {
      const at = before.order.slice(0, pos(before)).filter(k => !gone.has(k)).length;   // how many stay ahead of it
      if (!order.length) { s = { ...s, status: 'idle', positionMs: 0 }; commands = [{ type: 'stop' }]; }
      else if (at < order.length || s.repeat === 'all') { s = { ...s, index: order[at % order.length] }; took = s.index; commands = load(playing); }
      else { s = { ...s, index: order[order.length - 1], status: 'ended', positionMs: 0 }; took = s.index; commands = [{ type: 'stop' }]; }
    }
    removed = { before, kept, took, playing };
    return commands;
  }
  // what was removed is back in its place; what plays goes on, unless it only took over from a removed one that still can
  function undoRemove() {
    if (!removed) return [];
    const { before, kept, took, playing } = removed; removed = null;
    if (before.index >= 0 && !kept.includes(before.index) && s.index === (took ?? -1)) {
      s = { ...s, queue: before.queue, order: before.order, index: before.index };
      return load(playing, before.positionMs);
    }
    s = { ...s, queue: before.queue, order: before.order, index: kept[s.index] };
    return [];
  }

  // sleep: for a time (ms), up to the end of the track in use, or off
  function setSleep({ ms, atTrackEnd }) {
    if (atTrackEnd) s = { ...s, ...NO_SLEEP, sleep: 'trackEnd' };
    else if (ms > 0) { sleepEndsAt = now() + ms; s = { ...s, sleep: 'timer', sleepMs: ms, sleepMinutes: Math.ceil(ms / 60000) }; }
    else s = { ...s, ...NO_SLEEP };
    return [];
  }
  // the clock has moved: what is left of the timer; run out, it pauses and is off
  function tick() {
    if (s.sleep !== 'timer') return [];
    const left = sleepEndsAt - now();
    if (left > 0) { s = { ...s, sleepMinutes: Math.ceil(left / 60000) }; return []; }
    s = { ...s, ...NO_SLEEP };
    return dispatch({ type: 'pause' });
  }
  // the track has played to its end with the sleep timer waiting for that: what comes next is ready, and does not start
  function fallAsleep() {
    s = { ...s, ...NO_SLEEP };
    const p = pos(), more = p + 1 < s.order.length || s.repeat === 'all';
    if (s.repeat === 'one') return load(false);
    if (!more) { s = { ...s, status: 'ended' }; return [{ type: 'stop' }]; }
    s = { ...s, index: s.order[(p + 1) % s.order.length] };
    return load(false);
  }

  function dispatch(i) {
    if (['playQueue', 'enqueue', 'setShuffle'].includes(i.type)) removed = null;
    switch (i.type) {
      case 'playQueue': {
        const n = i.tracks.length; if (!n) return [];
        const start = Math.max(0, Math.min(i.start || 0, n - 1));
        s = { ...s, queue: i.tracks.slice(), index: start, order: s.shuffle ? [start, ...permutation(n, seed).filter(k => k !== start)] : linear(n) };
        return load(true, Math.max(0, i.positionMs || 0));
      }
      case 'enqueue': {
        const base = s.queue.length, add = i.tracks.map((_, k) => base + k);
        const queue = [...s.queue, ...i.tracks];
        let order = s.order.slice();
        if (i.next && s.index >= 0) order.splice(pos() + 1, 0, ...add); else order = [...order, ...add];
        const wasEmpty = s.index < 0;
        s = { ...s, queue, order, index: wasEmpty ? 0 : s.index };
        return wasEmpty ? load(false) : [];
      }
      case 'play': if (s.index < 0) return []; if (s.status === 'ended') { s = { ...s, index: s.order[0] }; return load(true); } s = { ...s, status: 'playing' }; return [{ type: 'play' }];
      case 'pause': if (s.status !== 'playing' && s.status !== 'loading') return []; s = { ...s, status: 'paused' }; return [{ type: 'pause' }];
      case 'toggle': return dispatch({ type: s.status === 'playing' || s.status === 'loading' ? 'pause' : 'play' });
      case 'next': return step(1);   // explicit next always advances, even with repeat 'one'
      case 'previous':
        if (s.positionMs > RESTART_THRESHOLD_MS || pos() === 0 && s.repeat !== 'all') { s = { ...s, positionMs: 0 }; return [{ type: 'seek', positionMs: 0 }]; }
        return step(-1);
      case 'seek': s = { ...s, positionMs: Math.max(0, i.positionMs) }; return [{ type: 'seek', positionMs: s.positionMs }];
      case 'seekBy': {
        const end = (s.queue[s.index] || {}).durationMs, to = Math.max(0, s.positionMs + i.ms * (i.times ?? 1));
        return dispatch({ type: 'seek', positionMs: end ? Math.min(end, to) : to });
      }
      case 'setSpeed': {
        const t = s.queue[s.index], before = speedOf(s, t);
        s = { ...s, speed: i.speed };
        return speedOf(s, t) === before ? [] : [{ type: 'speed', speed: i.speed }];
      }
      case 'setSleep': return s.index < 0 ? [] : setSleep(i);
      case 'setRepeat': s = { ...s, repeat: i.repeat }; return [];
      case 'cycleRepeat': s = { ...s, repeat: REPEAT_CYCLE[s.repeat] || 'off' }; return [];
      case 'toggleShuffle': return dispatch({ type: 'setShuffle', shuffle: !s.shuffle });
      case 'playIndex': { if (!(i.index >= 0 && i.index < s.queue.length)) return []; s = { ...s, index: i.index }; return load(true); }
      case 'move': return move(i.from, i.to);
      case 'moveNext': {   // right after the one in use
        if (!(i.index >= 0 && i.index < s.queue.length) || i.index === s.index || s.index < 0) return [];
        const ahead = s.shuffle ? s.order.indexOf(i.index) < pos() : i.index < s.index, at = s.shuffle ? s.order[ahead ? pos() : pos() + 1] : ahead ? s.index : s.index + 1;
        return move(i.index, at);
      }
      case 'remove': return i.index >= 0 && i.index < s.queue.length ? remove([i.index]) : [];
      case 'clearNext': return s.index < 0 ? [] : remove(s.order.slice(pos() + 1));
      case 'undoRemove': return undoRemove();
      case 'setShuffle': {
        if (i.shuffle === s.shuffle) return [];
        const n = s.queue.length;
        const order = !n ? [] : i.shuffle ? [s.index, ...permutation(n, seed).filter(k => k !== s.index)].filter(k => k >= 0) : linear(n);
        s = { ...s, shuffle: i.shuffle, order };
        return [];
      }
      case 'reported': {
        const f = i.fact;
        if (f.kind === 'position') { s = { ...s, positionMs: f.ms }; return []; }
        if (f.kind === 'ready') { s = { ...s, status: s.status === 'loading' ? 'playing' : s.status }; return []; }
        if (f.kind === 'buffering') { s = { ...s, status: 'loading' }; return []; }
        if (f.kind === 'error') { s = { ...s, status: 'error' }; return []; }
        if (f.kind === 'ended') { if (s.sleep === 'trackEnd') return fallAsleep(); if (s.repeat === 'one') return load(true); return step(1); }
        if (f.kind === 'time') return tick();
        return [];
      }
    }
    return [];
  }

  function supports(i) {
    if (!i || !PLAYER_INTENT_TYPES.includes(i.type)) return false;
    if (i.type === 'playQueue' || i.type === 'enqueue') return !!(i.tracks && i.tracks.length);
    if (TRANSPORT.includes(i.type)) return s.index >= 0;
    if (i.type === 'clearNext') return s.index >= 0 && pos() < s.order.length - 1;
    if (i.type === 'undoRemove') return !!removed;
    return true;
  }

  return { getState: () => s, dispatch, supports, current: () => s.index >= 0 ? s.queue[s.index] : null };
}
