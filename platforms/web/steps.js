// Web step player: plays the steps of one event (core Layout.stepsFor: tokens, ByEvent and sequences already resolved) with the
// Web Animations API. It holds no design value: what moves, how far, when and how it looks all come from the steps; only
// mechanics are here (finding pieces, measuring at rest, sampling a path, layering, clipping, cleanup).
// Pieces (the DCs' data-piece names, from design parts): '<component>' is its first visible instance, '<component>.<part>' a
// part it draws, 'x[]' each child of x from the start side on, '[first]' / '[last]' one of them, '<step id>' that step's copy,
// 'source' the item whose control sent the event (else its page's detail header), 'source.<part>' its part.
// Logical directions: x counts from the start side; in a right-to-left layout translateX and shadows are mirrored.
// A new play on the same component ends the earlier one first: no copy and no animation of it stays.
// Built so far: tween (translateX · translateY · shadow · visibility; keys, also at { passes }; stagger), travel (arc; join;
// cut by pieces), reveal (followEdge, keeping the side after the edge). Anything else is an error, never skipped in silence.

// travelling copies are drawn above everything around them
const ABOVE = 2147483000;
const PATH_FRAMES = 96;   // keyframes a travel path is sampled into

const clamp = (lo, hi, x) => Math.max(lo, Math.min(hi, x));
const mirrorShadow = v => String(v).replace(/(^|,\s*)(-?)(\d*\.?\d+)(px)?(?=\s)/g, (m, sep, sign, n, px) => sep + (sign || !+n ? '' : '-') + n + (px || ''));
const todo = what => { throw new Error('[steps] not implemented: ' + what); };
const shown = el => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';

export function createSteps({ easing, rectIn, slow, components }) {
  const plays = new Set();

  function checkSteps(steps) {
    steps.forEach(s => {
      if (!['tween', 'travel', 'reveal'].includes(s.do)) todo(s.do);
      ['when', 'loop', 'hold', 'trigger'].forEach(k => { if (s[k] !== undefined) todo(k); });
      if (!s.clock || s.clock.clock !== 'time') todo('a ' + (s.clock || {}).clock + ' clock');
      if (!s.clock.easing) throw new Error('[steps] a clock without an easing');
    });
  }

  // ── pieces
  const rootOf = (base, component) => [...base.querySelectorAll('[data-piece="' + component + '"]')].find(shown) || null;
  // the item the control sits in; without one, the detail header of the page the control is on (the nearest ancestor that has
  // a visible one; the last drawn of those: pages over pages)
  function sourceOf(base, origin) {
    const item = origin && origin.closest && origin.closest('[data-item-id]');
    if (item && item.querySelector('[data-piece="image"]')) return item;
    for (let p = origin || base; p; p = p === base ? null : p.parentElement || base) {
      const image = [...p.querySelectorAll('[data-piece="image"][data-shared-role="detail"]')].filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).pop();
      if (image) return image.parentElement;
    }
    return null;
  }
  // → the elements a ref names now; [] when it is not there
  function find(ref, ctx) {
    if (ref.includes('@')) todo('piece ' + ref);
    const m = /^(.*?)(\[(first|last)?\])?$/.exec(ref), [head, part] = m[1].split('.');
    let els;
    if (ctx.copies.has(head) && !part) els = [ctx.copies.get(head).el];
    else {
      if (head === 'target' || head === 'origin') todo('piece ' + ref);
      if (head !== 'source' && !components()[head]) todo('piece ' + ref + ' (contract slots)');
      const root = head === 'source' ? ctx.source : rootOf(ctx.base, head);
      const el = root && part ? root.querySelector('[data-piece="' + part + '"]') : root;
      els = el ? [el] : [];
    }
    if (!m[2]) return els;
    const list = els.flatMap(el => [...el.children]).filter(el => el.getClientRects().length).sort((a, b) => ctx.box(a).left - ctx.box(b).left);
    return m[3] === 'first' ? list.slice(0, 1) : m[3] === 'last' ? list.slice(-1) : list;
  }
  const one = (ref, ctx) => find(ref, ctx)[0] || null;

  // ── measures (after the commit, at rest), x from the start side
  function boxOf(ref, ctx) {
    if (ctx.copies.has(ref)) return ctx.copies.get(ref).land;
    const el = one(ref, ctx);
    return el && ctx.box(el);
  }
  function value(v, ctx) {
    if (!v || typeof v !== 'object') return v;
    if (v.distance) {   // from the first piece's start (top) to the second's
      const [a, b] = v.distance.map(r => boxOf(r, ctx)), k = v.axis === 'x' ? 'left' : 'top';
      return a && b ? b[k] - a[k] : null;
    }
    return todo('the value ' + JSON.stringify(v));
  }
  // the far end of the text in these pieces (glyphs, not their boxes)
  const textEnd = (refs, ctx) => Math.max(0, ...refs.flatMap(r => find(r, ctx)).map(el => {
    const range = document.createRange(); range.selectNodeContents(el);
    const b = range.getBoundingClientRect(), bb = ctx.base.getBoundingClientRect();
    return b.width ? (ctx.rtl ? bb.right - b.left : b.right - bb.left) * (ctx.base.offsetWidth / (bb.width || 1)) : 0;
  }));

  // ── time
  function timeOf(clock, ctx, ms) {
    let start = (clock.delay || 0) * ctx.slow;
    if (clock.at) {
      const s = ctx.steps.get(clock.at.step);
      if (!s) return null;   // anchored on a step that did not run
      const p = clock.at.point, share = p === 'start' ? 0 : p === 'end' || p === 'landed' ? 1 : p === 'apex' ? s.apex ?? todo('apex of a step without one') : p;
      const run = clock.at.of ? (s.runs || todo('of: on a step without pieces'))[clock.at.of === 'first' ? 0 : s.runs.length - 1] : s;
      start += run.start + share * run.ms;
    }
    return { start, ms };
  }
  const after = (play, ctx, ms, fn) => {
    const a = ctx.base.animate([], { duration: ms });
    play.anims.push(a);
    a.finished.then(() => { if (plays.has(play)) fn(); }, () => {});
  };
  const run = (play, el, frames, o) => { const a = el.animate(frames, o); play.anims.push(a); return a; };

  // ── tween
  const CSS = {
    translateX: { name: 'transform', of: (v, ctx) => 'translateX(' + ctx.s * v + 'px)', rest: () => 0 },
    translateY: { name: 'transform', of: v => 'translateY(' + v + 'px)', rest: () => 0 },
    shadow: { name: 'boxShadow', of: (v, ctx) => ctx.rtl && v !== 'none' ? mirrorShadow(v) : v, rest: () => 'none' },
    visibility: { name: 'visibility', of: v => v, rest: el => getComputedStyle(el).visibility },
  };
  // the keys of a track: at a share of the run, or { passes: refs, plus } — where the piece's start edge passes the far end of
  // those pieces' text on its translateX track. A track that never gets there stays at the passes key's value.
  function keysOf(keys, el, moved, ctx) {
    let never;
    const share = at => {
      if (typeof at === 'number') return at;
      const t = moved || todo('keys at { passes } without a translateX track'), edge = ctx.box(el).left, end = textEnd(at.passes, ctx);
      if (Math.min(edge + t.from, edge + t.to) >= end) never = keys.find(k => k.at.passes && !k.at.plus).value;
      return clamp(0, 1, clamp(0, 1, (end - edge - t.from) / (t.to - t.from || 1)) + (at.plus || 0));
    };
    let last = 0;
    const out = keys.map(k => ({ offset: (last = Math.max(last, share(k.at))), value: value(k.value, ctx) }));
    return never === undefined ? out : out.map(k => ({ ...k, value: never }));
  }
  function tween(play, step, ctx) {
    const els = find(step.piece, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!els.length || !time) return;
    const n = els.length, each = step.stagger ? step.stagger.each * ctx.slow : 0;
    let end = 0;
    const runs = [];
    els.forEach((el, k) => {
      const delay = time.start + (step.stagger ? (step.stagger.order === 'startFirst' ? k : n - 1 - k) * each : 0);
      let moved = null;
      Object.entries(step.props).sort(([a]) => a === 'translateX' ? -1 : 1).forEach(([prop, track]) => {
        const css = CSS[prop] || todo('tweening ' + prop), mine = ctx.tracks.get(el) || ctx.tracks.set(el, {}).get(el);
        let frames, from;
        if (track.keys) frames = keysOf(track.keys, el, moved, ctx);
        else {
          from = track.from === 'previous' ? ctx.previous.get(step.piece) : track.from === undefined || track.from === 'current' ? (mine[prop] ? mine[prop].to : css.rest(el)) : value(track.from, ctx);
          const to = track.to === undefined ? css.rest(el) : value(track.to, ctx);
          frames = [{ offset: 0, value: from }, { offset: 1, value: to }];
          mine[prop] = { from, to, start: delay, ms: time.ms, easing: step.clock.easing };
          if (prop === 'translateX') moved = mine[prop];
        }
        const animation = run(play, el, frames.map(f => ({ offset: f.offset, [css.name]: css.of(f.value, ctx) })),
          { duration: time.ms, delay, easing: step.clock.easing, fill: track.from === 'previous' ? 'both' : 'forwards' });
        if (moved && prop === 'translateX') moved.animation = animation;
      });
      runs.push({ start: delay, ms: time.ms });
      end = Math.max(end, delay + time.ms);
    });
    ctx.end = Math.max(ctx.end, end);
    if (step.id) ctx.steps.set(step.id, { start: time.start, ms: end - time.start, runs });
  }

  // ── travel: a copy of the piece flies to another piece or measure
  function travel(play, step, ctx) {
    const src = one(step.piece, ctx), arc = step.path;
    if (!arc.apex) todo('a ' + arc + ' travel path');
    if (!src || !src.getBoundingClientRect().width) return;
    const A = ctx.box(src), cs = getComputedStyle(src), props = step.props || {};
    Object.keys(props).forEach(k => { if (k !== 'scale' && k !== 'shadow') todo('travel prop ' + k); });
    // the size and corners it takes: those of scale.to's piece, else of the destination piece
    const like = props.scale && props.scale.to ? props.scale.to.rect : typeof step.to === 'string' ? step.to : step.to.rect;
    const likeEl = like && one(like, ctx);
    if (like && !likeEl) return;
    const size = likeEl ? ctx.box(likeEl) : A;
    let land;
    if (typeof step.to === 'string') { const B = boxOf(step.to, ctx); if (!B) return; land = { left: B.left, top: B.top }; }
    else if (step.to.rect) {
      const B = boxOf(step.to.rect, ctx), dx = value(step.to.dx || 0, ctx), dy = value(step.to.dy || 0, ctx);
      if (!B || dx === null || dy === null) return;
      land = { left: B.left + dx, top: B.top + dy };
    } else if (step.to.centreOn) {
      const B = boxOf(step.to.centreOn, ctx); if (!B) return;
      land = { left: B.left + (B.w - size.w) / 2, top: B.top + (B.h - size.h) / 2 };
    } else todo('travel to ' + JSON.stringify(step.to));
    land = { ...land, w: size.w, h: size.h };
    const radiusOf = (s, box) => { const v = s.borderTopLeftRadius, n = parseFloat(v) || 0; return Math.min(v.endsWith('%') ? n / 100 * Math.min(box.w, box.h) : n, Math.min(box.w, box.h) / 2); };
    const r0 = radiusOf(cs, A), r1 = radiusOf(getComputedStyle(likeEl || src), size), radius = likeEl ? getComputedStyle(likeEl).borderRadius : cs.borderRadius;
    const cuts = step.from === 'visible' ? (step.cutBy || []).map(r => boxOf(r, ctx)).filter(Boolean) : step.cutBy ? todo('cutBy without from: visible') : [];
    // one path, the copy's centre on it: straight up from the original's centre, a semicircle as wide as the horizontal
    // distance (its top = the apex), straight down onto the destination's centre. The apex (the copy's top): rise above the
    // original's top, or minFall above the destination (higher: whichever is higher; raised further only if the circle's middle
    // would sit below the start). The run goes by distance along the path, eased once by the clock.
    const C0 = { x: A.left + A.w / 2, y: A.top + A.h / 2 }, CT = { x: land.left + land.w / 2, y: land.top + land.h / 2 };
    const D = CT.x - C0.x, R = Math.abs(D) / 2, dir = D >= 0 ? 1 : -1, Mx = (C0.x + CT.x) / 2;
    const fromStart = A.top - arc.rise, fromEnd = land.top - arc.minFall, apex = arc.apex === 'start' ? fromStart : arc.apex === 'destination' ? fromEnd : Math.min(fromStart, fromEnd);
    const yc = Math.min(C0.y, CT.y, apex + land.h / 2 + R);
    const L1 = C0.y - yc, L2 = Math.PI * R, L3 = CT.y - yc, L = L1 + L2 + L3, sA = L1 + L2 / 2;
    const on = d => d <= L1 ? { x: C0.x, y: C0.y - d } : d <= L1 + L2 ? (f => ({ x: Mx - dir * R * Math.cos(f), y: yc - R * Math.sin(f) }))(R ? (d - L1) / R : 0) : { x: CT.x, y: yc + (d - L1 - L2) };
    const time = timeOf(step.clock, ctx, (step.clock.ms === 'path' ? (arc.msPerPx || todo('ms: path without msPerPx')) * L : step.clock.ms) * ctx.slow);
    if (!time) return;
    const eased = easing(step.clock.easing);
    // the share of the run's time at which it reaches the apex
    let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (eased(m) < (L ? sA / L : 1)) lo = m; else hi = m; }
    const uA = hi;
    // it takes its new size by shrinkBy (the apex), eased on its own, and is cut by cutBy's pieces until the apex
    const by = step.shrinkBy ? (step.shrinkBy.step === step.id && step.shrinkBy.point === 'apex' ? uA : todo('shrinkBy another anchor')) : 1;
    const shrink = easing(props.scale && props.scale.easing || 'linear');
    const mix = (a, b, e) => a + (b - a) * e, left = (x, w) => ctx.rtl ? ctx.width - x - w : x;
    const frames = [];
    for (let i = 0; i <= PATH_FRAMES; i++) {
      const u = i / PATH_FRAMES, e = by > 0 ? shrink(Math.min(1, u / by)) : 1, w = mix(A.w, land.w, e), h = mix(A.h, land.h, e), c = on(L * eased(u));
      const x = c.x - w / 2, y = c.y - h / 2, cut = u < uA ? Math.max(0, ...cuts.map(P => Math.min(h, y + h - P.top))) : 0;
      frames.push({ offset: u, left: left(x, w) + 'px', top: y + 'px', width: w + 'px', height: h + 'px', borderRadius: mix(r0, r1, e) + 'px', clipPath: 'inset(0px 0px ' + cut.toFixed(1) + 'px 0px)' });
    }
    const el = document.createElement('div'), shadow = props.shadow;
    if (shadow && shadow.from !== undefined && shadow.from !== shadow.to) todo('a changing shadow on a travel');
    el.style.cssText = 'position:absolute;z-index:' + ABOVE + ';pointer-events:none;left:' + left(A.left, A.w) + 'px;top:' + A.top + 'px;width:' + A.w + 'px;height:' + A.h + 'px;border-radius:' + r0 + 'px;background:' + (src.style.background || cs.background) + ';box-shadow:' + (shadow ? CSS.shadow.of(shadow.to, ctx) : 'none') + ';will-change:transform';
    ctx.base.appendChild(el);
    play.nodes.push(el);
    ctx.copies.set(step.id, { el, land });
    const flight = run(play, el, frames, { duration: time.ms, delay: time.start, easing: 'linear', fill: 'forwards' });
    ctx.steps.set(step.id, { start: time.start, ms: time.ms, apex: uA });
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    // landing: it becomes part of the piece it joins (rides its motion), painted under `under`
    if (!step.end.join) todo('travel end ' + JSON.stringify(step.end));
    const host = one(step.end.join, ctx), below = step.end.under && one(step.end.under, ctx), H = host && ctx.box(host);
    if (!host) return;
    after(play, ctx, time.start + time.ms, () => {
      flight.cancel();
      Object.assign(el.style, { left: '', insetInlineStart: land.left - H.left + 'px', top: land.top - H.top + 'px', width: land.w + 'px', height: land.h + 'px', borderRadius: radius, zIndex: below ? '0' : String(ABOVE) });
      if (below) below.parentElement.insertBefore(el, below); else host.appendChild(el);
    });
  }

  // ── reveal: the piece is shown on one side of an edge that another piece's tween moves; shade: cast by that edge onto what is
  // still shown. Built with transforms only (an overflow-hidden window moving with the edge, the piece moving back inside it), so
  // it stays in step with the composited move it follows.
  function reveal(play, step, ctx) {
    const sh = step.shape.followEdge ? step.shape : todo('reveal shape ' + Object.keys(step.shape).join());
    if (sh.keep !== 'after' || step.reverse) todo('reveal keep: ' + sh.keep + ' / reverse');
    const copy = ctx.copies.get(step.piece) || (find(step.piece, ctx).length ? todo('reveal of a piece that is not a copy') : null);
    const edge = one(sh.followEdge.edge, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!copy || !edge || !time) return;
    const t = ((ctx.tracks.get(edge) || {}).translateX) || todo('reveal: its edge has no translateX tween');
    if (Math.abs(t.start - time.start) > 0.5 || t.ms !== time.ms || t.easing !== step.clock.easing) todo('reveal on another clock than its edge');
    const B = ctx.box(edge), size = copy.land.w, over = sh.overshoot || 0, side = sh.followEdge.side;
    if (side !== 'start' && side !== 'end') todo('reveal by a ' + side + ' edge');
    // how much of the piece is cut at progress p: the edge's place past the piece's start, `over` further by the time it stops
    const c0 = B.left + (side === 'end' ? B.w : 0) + t.from - copy.land.left, slope = (t.to - t.from + over) || 1;
    const cut = p => clamp(0, size + over, c0 + slope * p);
    const at = [...new Set([0, 1, -c0 / slope, (size + over - c0) / slope].filter(o => o >= 0 && o <= 1))].sort((a, b) => a - b);
    // made once the reveal starts, on the edge's own start time: not a frame behind the move it follows
    const move = (el, x) => {
      const a = run(play, el, at.map(o => ({ offset: o, transform: 'translateX(' + (ctx.s * x(cut(o))).toFixed(2) + 'px)' })), { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: 'forwards' });
      a.startTime = t.animation.startTime;
    };
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    after(play, ctx, time.start, () => {
      const el = copy.el, win = document.createElement('div'), shade = document.createElement('div'), w = sh.shade ? sh.shade.width : 0;
      win.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;will-change:transform;z-index:' + el.style.zIndex + ';width:' + el.style.width + ';height:' + el.style.height;
      Object.assign(win.style, { insetInlineStart: el.style.insetInlineStart, top: el.style.top });
      el.parentElement.insertBefore(win, el);
      win.appendChild(el);
      play.nodes.push(win);
      Object.assign(el.style, { insetInlineStart: '0px', top: '0px', overflow: 'hidden', transform: 'none' });
      if (sh.shade) {
        shade.style.cssText = 'position:absolute;top:0;bottom:0;inset-inline-start:' + -w + 'px;width:' + w + 'px;pointer-events:none;background:linear-gradient(to ' + (ctx.rtl ? 'left' : 'right') + ', ' + sh.shade.color + ', transparent)';
        el.appendChild(shade);
        move(shade, c => c + w);
      }
      move(win, c => c);
      move(el, c => -c);
    });
  }

  function stop(play) {
    plays.delete(play);
    play.anims.forEach(a => a.cancel());
    play.nodes.forEach(n => n.remove());
  }

  // steps: of one event · base: the app frame · origin: the control the user activated (may be null). Call it before the
  // change is drawn: what the pieces show now is kept for `from: 'previous'`; the motion starts once the change is drawn.
  function play(steps, { base, origin }) {
    if (!steps.length) return;
    checkSteps(steps);
    const W = base.offsetWidth, ctx = { base, width: W, copies: new Map(), steps: new Map(), tracks: new Map(), previous: new Map(), source: sourceOf(base, origin), slow: slow(), end: 0 };
    ctx.box = el => { const r = rectIn(el, base); return ctx.rtl ? { ...r, left: W - r.left - r.w } : r; };
    steps.forEach(s => Object.entries(s.props || {}).forEach(([prop, t]) => {
      if (t.from !== 'previous') return;
      const el = one(s.piece, ctx);
      ctx.previous.set(s.piece, el ? CSS[prop].rest(el) : prop === 'visibility' ? 'hidden' : CSS[prop].rest());
    }));
    requestAnimationFrame(() => {
      // the components the steps move: an earlier play on one of them ends first, so everything is measured at rest
      const names = steps.flatMap(s => [s.piece, ...(s.cutBy || []), ...(s.end && s.end.join ? [s.end.join] : [])]).map(r => r.split(/[.[]/)[0]).filter(n => components()[n]);
      const roots = new Set(names.map(n => rootOf(base, n)).filter(Boolean));
      plays.forEach(p => { if ([...p.roots].some(r => roots.has(r) || !r.isConnected)) stop(p); });
      ctx.rtl = getComputedStyle([...roots][0] || base).direction === 'rtl';
      ctx.s = ctx.rtl ? -1 : 1;
      const p = { roots, anims: [], nodes: [] };
      plays.add(p);
      try {
        steps.forEach(s => ({ tween, travel, reveal })[s.do](p, s, ctx));
        after(p, ctx, ctx.end, () => stop(p));
      } catch (e) { stop(p); throw e; }
    });
  }
  return { play };
}
