// Web step player: plays the steps of one event (core Layout.stepsFor: tokens, ByEvent and sequences already resolved) with the
// Web Animations API. It holds no design value: what moves, how far, when and how it looks all come from the steps; only
// mechanics are here (finding pieces, measuring at rest, sampling a path, layering, clipping, cleanup).
// Pieces (the DCs' data-piece names, from design parts): '<component>' is its first visible instance (of several, the one the
// event is about: data-id), '<component>.<part>' a
// part it draws, 'x[]' each child of x from the start side on, '[first]' / '[last]' one of them, '<step id>' that step's copy,
// 'source' the item whose control sent the event (else its page's detail header), 'source.<part>' its part; for a page stack,
// 'source' is the tapped item on a push and the page's detail header on a pop, 'target' the new page's detail header on a push
// and the item the page was opened from on a pop (where it was tapped, if the page shows it in several places). '<component>.<part>.<part>' is a part of a part (all of them).
// 'origin' is the control that sent the event. '<piece>@before' is that piece as it was before the change: a still copy of its
// component is left where it was, for the play, so that what leaves can still be moved.
// Logical directions: x counts from the start side; in a right-to-left layout translateX and shadows are mirrored.
// 'app' is the app under its covers (splash, sign-in page). A tween whose tracks all go from where a piece was to where it is
// moves every instance of a component it names; one that did not change is left alone.
// A play starts once the app has drawn the change: the app calls drawn() after each render.
// A new play on the same component ends the earlier one first: no copy and no animation of it stays.
// when: a step runs only if it holds once the change is drawn, before anything moves: { shown: piece }, { not }, { all }.
// travel, straight, with props size: the piece's drawing moves and resizes onto the other (firstOf a list), never scaled.
// travel, straight, from what is visible of the piece: a copy flies, lifted before the change is drawn, from the first of a list
// of pieces that is seen onto the first of the others that is; none seen: nothing flies.
// travel, straight, from the whole piece: the piece itself moves and scales onto the other's box (props color: taking its
// colour), and the other is hidden until the play is over. Not there: nothing moves.
// A play with a done: the app is told first and removes what left; the play lets go once that is drawn.
// reveal by rects: the piece is cut to the first rect's shape and grows or shrinks to the second's (open: 'bottom' — the top
// edge and top corners of the rect, reaching to the piece's other edges; band: that much of the piece's top shows as well,
// still, and the rest from the moving edge down). It is shown while it runs. A rect that is not there is the piece's own.
// tween: a track that gives no start (or 'previous') starts where the piece was before the change, on screen (so an
// interrupted move goes on from there); one that gives no end ends where the piece is after it. A piece that neither moves
// nor was there before is left alone.
// swap: the 'out' pieces fade away, the change is committed, the 'in' pieces come in once it is drawn (from scaleIn; with an
// axis, out to one side and in from the other). Each starts from how the piece looks now and ends on how it is drawn. A later
// swap of the same pieces for the same field replaces a pending one, whose change is dropped; for another field, the pending
// change is committed first.
// A swap that does not commit: the change is made at once, under the motion; what goes out fades as it looked before it, and
// what comes in fades in when that has gone.
// Steps beside a committing swap run once the change is drawn, measured at rest; a straight travel's copy is laid on its
// piece before that. match 'slot+content': the pieces are compared once the change is drawn: one found on both sides (same ref,
// same content) stays, sliding if its place changed; the others fade through, the old ones as copies. enter: its pieces rise in,
// one after another, once the change is drawn.
// What a play's own change sets off (the events its commit sends) about components it moves is part of that play.
// A change to the overlays ('app.overlays') plays its tweens only on the pieces it brings in (every instance that was not there)
// or takes away (on a still copy left where each was).
// An event played without a commit (the change is made by whoever sends it) plays no swap, and nothing for components a
// running commit already moves.
// reveal by a circle: the piece stands in its place (whatever its own transform) and is cut to a circle that grows from a
// point until it covers it; reverse: the same circle back. The point is kept, so a reverse closes onto where it opened, and
// an interrupted one goes on from the radius it got to.
// A component's own motion (its DC's instance alone) is createOwn's, below.
// Every block takes every property, shape, clock point and end its type allows (api.d.ts MOTION AS STEPS), but a rule can't have a
// progress clock: a rule plays when something changed, in time. What makes no sense is an error, never skipped in silence.
// loop: count times or for as long as the rest plays; hold: a tween's end is kept until a point of another step.

// travelling copies are drawn above everything around them
const ABOVE = 2147483000;
const PATH_FRAMES = 96;   // keyframes a travel path is sampled into
const DRAW_WAIT = 30;     // frames a swap waits for what comes in to be drawn

const clamp = (lo, hi, x) => Math.max(lo, Math.min(hi, x));
const mirrorShadow = v => String(v).replace(/(^|,\s*)(-?)(\d*\.?\d+)(px)?(?=\s)/g, (m, sep, sign, n, px) => sep + (sign || !+n ? '' : '-') + n + (px || ''));
// what a rule asks for that can't be played: an error, never skipped in silence
const wrong = what => { throw new Error('[steps] cannot play ' + what); };
// an element without a box of its own (display: contents) is shown when something in it is
const shown = el => { const c = getComputedStyle(el); return c.display === 'contents' ? [...el.children].some(shown) : el.getBoundingClientRect().height > 0 && c.visibility !== 'hidden'; };

/* lint:off CSS spec keyword curves (not design values) */
const KEYWORDS = { linear: [0, 0, 1, 1], ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] };
/* lint:on */

const SLOW_KEY = 'backdrop-nav-slow-motion';

// demo slow motion (debug, not design): every duration × 2^step; step from localStorage SLOW_KEY (0 = real speed)
export const slowFactor = () => { try { return Math.pow(2, Math.max(0, +localStorage.getItem(SLOW_KEY) || 0)); } catch (e) { return 1; } };

// CSS easing string → progress function
function easing(css) {
  const m = /cubic-bezier\(([^)]+)\)/.exec(css || ''), [x1, y1, x2, y2] = m ? m[1].split(',').map(Number) : (KEYWORDS[css] || KEYWORDS.linear);
  const B = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  return x => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (B(t, x1, x2) < x) lo = t; else hi = t; } return B(t, y1, y2); };
}

// an element's box inside base, in base's own px (base may be drawn scaled)
export function rectIn(el, base) { const b = base.getBoundingClientRect(), r = el.getBoundingClientRect(), k = base.offsetWidth / (b.width || 1); return { top: (r.top - b.top) * k, left: (r.left - b.left) * k, w: r.width * k, h: r.height * k }; }

// the travelling image of a straight travel: a copy resting at T's box, flown from S by transform (translate + scale); its top is
// cut where something hides it (cS at the start, cT at the end, px; between them see cutAlong). The cut: an overflow-hidden window moved down by the cut, the image in it moved back up by the
// same, transforms only, no clip-path. Corners on the innermost element. bS / bT: the same at the bottom.
// on: what lies on the picture, [{ el, w, h, fades }]: drawn w x h, laid inside the picture and stretched to it, so that it is
// moved, sized, cut and rounded with it as one drawing; its marks fade out (fades: 'out') in the first half of the way, or in
// ('in') in the second. The shadows of the two (S.shadow, T.shadow) fade the same way, under the picture.
const MARKS_FADE = { out: [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], in: [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }] };
// each mark fades by itself: a veil that greys what is under it stops doing so in a see-through parent
const marksOf = el => { const m = [...el.querySelectorAll('[data-mark]')]; return m.length ? m : [el]; };
// How much of a flying picture is hidden at one end, in px, at each share e of its way (h: its height there). near(e): where that
// end of it is, counted into the screen from what hides it; at S and T it is cut by cS and cT. What hides it stays where it is
// and the picture slides out from behind it, or in behind it. Where its way crosses that edge the cut opens early on, and
// closes late, so that the picture is whole for most of the way.
const QUICK = 0.4;
function cutAlong(near, S, T, cS, cT) {
  if (!cS && !cT) return () => 0;
  const edgeS = near(0) + cS, edgeT = near(1) + cT, soft = x => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
  const edge = cS && cT ? e => edgeS + (edgeT - edgeS) * e : cS && near(1) >= edgeS - 0.5 ? () => edgeS : cT && near(0) >= edgeT - 0.5 ? () => edgeT : null;
  if (edge) return (e, h) => Math.min(h, Math.max(0, edge(e) - near(e)));
  return (e, h) => h * (cS / S.h * (1 - soft(e / QUICK)) + cT / T.h * soft((e - 1 + QUICK) / QUICK));
}
const casts = r => !!r.shadow && r.shadow !== 'none';
export function cutCopy(base, bg, S, T, cS = 0, cT = 0, bS = 0, bT = 0, on = []) {
  const root = document.createElement('div'), fl = document.createElement('div'), win = document.createElement('div'), winB = document.createElement('div'), art = document.createElement('div');
  const sx = S.w / T.w, sy = S.h / T.h, start = 'translate(' + (S.left - T.left) + 'px,' + (S.top - T.top) + 'px) scale(' + sx + ',' + sy + ')';
  const rad = (r, kx, ky) => (r / kx).toFixed(2) + 'px / ' + (r / ky).toFixed(2) + 'px', c0 = cS / sy, b0 = bS / sy;
  root.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:' + ABOVE + ';pointer-events:none';
  fl.style.cssText = 'position:absolute;left:' + T.left + 'px;top:' + T.top + 'px;width:' + T.w + 'px;height:' + T.h + 'px;transform-origin:0 0;will-change:transform;transform:' + start;
  win.style.cssText = 'position:absolute;inset:0;overflow:hidden;transform:translateY(' + c0 + 'px)';
  winB.style.cssText = 'position:absolute;inset:0;overflow:hidden;transform:translateY(' + (-c0 - b0) + 'px)';
  art.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:' + bg + ';border-radius:' + rad(S.rad, sx, sy) + ';transform:translateY(' + b0 + 'px)';
  on.forEach(({ el, w, h }) => {
    Object.assign(el.style, { left: '0', top: '0', width: w + 'px', height: h + 'px', transformOrigin: '0 0', transform: 'scale(' + T.w / w + ',' + T.h / h + ')', zIndex: 'auto' });
    art.appendChild(el);
  });
  const shadows = [[S, 'out', sx, sy], [T, 'in', 1, 1]].filter(([r]) => casts(r)).map(([r, fades, kx, ky]) => {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;width:' + r.w + 'px;height:' + r.h + 'px;border-radius:' + r.rad + 'px;box-shadow:' + r.shadow + ';transform:scale(' + 1 / kx + ',' + 1 / ky + ')';
    fl.appendChild(el);
    return { el, fades };
  });
  if (S === T) shadows.slice(1).forEach(x => x.el.remove());
  winB.appendChild(art); win.appendChild(winB); fl.appendChild(win); root.appendChild(fl); base.appendChild(root);
  const above = cutAlong(e => S.top + (T.top - S.top) * e, S, T, cS, cT);
  const below = cutAlong(e => -(S.top + S.h + (T.top + T.h - S.top - S.h) * e), S, T, bS, bT);
  const anims = [];
  // ms / easing of the run; es: the easing as a progress function (the corners and the cuts are sampled along it)
  const run = (ms, ez, es, delay = 0) => {
    const o = { duration: ms, delay, easing: ez, fill: 'both' };
    const fly = fl.animate([{ transform: start }, { transform: 'none' }], o);
    const N = 30, kf = [], kC = [], kB = [];
    for (let k = 0; k <= N; k++) { const e = es(k / N), w = S.w + (T.w - S.w) * e, h = S.h + (T.h - S.h) * e, c = above(e, h) * T.h / h, b = below(e, h) * T.h / h; kC.push({ offset: k / N, transform: 'translateY(' + c + 'px)' }); kf.push({ offset: k / N, transform: 'translateY(' + b + 'px)', borderRadius: rad(S.rad + (T.rad - S.rad) * e, w / T.w, h / T.h) }); kB.push({ offset: k / N, transform: 'translateY(' + (-c - b) + 'px)' }); }
    anims.push(fly, win.animate(kC, { ...o, easing: 'linear' }),
      art.animate(kf, { ...o, easing: 'linear' }), winB.animate(kB, { ...o, easing: 'linear' }));
    on.filter(x => x.fades).forEach(x => marksOf(x.el).forEach(m => anims.push(m.animate(MARKS_FADE[x.fades], o))));
    shadows.forEach(x => anims.push(x.el.animate(MARKS_FADE[x.fades], o)));
    return fly;
  };
  return { root, run, anims };
}

// ── a component's own motion (design ComponentDef.motion): tweens on one instance's pieces, which are the component itself and
// the parts it draws ('<component>.<part>'), or a slot it fills. Its DC draws how it looks now and says when:
//   change  after each render: tracks that give no value go from what the property was drawn with to what it is drawn with;
//           nothing runs, and nothing is measured, unless it is drawn with another value
//   run     a motion by name, whose tracks say where they start (a new glyph turning in, a flash)
//   press   an input's tweens, and the release's after them
//   loop    tweens that go on while the DC says so
// the style property each prop of a tween is, and how a step's own value is written there
const OWN = { opacity: 'opacity', scale: 'transform', left: 'insetInlineStart', width: 'width', height: 'height', radius: 'borderRadius', shadow: 'boxShadow', outlineColor: 'outlineColor', rotate: 'transform', background: 'backgroundColor', fontSize: 'fontSize', maxWidth: 'maxWidth', borderColor: 'borderBottomColor', fill: 'fontVariationSettings', color: 'color', clip: 'clipPath', visibility: 'visibility', top: 'top', translateX: 'transform', translateY: 'transform' };
const px = v => typeof v === 'number' ? v + 'px' : v;
const written = (prop, v) => prop === 'scale' ? 'scale(' + v + ')' : prop === 'rotate' ? 'rotate(' + v + 'deg)' : /^translate/.test(prop) ? prop + '(' + px(v) + ')' : v;
const LEVELS = [9301, 49297, 233280];   // a fixed pseudo-random sequence, the same for a piece every time

export function createOwn({ slow }) {
  const drawnWith = new WeakMap();   // element → per style property: the value it was last drawn with, and what moves it
  const tweensOf = (motions, trigger) => Object.values(motions || {}).filter(Array.isArray).flat().filter(s => s.do === 'tween' && (s.trigger || 'change') === trigger);
  const piecesIn = (root, ref) => ref.split('.').slice(1).reduce((els, part) => els.flatMap(el => [...el.querySelectorAll('[data-piece="' + part + '"]')]), [root]);
  const cssOf = prop => OWN[prop] || wrong('a component\'s tween of ' + prop);
  const timing = (clock, fill) => ({ duration: clock.ms * slow(), delay: (clock.delay || 0) * slow(), easing: clock.easing, fill });
  const giving = t => t.from !== undefined || t.keys;   // a track that says where it goes, not only that it goes
  const holdsFor = (when, event) => !when || (when.event ? String(event[when.event]) === String(when.equals) : when.not ? !holdsFor(when.not, event) : when.all ? when.all.every(c => holdsFor(c, event)) : wrong('the condition ' + JSON.stringify(when) + ' on a component\'s own motion'));

  // called once the instance is drawn: each change tween goes from what the piece was drawn with (while it moves: from where it
  // is) to what it is drawn with; of several steps for one property, the first whose condition holds for that change. The
  // values are as drawn (a percentage follows what it is a share of); a mix with currentcolor only moves smoothly as computed
  function change(root, motions) {
    if (!root) return;
    const tracks = [];
    tweensOf(motions, 'change').filter(s => !Object.values(s.props).some(giving)).forEach(s => piecesIn(root, s.piece).forEach(el => Object.keys(s.props).forEach(prop => {
      const css = cssOf(prop), t = tracks.find(x => x.el === el && x.css === css);
      if (t) t.steps.push(s); else tracks.push({ el, css, steps: [s] });
    })));
    tracks.forEach(({ el, css, steps }) => {
      let mine = drawnWith.get(el);
      if (!mine) drawnWith.set(el, mine = {});
      const was = mine[css], to = el.style[css];
      if (was && was.value === to) return;
      const now = mine[css] = { value: to };
      if (!was || !was.value || !to) return;
      let from = was.anim && was.anim.playState === 'running' ? getComputedStyle(el)[css] : was.value, end = to;
      if (was.anim) was.anim.cancel();
      const step = steps.find(s => holdsFor(s.when, { from: was.value, to }));
      if (!step) return;
      if ((from + to).includes('currentcolor')) {
        const computed = getComputedStyle(el);
        end = computed[css];
        if (from === was.value) { el.style[css] = from; from = computed[css]; el.style[css] = to; }
      }
      now.anim = el.animate([{ [css]: from }, { [css]: end }], timing(step.clock, 'backwards'));
    });
  }

  // a press: its press tweens run now, on what root holds; → release(): the release tweens, each after the step it is anchored
  // on has ended → done. null: nothing moves on a press
  function press(root, motions) {
    const down = tweensOf(motions, 'press'), up = tweensOf(motions, 'release'), ran = new Map();
    if (!down.length) return null;
    const runStep = s => piecesIn(root, s.piece).flatMap(el => Object.entries(s.props).map(([prop, t]) => {
      const css = cssOf(prop), value = v => v === undefined ? el.style[css] : written(prop, v);
      return el.animate([{ [css]: value(t.from) }, { [css]: value(t.to) }], timing(s.clock, 'forwards'));
    }));
    const done = anims => Promise.all(anims.map(a => a.finished));
    down.forEach(s => ran.set(s.id, runStep(s)));
    return () => Promise.all(up.map(s => done((s.clock.at && ran.get(s.clock.at.step)) || []).then(() => done(runStep(s)))));
  }
  // the named motion, now: every tween of it, each track from its own start (current: as it looks) to its end (none: as
  // drawn). What it moved rests as drawn once all have ended; a run of the same name still going is ended first, except that
  // the same play asked for again before its delayed tweens begin (it holds) is not begun anew: their delay starts over
  const running = new WeakMap();   // root → per name: its last play
  function run(root, motions, name) {
    if (!root || !motions) return;
    let mine = running.get(root);
    if (!mine) running.set(root, mine = {});
    const targets = tweensOf({ [name]: motions[name] }, 'change').flatMap(s => piecesIn(root, s.piece).map(el => [el, s]));
    const what = JSON.stringify([targets.map(([, s]) => s), slow()]), was = mine[name];
    if (was && was.what === what && was.targets.every(([el], i) => targets[i][0] === el)) {
      const delayed = was.anims.filter(a => a.effect.getTiming().delay > 0);
      if (delayed.length && delayed.every(a => a.playState === 'running' && a.currentTime < a.effect.getTiming().delay)) { delayed.forEach(a => { a.currentTime = 0; }); return; }
    }
    const starts = targets.map(([el, s]) => {
      const of = {};   // style property → its two ends; scale and rotate share the transform
      Object.entries(s.props).forEach(([prop, t]) => {
        const css = cssOf(prop), value = v => v === undefined ? el.style[css] : v === 'current' ? getComputedStyle(el)[css] : written(prop, v);
        const ends = of[css] || (of[css] = [[], []]);
        ends[0].push(value(t.from)); ends[1].push(value(t.to));
      });
      return [el, Object.entries(of).reduce((f, [css, ends]) => { f[0][css] = ends[0].join(' '); f[1][css] = ends[1].join(' '); return f; }, [{}, {}]), s.clock];
    });
    if (was) was.anims.forEach(a => a.cancel());
    const anims = starts.map(([el, frames, clock]) => el.animate(frames, timing(clock, 'forwards')));
    mine[name] = { what, targets, anims };
    Promise.all(anims.map(a => a.finished)).then(() => anims.forEach(a => a.cancel()), () => {});
  }

  // loop tweens while on. One with a loop goes on for ever, a stagger setting each instance that starts after the others still
  // looping; a track with keys goes through them, one to { between } wanders: a new level every clock.ms, loop.period long
  // before it comes round (a list: per piece, in turn). One without a loop runs once, into what is anchored on it: to the
  // first level. unit: px per level. Turned off, what it moved goes back by the property's change tween
  const loops = new WeakMap(), live = {};
  const levels = (k, [lo, hi], count) => { let s = (k + 1) * LEVELS[0] + LEVELS[1]; const all = Array.from({ length: count }, () => Math.round(lo + (s = (s * LEVELS[0] + LEVELS[1]) % LEVELS[2]) / LEVELS[2] * (hi - lo))); return [...all, all[0]]; };
  function loop(root, motions, name, on, { unit = 1 } = {}) {
    if (!root) return;
    const steps = tweensOf({ [name]: (motions || {})[name] }, 'loop'), was = loops.get(root);
    const what = on && steps.length ? JSON.stringify([steps, unit, slow()]) : '';
    if ((was ? was.what : '') === what) return;
    const from = new Map();   // where each piece is, before what moved it is let go
    if (was) was.anims.forEach(([el, css, a]) => { from.set(el, { ...from.get(el), [css]: getComputedStyle(el)[css] }); a.cancel(); });
    if (!what) {
      loops.delete(root);
      tweensOf(motions, 'change').forEach(s => piecesIn(root, s.piece).forEach(el => Object.keys(s.props).forEach(prop => {
        const css = cssOf(prop), at = (from.get(el) || {})[css];
        if (at !== undefined) el.animate([{ [css]: at }, { [css]: el.style[css] }], timing(s.clock));
      })));
      return;
    }
    const peers = live[name] = (live[name] || []).filter(x => x !== root && x.isConnected);
    const index = peers.push(root) - 1, anims = [], ends = new Map(), going = steps.filter(s => s.loop);
    const first = going.find(s => Object.values(s.props).some(t => t.to && t.to.between));
    const sequence = (s, prop, k) => {
      const period = [].concat(s.loop.period || s.clock.ms), count = Math.round(period[0] / s.clock.ms);
      return { period: period[k % period.length], values: levels(k, s.props[prop].to.between, count).map(v => v * unit + 'px') };
    };
    steps.filter(s => !s.loop).forEach(s => piecesIn(root, s.piece).forEach((el, k) => Object.keys(s.props).forEach(prop => {
      const css = cssOf(prop), to = sequence(first, prop, k).values[0];
      anims.push([el, css, el.animate([{ [css]: (from.get(el) || {})[css] || getComputedStyle(el)[css] }, { [css]: to }], timing(s.clock, 'forwards'))]);
      ends.set(s.id, timing(s.clock).duration);
    })));
    going.forEach(s => piecesIn(root, s.piece).forEach((el, k) => Object.entries(s.props).forEach(([prop, t]) => {
      const css = cssOf(prop), o = { ...timing(s.clock), iterations: s.loop.count === 'forever' || s.loop.count === undefined ? Infinity : s.loop.count };
      o.delay += ((s.clock.at && ends.get(s.clock.at.step)) || 0) + (s.stagger ? index * s.stagger.each * slow() : 0);
      let frames;
      if (t.keys) frames = t.keys.map(x => ({ offset: x.at, [css]: written(prop, x.value) }));
      else {
        const seq = sequence(s, prop, k);
        frames = seq.values.map(v => ({ [css]: v, easing: s.clock.easing }));
        o.duration = seq.period * slow(); o.easing = 'linear';
      }
      o.delay -= (s.loop.phase || 0) * o.duration;
      anims.push([el, css, el.animate(frames, o)]);
    })));
    loops.set(root, { what, anims });
  }
  return { change, press, run, loop };
}

const CSS_ = globalThis.CSS;   // `CSS` below is the player's own table of tweened properties

// a condition on the app (env, path, player …) is asked of condition(c)
export function createSteps({ slow, components, condition }) {
  const own = createOwn({ slow });
  const plays = new Set();
  const centres = new WeakMap();   // where each piece's circle reveal is centred
  // where the pointer last went down (client px): the event's press, while the control that sent it is under it
  let pressed = null;
  if (globalThis.document) document.addEventListener('pointerdown', e => { pressed = { x: e.clientX, y: e.clientY }; }, true);
  if (globalThis.document) document.addEventListener('keydown', () => { pressed = null; }, true);

  function checkSteps(steps) {
    steps.forEach(s => {
      if (!['tween', 'travel', 'reveal', 'swap', 'keep'].includes(s.do)) wrong('a step that is a ' + s.do);
      if (s.trigger && s.trigger !== 'change') wrong('a trigger in a rule: ' + s.trigger + ' is for a component\'s own motion');
      if (s.do === 'swap') {
        if (s.match && s.match !== 'slot+content') wrong('a swap that matches by ' + s.match);
        if (s.match && !s.slide) wrong('a matching swap without a slide clock');
        if (!s.easingOut || !s.easingIn) wrong('a swap without an easing');
        return;
      }
      if (s.do === 'keep') { if (!s.until || !s.until.step) wrong('a keep without an until'); if (!components()[s.piece.split('.')[0]] || /[[@]/.test(s.piece)) wrong('a keep of ' + s.piece + ': it keeps a component, or a part of one'); return; }
      if (!s.clock || s.clock.clock !== 'time') wrong('a ' + (s.clock || {}).clock + ' clock in a rule: a rule runs in time');
      if (!s.clock.easing) wrong('a clock without an easing');
      if (s.clock.ms === 'path' && !(s.path && s.path.minFall !== undefined)) wrong('ms path without a fall');
    });
  }

  // ── pieces
  const rootsOf = (base, component) => [...base.querySelectorAll('[data-piece="' + component + '"]')].filter(el => !el.closest('[data-still]') && shown(el));
  const rootOf = (base, component) => rootsOf(base, component)[0] || null;
  // of several instances, those the event is about
  const ofEvent = (els, id) => { const own = id ? els.filter(el => el.dataset.id === id) : []; return own.length ? own : els; };
  // the item the control sits in (or beside, in its row); without one, the detail header of the page the control is on (the nearest ancestor that has
  // a visible one; the last drawn of those: pages over pages)
  function sourceOf(base, origin) {
    const at = origin && origin.closest && origin.closest('[data-item-id], [data-row]');
    const item = at && (at.dataset.itemId ? at : at.querySelector('[data-item-id]'));
    if (item) return item;   // with a picture or without: what is played is what flies
    for (let p = origin || base; p; p = p === base ? null : p.parentElement || base) {
      const header = detailIn(p), image = header && header.querySelector('[data-piece="image"]');
      if (header) return image && image.getBoundingClientRect().width ? header : null;
    }
    return null;
  }
  // the last drawn visible detail header in root (pages over pages)
  const detailIn = root => root && [...root.querySelectorAll('[data-piece="detailHeader"]')].filter(el => !el.closest('[data-still]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).pop() || null;
  const itemOf = el => el && el.querySelector('[data-piece="image"]') ? el : null;
  // the ends of a change between pages (a page stack's; or one that says what kind of page it leaves): the tapped item and the
  // new page's detail header on a push; the page's detail header and the item it was opened from otherwise
  function endsOf(base, origin, event) {
    const d = (event && event.details) || {}, stack = !!event && /\.stack$/.test(event.changed);
    if (!stack && !d.page) return { source: sourceOf(base, origin), target: () => null };
    const page = () => detailIn(rootOf(base, d.page === 'appBar' ? 'appBarPage' : 'backLayer'));
    if (stack && event.to > event.from) {
      const item = itemOf(origin && origin.closest('[data-item-id]'));
      if (item) tapped.set(item.dataset.itemId, rectIn(item, base));
      return { source: item, target: page };
    }
    return { source: page(), target: () => openedFrom(base, d.openedFrom) };
  }
  // the item a page was opened from. A page may show one item in several places (a book just begun is in Jump back in too):
  // of those on the screen, the one nearest to where it was tapped; none on the screen, none
  const tapped = new Map();
  function openedFrom(base, id) {
    const front = id && rootOf(base, 'frontLayer');
    if (!front) return null;
    const F = rectIn(front, base), was = tapped.get(id);
    const far = R => was ? Math.abs(R.left - was.left) + Math.abs(R.top - was.top) : 0;
    return [...front.querySelectorAll('[data-item-id="' + CSS_.escape(id) + '"]')].filter(itemOf).map(el => ({ el, R: rectIn(el, base) }))
      .filter(({ R }) => R.left < F.left + F.w && R.left + R.w > F.left && R.top < F.top + F.h && R.top + R.h > F.top)
      .sort((a, b) => far(a.R) - far(b.R)).map(x => x.el)[0] || null;
  }
  // → the elements a ref names now; [] when it is not there
  // the parts, level by level, of these elements; of one inside another of the same name (the header in the back layer's header
  // region) only the outer
  const partsOf = (roots, parts) => parts.reduce((els, part) => {
    const q = '[data-piece="' + part + '"]', found = [...new Set(els.flatMap(el => [...el.querySelectorAll(q)]))], all = new Set(found);
    return found.filter(el => { for (let p = el.parentElement; p; p = p.parentElement) if (all.has(p)) return false; return true; });
  }, roots);
  function find(ref, ctx, every) {
    if (ref.endsWith('@after')) ref = ref.slice(0, -6);   // (as it is once the change is drawn: the piece itself)
    const before = ref.endsWith('@before');
    const m = /^(.*?)(\[(first|last)?\])?$/.exec(before ? ref.slice(0, -7) : ref), [head, ...parts] = m[1].split('.');
    let els;
    if (ctx.copies.has(head) && !parts.length) els = [ctx.copies.get(head).el];
    else {
      if (head !== 'source' && head !== 'target' && head !== 'origin' && !components()[head]) wrong('the piece ' + ref);
      const own = () => ofEvent(rootsOf(ctx.base, head), ctx.id);
      const roots = before ? [ctx.stills.get(head)] : head === 'source' ? [ctx.source] : head === 'target' ? [ctx.target()] : head === 'origin' ? [ctx.origin] : every ? own() : own().slice(0, 1);
      els = partsOf(roots.filter(Boolean), parts);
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
  // the place of an edge of a piece, from the frame's start side or top
  const edgeAt = (e, ctx) => { const b = boxOf(e.edge, ctx); return b && ({ top: b.top, bottom: b.top + b.h, start: b.left, end: b.left + b.w })[e.side]; };
  const wander = (seed, [lo, hi]) => { const r = ((seed + 1) * LEVELS[0] + LEVELS[1]) % LEVELS[2] / LEVELS[2]; return lo + r * (hi - lo); };
  // of (a tween's piece and prop): an edge is then what the prop is with that side of the piece on it, and { into } how far it is scrolled
  function value(v, ctx, of) {
    if (!v || typeof v !== 'object') return v;
    if (v.distance) {   // from the first piece's start (top) to the second's
      const [a, b] = v.distance.map(r => boxOf(r, ctx)), k = v.axis === 'x' ? 'left' : 'top';
      return a && b ? b[k] - a[k] : null;
    }
    if (v.edge) {
      const at = edgeAt(v, ctx);
      if (at === null || at === undefined || !of) return at ?? null;
      const { el, prop } = of, b = ctx.box(el), from = el.offsetParent && ctx.base.contains(el.offsetParent) ? ctx.box(el.offsetParent) : { left: 0, top: 0 };
      return prop === 'translateX' ? at - b.left + CSS.translateX.rest(el, ctx) : prop === 'translateY' ? at - b.top + CSS.translateY.rest(el, ctx)
        : prop === 'left' ? at - from.left : prop === 'top' ? at - from.top : prop === 'width' ? Math.abs(at - b.left) : prop === 'height' ? Math.abs(at - b.top) : at;
    }
    if (v.into && of) {   // the least scroll that shows the piece whole
      const b = boxOf(v.into, ctx), E = ctx.box(of.el), m = value(v.margin || 0, ctx) || 0, now = of.el.scrollTop;
      return !b ? null : b.top - m < E.top ? Math.max(0, now + b.top - m - E.top) : b.top + b.h + m > E.top + E.h ? Math.min(of.el.scrollHeight - of.el.clientHeight, now + b.top + b.h + m - E.top - E.h) : now;
    }
    if (v.between) return wander(v.seed || 0, v.between);
    return wrong('the value ' + JSON.stringify(v) + ' here: it is a place, not an amount');
  }
  // where a piece of this size goes: onto another piece ('<ref>', { rect, dx, dy }), centred on one, on the press, or against an edge
  function placeOf(to, size, ctx) {
    const centred = (x, y) => ({ left: x - size.w / 2, top: y - size.h / 2 });
    if (typeof to === 'string') { const b = boxOf(to, ctx); return b && { left: b.left, top: b.top }; }
    if (to.rect) { const b = boxOf(to.rect, ctx), dx = value(to.dx || 0, ctx), dy = value(to.dy || 0, ctx); return b && dx !== null && dy !== null ? { left: b.left + dx, top: b.top + dy } : null; }
    if (to.centreOn) { const b = boxOf(to.centreOn, ctx); return b && centred(b.left + b.w / 2, b.top + b.h / 2); }
    if (to.point) return ctx.press && centred(ctx.press.x, ctx.press.y);
    if (to.edge) {   // its middle on the edge's, that side of it on the edge
      const b = boxOf(to.edge, ctx); if (!b) return null;
      const c = centred(b.left + b.w / 2, b.top + b.h / 2);
      return to.side === 'start' ? { ...c, left: b.left } : to.side === 'end' ? { ...c, left: b.left + b.w - size.w } : to.side === 'top' ? { ...c, top: b.top } : { ...c, top: b.top + b.h - size.h };
    }
    return wrong('a travel to ' + JSON.stringify(to));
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
      const p = clock.at.point, share = p === 'start' ? 0 : p === 'end' || p === 'landed' ? 1 : p === 'falls' ? s.falls ?? wrong('from the fall of a step without one') : p;
      const run = clock.at.of && s.runs && s.runs.length ? s.runs[clock.at.of === 'first' ? 0 : s.runs.length - 1] : s;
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

  // a track that starts where the piece was before the change
  const fromBefore = track => !track.keys && (track.from === undefined || track.from === 'previous');
  const movesOnly = step => Object.values(step.props).every(t => fromBefore(t) && t.to === undefined);
  const same = (a, b) => typeof a === 'number' ? Math.abs(a - b) < 0.5 / (Math.max(Math.abs(a), Math.abs(b)) <= 1 ? 100 : 1) : a === b;

  // ── tween
  // how far the piece's own transform has it from where it is laid out (px)
  const shiftOf = (el, part) => { const t = getComputedStyle(el).transform; return t === 'none' ? 0 : new DOMMatrixReadOnly(t)[part]; };
  // a move along one axis keeps where the piece is drawn on the other
  const move = (v, other, axis) => !other ? 'translate' + axis + '(' + v + 'px)' : 'translate(' + (axis === 'X' ? v + 'px,' + other : other + 'px,' + v) + 'px)';
  // rest: the value the piece is drawn with now
  const CSS = {
    // (alone: the other axis of this piece is not tweened as well. If it is, this one is the property `translate`, which adds to it)
    translateX: { name: 'transform', of: (v, ctx, el) => move(ctx.s * v, el && shiftOf(el, 'm42'), 'X'), beside: (v, ctx, el) => (ctx.s * v - shiftOf(el, 'm41')) + 'px 0px', rest: (el, ctx) => ctx.s * shiftOf(el, 'm41') },
    translateY: { name: 'transform', of: (v, ctx, el) => move(v, el && shiftOf(el, 'm41'), 'Y'), beside: (v, ctx, el) => '0px ' + (v - shiftOf(el, 'm42')) + 'px', rest: el => shiftOf(el, 'm42') },
    top: { name: 'top', of: v => v + 'px', rest: el => el.offsetTop },
    left: { name: 'insetInlineStart', of: v => v + 'px', rest: el => parseFloat(getComputedStyle(el).insetInlineStart) },
    width: { name: 'width', of: v => v + 'px', rest: el => el.offsetWidth },
    // a height set by the content ('auto') has nothing to move from or to: as in CSS, it changes at once
    height: { name: 'height', of: v => v + 'px', rest: el => /px$|%$/.test(el.style.height) ? el.offsetHeight : 'auto' },
    radius: { name: 'borderRadius', of: v => v, rest: el => getComputedStyle(el).borderRadius },
    opacity: { name: 'opacity', of: v => v, rest: el => +getComputedStyle(el).opacity },
    shadow: { name: 'boxShadow', of: (v, ctx) => ctx.rtl && v !== 'none' ? mirrorShadow(v) : v, rest: () => 'none' },
    visibility: { name: 'visibility', of: v => v, rest: el => getComputedStyle(el).visibility },
    // (properties of their own, on top of what transform the piece has)
    scale: { name: 'scale', of: v => String(v), rest: el => { const v = getComputedStyle(el).scale; return v === 'none' ? 1 : +v.split(' ')[0]; } },
    rotate: { name: 'rotate', of: v => v + 'deg', rest: el => parseFloat(getComputedStyle(el).rotate) || 0 },
    ...Object.fromEntries([['color', 'color'], ['background', 'backgroundColor'], ['outlineColor', 'outlineColor'], ['borderColor', 'borderColor'], ['clip', 'clipPath'], ['fill', 'fontVariationSettings']].map(([prop, name]) => [prop, { name, of: v => v, rest: el => getComputedStyle(el)[name] }])),
    fontSize: { name: 'fontSize', of: px, rest: el => parseFloat(getComputedStyle(el).fontSize) },
    maxWidth: { name: 'maxWidth', of: px, rest: el => { const v = getComputedStyle(el).maxWidth; return /px$/.test(v) ? parseFloat(v) : 'auto'; } },
    scroll: { rest: el => el.scrollTop },   // not a style: scrolled frame by frame (scrolling)
  };
  const cssFor = prop => CSS[prop] || wrong('a tween of ' + prop + (prop === 'size' ? ': a tween has width and height, size is a travel\'s' : ''));
  // a scroll follows its frames by the clock of an empty animation, so that it is paused, slowed and ended like the rest
  function scrolling(play, el, frames, o) {
    const a = run(play, el, [{}, {}], { ...o, easing: 'linear', fill: 'both' }), es = easing(o.easing);
    const tick = () => {
      if (a.playState === 'idle') return;
      const t = a.effect.getComputedTiming().progress;
      if (t !== null && a.currentTime >= o.delay) { const e = es(t), k = Math.max(1, frames.findIndex(f => f.offset >= e)), [f, g] = [frames[k - 1], frames[k]]; el.scrollTop = f.value + (g.value - f.value) * (e - f.offset) / (g.offset - f.offset || 1); }
      if (a.playState !== 'finished') requestAnimationFrame(tick);
    };
    tick();
    return a;
  }
  // the keys of a track: at a share of the run, or { passes: refs, plus } — where the piece's start edge passes the far end of
  // those pieces' text on its translateX track. A track that never gets there stays at the passes key's value.
  function keysOf(keys, el, moved, ctx, of) {
    let never;
    const share = at => {
      if (typeof at === 'number') return at;
      const t = moved || wrong('keys at { passes } without a translateX track'), edge = ctx.box(el).left, end = textEnd(at.passes, ctx);
      if (Math.min(edge + t.from, edge + t.to) >= end) never = keys.find(k => k.at.passes && !k.at.plus).value;
      return clamp(0, 1, clamp(0, 1, (end - edge - t.from) / (t.to - t.from || 1)) + (at.plus || 0));
    };
    let last = 0;
    const out = keys.map(k => ({ offset: (last = Math.max(last, share(k.at))), value: value(k.value, ctx, of) }));
    return never === undefined ? out : out.map(k => ({ ...k, value: never }));
  }
  function tween(play, step, ctx) {
    const time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!time) return;   // (asked first: the copy of a step that did not run is no piece)
    const els = find(step.piece, ctx, movesOnly(step));
    // a piece that is not there keeps the step's time, for what is timed by it
    if (!els.length) { if (step.id) ctx.steps.set(step.id, { start: time.start, ms: time.ms, runs: [] }); return; }
    const n = els.length, each = step.stagger ? step.stagger.each * ctx.slow : 0;
    let end = 0;
    const runs = [];
    els.forEach((el, k) => {
      const delay = time.start + (step.stagger ? (step.stagger.order === 'startFirst' ? k : n - 1 - k) * each : 0);
      let moved = null;
      Object.entries(step.props).sort(([a]) => a === 'translateX' ? -1 : 1).forEach(([prop, track]) => {
        const css = cssFor(prop), of = { el, prop }, mine = ctx.tracks.get(el) || ctx.tracks.set(el, {}).get(el);
        let frames, from;
        const prior = mine[prop], first = !prior;   // a second move of it, waiting for its time, leaves it to the one before
        if (track.keys) { frames = keysOf(track.keys, el, moved, ctx, of); mine[prop] = { from: frames[0].value, to: frames[frames.length - 1].value, start: delay, ms: time.ms, easing: step.clock.easing, keys: frames };
        } else {
          const was = fromBefore(track) ? (ctx.before.get(step.piece + ' ' + prop) || [])[k] : undefined;
          const to = track.to === undefined ? css.rest(el, ctx) : value(track.to, ctx, of);
          if (track.from === 'previous') from = was ?? (prop === 'visibility' ? 'hidden' : css.rest(el, ctx));
          else if (track.from === undefined || track.from === 'current') from = mine[prop] ? mine[prop].to : track.from === undefined && was !== undefined ? was : css.rest(el, ctx);
          else from = value(track.from, ctx, of);
          if (to === null || from === null) return;   // (measured on a piece that is not there)
          // nothing to show: it starts where it ends
          if (fromBefore(track) && track.to === undefined && (same(from, to) || from === 'auto' || to === 'auto')) return;
          frames = [{ offset: 0, value: from }, { offset: 1, value: to }];
          mine[prop] = { from, to, start: delay, ms: time.ms, easing: step.clock.easing };
          if (prop === 'translateX') moved = mine[prop];
        }
        // (read before its first frame applies)
        const other = mine[prop === 'translateX' ? 'translateY' : 'translateX'], beside = css.beside && (prior ? prior.beside : !!other && !other.beside);
        if (css.beside && mine[prop]) mine[prop].beside = beside;
        const [name, at] = beside ? ['translate', css.beside] : [css.name, css.of];
        // a loop goes round count times, each as long as its period (a list: per piece, in turn), begun phase of a round ahead
        const L = step.loop, period = L && L.period ? [].concat(L.period)[k % [].concat(L.period).length] * ctx.slow : time.ms;
        const o = { duration: period, delay: delay - (L && L.phase || 0) * period, easing: step.clock.easing, fill: track.to === undefined ? 'backwards' : step.clock.delay && first ? 'both' : 'forwards', ...(L ? { iterations: L.count === 'forever' ? Infinity : L.count } : {}) };
        const animation = prop === 'scroll' ? scrolling(play, el, frames, o) : run(play, el, frames.map(f => ({ offset: f.offset, [name]: at(f.value, ctx, el) })), o);
        // held: until that point of another step, then it is drawn as it rests
        if (step.hold) ctx.later.push(() => { const t = timeOf({ at: step.hold }, ctx, 0); if (t) { ctx.end = Math.max(ctx.end, t.start); after(play, ctx, t.start, () => animation.cancel()); } });
        if (moved && prop === 'translateX') moved.animation = animation;
        // drawn on a layer of its own for the whole play: not taken off it and put back between two moves
        if (css.name === 'transform' && !el.style.willChange) { el.style.willChange = 'transform'; play.undo.push(() => { el.style.willChange = ''; }); }
      });
      // (one that loops for ever goes on for as long as the rest plays)
      const rounds = step.loop && step.loop.count !== 'forever' ? step.loop.count * (step.loop.period ? [].concat(step.loop.period)[k % [].concat(step.loop.period).length] * ctx.slow : time.ms) : time.ms;
      runs.push({ start: delay, ms: rounds });
      end = Math.max(end, delay + rounds);
    });
    ctx.end = Math.max(ctx.end, end);
    if (step.id) ctx.steps.set(step.id, { start: time.start, ms: end - time.start, runs });
  }

  // ── travel, straight: a copy is laid on what shows of the piece (lift), then flies to what will show of the other (fly), which
  // may first have to be drawn. Both stay hidden until it lands. Shown: not cut off by a scrolling ancestor, nor covered by
  // cutBy's pieces (all visible instances).
  const boxWithCorners = (el, ctx) => {
    const r = rectIn(el, ctx.base), v = getComputedStyle(el).borderTopLeftRadius, n = parseFloat(v) || 0;
    return { ...r, shadow: getComputedStyle(el).boxShadow, rad: Math.min(v.endsWith('%') ? n / 100 * Math.min(r.w, r.h) : n, Math.min(r.w, r.h) / 2) };
  };
  const coversOf = (refs, ctx) => refs.flatMap(ref => {
    const [head, ...parts] = ref.split('.');
    return partsOf([...ctx.base.querySelectorAll('[data-piece="' + head + '"]')], parts);
  }).filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().height);
  // how much of el is hidden at its top and at its bottom (px)
  function hiddenOf(el, cutBy, ctx) {
    const e = rectIn(el, ctx.base), mid = e.top + e.h / 2, eb = el.getBoundingClientRect();
    let top = -Infinity, bottom = Infinity;
    for (let p = el.parentElement; p && p !== ctx.base; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === 'visible') continue;
      const q = rectIn(p, ctx.base);
      if (q.top > e.top + 0.5) top = Math.max(top, q.top);
    }
    coversOf(cutBy, ctx).forEach(o => {
      const page = o.closest('[data-piece="appBarPage"], [data-piece="backdropPage"]');
      if (o.contains(el) || (page && !page.contains(el))) return;   // what another page draws (the one being left) hides nothing here
      const q = rectIn(o, ctx.base);
      if (q.left >= e.left + e.w || q.left + q.w <= e.left || q.top >= e.top + e.h || q.top + q.h <= e.top) return;
      if (q.top + q.h / 2 >= mid) { bottom = Math.min(bottom, q.top); return; }
      const ob = o.getBoundingClientRect(), hit = document.elementFromPoint((Math.max(ob.left, eb.left) + Math.min(ob.right, eb.right)) / 2, (Math.max(ob.top, eb.top) + Math.min(ob.bottom, eb.bottom)) / 2);
      if (hit && o.contains(hit)) top = Math.max(top, q.top + q.h);
    });
    return { top: clamp(0, e.h, top - e.top), bottom: clamp(0, e.h, e.top + e.h - bottom) };
  }
  // two steps may hide one piece at once (a swap and a travel): it shows again when the last of them lets go
  const hidden = new WeakMap();
  const hide = (play, el) => {
    const h = hidden.get(el) || { was: el.style.visibility, by: new Set() }, show = () => {
      if (h.by.delete(show) && !h.by.size) { hidden.delete(el); el.style.visibility = h.was; }
    };
    hidden.set(el, h); h.by.add(show); el.style.visibility = 'hidden';
    play.undo.push(show);
    return show;
  };
  // ── travel with props size: the piece's own drawing goes to the other's place and size, laid out all the way (nothing is
  // scaled, so its words and glyphs ride along as they are). Where the two read differently, the other's drawing fades in on it.
  const firstOf = (refs, ctx) => { for (const r of [].concat(refs)) { const el = one(r, ctx); if (el && el.getBoundingClientRect().width) return el; } return null; };
  const wordsOf = el => {
    const input = el.querySelector('input');
    if (input) return input.value || input.placeholder;
    const c = el.cloneNode(true); c.querySelectorAll('[data-piece="glyph"]').forEach(x => x.remove());
    return c.textContent.trim();
  };
  function flying(play, el, ctx) {
    const g = stillOf(el, ctx);
    // a press's disc and tint stay with the control that was pressed
    g.querySelectorAll('button').forEach(x => { x.style.boxShadow = 'none'; x.style.transform = 'none'; [...x.children].filter(c => c.style.position === 'absolute').forEach(c => c.remove()); });
    g.dataset.still = '';
    g.style.zIndex = String(ABOVE);
    ctx.base.appendChild(g);
    play.nodes.push(g);
    return g;
  }
  // under the drawing on its way: what lies behind it, so that a see-through fill stays solid over what it passes
  const painted = el => !/^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(el).backgroundColor);
  function backing(play, el, ctx) {
    const face = [el, ...el.querySelectorAll('*')].find(painted);
    let behind = el.parentElement; while (behind !== ctx.base && !painted(behind)) behind = behind.parentElement;
    const u = document.createElement('div'), r = rectIn(el, ctx.base);
    u.dataset.still = '';
    u.style.cssText = 'position:absolute;pointer-events:none;z-index:' + ABOVE + ';left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.w + 'px;height:' + r.h + 'px';
    u.style.backgroundColor = getComputedStyle(behind).backgroundColor;
    u.style.borderRadius = getComputedStyle(face || el).borderRadius;
    ctx.base.appendChild(u);
    play.nodes.push(u);
    return u;
  }
  // (a piece asked for '@after' the change is lifted once that is drawn)
  function liftSized(play, step, ctx, late) {
    if (!late && [].concat(step.piece).every(r => r.endsWith('@after'))) return { step, sized: true, late: true };
    const src = firstOf(step.piece, ctx);
    if (!src) return null;
    const under = [src, ...src.querySelectorAll('*')].some(painted) ? backing(play, src, ctx) : document.createElement('div'), g = flying(play, src, ctx);
    return { step, sized: true, src, under, g, S: rectIn(src, ctx.base), words: wordsOf(src), show: hide(play, src) };
  }
  // the places from (0, 0) to (dx, dy) along a CornerPath, at each share of its length
  function cornered({ first, radius }, dx, dy) {
    const swap = first === 'y', [a, b] = swap ? [dy, dx] : [dx, dy], A = Math.abs(a), B = Math.abs(b), r = Math.min(radius, A, B), bend = Math.PI * r / 2, all = A + B - 2 * r + bend;
    return share => {
      const s = share * all, t = clamp(0, 1, (s - A + r) / (bend || 1)) * Math.PI / 2;
      const along = s < A - r ? s : A - r + r * Math.sin(t), across = s < A - r ? 0 : s > A - r + bend ? s - A + r - bend + r : r * (1 - Math.cos(t));
      const [p, q] = [along * Math.sign(a), across * Math.sign(b)];
      return swap ? [q, p] : [p, q];
    };
  }
  function flySized(play, flight, ctx) {
    if (flight.late) { flight = liftSized(play, flight.step, ctx, true); if (!flight) return; }
    const { step, src, under, g, S } = flight, to = firstOf(step.to, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    const T = to && rectIn(to, ctx.base), host = hostOf(step, ctx);
    const land = () => { under.remove(); if (T && time && joins(step, g, T, ctx, host)) return release(step, ctx); g.remove(); flight.show(); release(step, ctx); };
    if (!T || !time || (to === src && ['left', 'top', 'w', 'h'].every(k => same(S[k], T[k])))) return land();
    timed(step, time, ctx);
    const box = r => ({ left: r.left + 'px', top: r.top + 'px', width: r.w + 'px', height: r.h + 'px' });
    const o = { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: 'both' };
    // the same words in another size of letters: they grow or shrink as one drawing, from the start side
    const type = el => parseFloat(getComputedStyle(el).fontSize), k = wordsOf(to) === flight.words && ![src, to].some(el => el.querySelector('input,button,svg,img')) ? type(to) / type(src) : 1;
    const reads = wordsOf(to) !== flight.words && flying(play, to, ctx);
    const show = to === src || to === host ? null : hide(play, to);
    if (ctx.twins.has(src)) hide(play, ctx.twins.get(src));
    // (round a corner: sampled along the way, the size changing with it)
    const es = easing(step.clock.easing), at = step.path.first && cornered(step.path, T.left - S.left, T.top - S.top);
    const way = at && Array.from({ length: PATH_FRAMES + 1 }, (_, i) => { const e = es(i / PATH_FRAMES), [x, y] = at(e); return { e, x, y }; });
    const boxes = way ? way.map(({ e, x, y }) => box({ left: S.left + x, top: S.top + y, w: S.w + (T.w - S.w) * e, h: S.h + (T.h - S.h) * e })) : [box(S), box(T)];
    if (way) o.easing = 'linear';
    run(play, under, boxes, o);
    if (k !== 1) {
      Object.assign(g.style, { whiteSpace: 'nowrap', transformOrigin: '0 0' });
      const to = (x, y, e) => ({ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + (1 + (k - 1) * e) + ')' });
      run(play, g, way ? way.map(({ e, x, y }) => to(x, y, e)) : [to(0, 0, 0), to(T.left - S.left, T.top - S.top, 1)], o);
    } else run(play, g, boxes, o);
    if (reads) { run(play, g, [{ opacity: 1 }, { opacity: 0 }], o); run(play, reads, boxes.map((b, i) => ({ ...b, opacity: way ? way[i].e : i })), o); }
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    after(play, ctx, time.start + time.ms, () => { if (reads) reads.remove(); if (show && !joinOf(step)) show(); land(); });
  }

  // what lies on a travelling piece (its marks on a cover), as a copy without the piece's own drawing, for the flying picture
  // to carry; none: []
  function lyingOn(el, box, fades, ctx) {
    if (!el.firstElementChild) return [];
    const g = stillOf(el, ctx);
    Object.assign(g.style, { background: 'none', boxShadow: 'none', visibility: 'visible' });
    g.dataset.still = '';
    return [{ el: g, w: box.w, h: box.h, fades }];
  }
  // a travel's end: it goes, or joins a piece (what is at its place then stays unseen until the play is over, as it is what stands there)
  const joinOf = step => step.end && step.end.join ? step.end : null;
  const hostOf = (step, ctx) => joinOf(step) && one(step.end.join, ctx);   // (asked before it lands: a piece that is hidden is not found)
  // el, at T in the frame, becomes a child of the piece it joins, under another's part: true if that is there
  function joins(step, el, T, ctx, host = hostOf(step, ctx)) {
    const below = host && step.end.under && one(step.end.under, ctx);
    if (!host) return false;
    const H = rectIn(host, ctx.base);
    el.getAnimations().forEach(a => a.cancel());
    Object.assign(el.style, { left: T.left - H.left + 'px', top: T.top - H.top + 'px', width: T.w + 'px', height: T.h + 'px', zIndex: below ? '0' : String(ABOVE) });
    if (below) below.parentElement.insertBefore(el, below); else host.appendChild(el);
    return true;
  }
  const timed = (step, time, ctx) => { if (step.id) ctx.steps.set(step.id, { start: time.start, ms: time.ms }); };
  // what was kept until it landed goes in the same moment
  const release = (step, ctx) => (ctx.landed.get(step.id) || []).forEach(fn => fn());
  // what else changes on the way of a straight one: el fades, inner turns
  function onTheWay(play, step, el, inner, time) {
    Object.entries(step.props || {}).forEach(([prop, t]) => {
      if (prop === 'size' || prop === 'color') return;
      if (prop !== 'opacity' && prop !== 'rotate') wrong('a straight travel changing ' + prop);
      const x = prop === 'opacity' ? el : inner, name = CSS[prop].name, frames = t.keys ? t.keys.map(k => ({ offset: k.at, [name]: CSS[prop].of(k.value) })) : [{ [name]: CSS[prop].of(t.from ?? (prop === 'opacity' ? 1 : 0)) }, { [name]: CSS[prop].of(t.to ?? (prop === 'opacity' ? 1 : 0)) }];
      run(play, x, frames, { duration: time.ms, delay: time.start, easing: t.easing || step.clock.easing, fill: 'both' });
    });
  }
  // the first of these pieces that is drawn and not faded away
  const seenOf = (refs, ctx) => { for (const r of [].concat(refs)) { const el = one(r, ctx); if (el && el.getBoundingClientRect().width && el.checkVisibility({ opacityProperty: true })) return el; } return null; };
  function lift(play, step, ctx) {
    if (step.props && step.props.size) return liftSized(play, step, ctx);
    if (step.path.first) wrong('a travel round a corner without props size');
    if (step.from !== 'visible' && !joinOf(step) && !(typeof step.to === 'object' && !Array.isArray(step.to))) return { step, whole: true };
    const src = step.from === 'visible' ? seenOf(step.piece, ctx) : one(step.piece, ctx);
    if (!src || !src.getBoundingClientRect().width) return null;
    const S = boxWithCorners(src, ctx), cs = step.from === 'visible' ? hiddenOf(src, step.cutBy || [], ctx) : { top: 0, bottom: 0 }, bg = src.style.background || getComputedStyle(src).background;
    const flight = { step, src, S, cs, bg, copy: cutCopy(ctx.base, bg, S, S, cs.top, cs.top, cs.bottom, cs.bottom, lyingOn(src, S, null, ctx)), show: hide(play, src) };
    play.nodes.push(flight.copy.root);
    return flight;
  }
  // from the whole piece: the piece itself goes there
  function carry(play, step, ctx) {
    const src = one(step.piece, ctx), to = one(step.to, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!src || !to || !time || !shown(to) || !src.getBoundingClientRect().width) return;
    const S = rectIn(src, ctx.base), T = rectIn(to, ctx.base), color = !!(step.props && step.props.color);
    const was = src.style.transformOrigin;
    src.style.transformOrigin = '0 0';
    play.undo.push(() => { src.style.transformOrigin = was; });
    const frames = [{ transform: 'none' }, { transform: 'translate(' + (T.left - S.left) + 'px,' + (T.top - S.top) + 'px) scale(' + T.w / S.w + ',' + T.h / S.h + ')' }];
    if (color) frames.forEach((f, i) => { f.color = getComputedStyle(i ? to : src).color; });
    hide(play, to);
    timed(step, time, ctx);
    run(play, src, frames, { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: 'both' });
    onTheWay(play, step, src, src, time);
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    after(play, ctx, time.start + time.ms, () => release(step, ctx));
  }
  function fly(play, flight, ctx) {
    if (flight.sized) return flySized(play, flight, ctx);
    if (flight.whole) return carry(play, flight.step, ctx);
    const { step, src, S, cs, bg } = flight, by = typeof step.to === 'object' && !Array.isArray(step.to) ? step.to : null;   // by: to a place beside or on a piece, which stays as it is
    const host = hostOf(step, ctx), place = by && placeOf(by, by.rect && boxOf(by.rect, ctx) || S, ctx), to = by ? null : Array.isArray(step.to) ? seenOf(step.to, ctx) : firstOf(step.to, ctx);
    const time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    const land = () => {
      const T = flight.T, art = flight.copy.root;
      if (T && host) {   // (the copy's own box is the frame's corner)
        const H = rectIn(host, ctx.base), below = step.end.under && one(step.end.under, ctx);
        Object.assign(art.style, { left: -H.left + 'px', top: -H.top + 'px', zIndex: below ? '0' : String(ABOVE) });
        if (below) below.parentElement.insertBefore(art, below); else host.appendChild(art);
      } else { art.remove(); flight.show(); if (flight.shown) flight.shown(); }
      release(step, ctx);
    };
    if (!time || (by ? !place : !to || to === src || !to.getBoundingClientRect().width)) return land();
    timed(step, time, ctx);
    const on = by && by.rect ? one(by.rect, ctx) : to, ct = by || step.from !== 'visible' ? { top: 0, bottom: 0 } : hiddenOf(to, step.cutBy || [], ctx);
    const T = flight.T = on ? boxWithCorners(on, ctx) : { ...S };
    if (by) Object.assign(T, { left: ctx.rtl ? ctx.width - place.left - T.w : place.left, top: place.top });
    if (!by && to !== host) flight.shown = hide(play, to);
    if (ctx.twins.has(src)) hide(play, ctx.twins.get(src));
    flight.copy.root.remove();
    flight.copy = cutCopy(ctx.base, bg, S, T, cs.top, ct.top, cs.bottom, ct.bottom, [...lyingOn(src, S, 'out', ctx), ...(to ? lyingOn(to, T, 'in', ctx) : [])]);
    play.nodes.push(flight.copy.root);
    flight.copy.run(time.ms, step.clock.easing, easing(step.clock.easing), time.start);
    play.anims.push(...flight.copy.anims);
    onTheWay(play, step, flight.copy.root, flight.copy.root.firstElementChild.querySelector(':scope > div:last-child'), time);
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    after(play, ctx, time.start + time.ms, land);
  }

  const solid = el => { const c = getComputedStyle(el).backgroundColor; return c !== 'transparent' && !/^rgba\(|\/ /.test(c); };
  // (its own background: a shorthand with a style variable in it reads back only whole)
  const hasPicture = el => (el.style.backgroundImage || el.style.background) !== '' && getComputedStyle(el).backgroundImage !== 'none';
  // the picture of what a row without one is about: that of the page it is on; else the one shown where it lands
  function pictureOf(el, step, ctx) {
    for (let p = el; p; p = p === ctx.base ? null : p.parentElement) {
      const image = [...p.querySelectorAll('[data-piece="detailHeader"] [data-piece="image"]')].filter(x => !x.closest('[data-still]') && hasPicture(x)).pop();
      if (image) return image.style.background;
    }
    const at = typeof step.to === 'string' && one(step.to, ctx);
    return at && at.style.background || 'none';
  }

  // ── travel by a fall: a copy of the piece is taken to above another piece or measure, and falls onto it
  function travel(play, step, ctx) {
    const src = firstOf(step.piece, ctx), fall = step.path;
    if (!fall || fall.minFall === undefined) wrong('the travel path ' + JSON.stringify(fall));
    if (!src || !src.getBoundingClientRect().width) return;
    const A = ctx.box(src), cs = getComputedStyle(src), props = step.props || {};
    Object.keys(props).forEach(k => { if (!['scale', 'shadow', 'opacity', 'radius', 'rotate', 'background', 'color'].includes(k)) wrong('a fall changing ' + k); });
    // the size and corners it takes: those of scale.to's piece, else of the destination piece
    const like = props.scale && props.scale.to ? props.scale.to.rect : typeof step.to === 'string' ? step.to : step.to.rect;
    const likeEl = like && one(like, ctx);
    if (like && !likeEl) return;
    const size = likeEl ? ctx.box(likeEl) : A;
    let land = placeOf(step.to, size, ctx);
    if (!land) return;
    land = { ...land, w: size.w, h: size.h };
    const radiusOf = (s, box) => { const v = s.borderTopLeftRadius, n = parseFloat(v) || 0; return Math.min(v.endsWith('%') ? n / 100 * Math.min(box.w, box.h) : n, Math.min(box.w, box.h) / 2); };
    const r0 = radiusOf(cs, A), r1 = radiusOf(getComputedStyle(likeEl || src), size), radius = likeEl ? getComputedStyle(likeEl).borderRadius : cs.borderRadius;
    const cuts = step.from === 'visible' ? (step.cutBy || []).map(r => boxOf(r, ctx)).filter(Boolean) : [];
    // two moves, the copy's centre on them: in a straight line to right above its place, as high as the original's top but at
    // least minFall above the place (this takes over ms, eased by the clock); then straight down. The fall picks up speed evenly
    // for speedUpMs, then keeps it (speed, px per ms): how fast it is at a moment of the fall does not depend on how far it falls.
    const C0 = { x: A.left + A.w / 2, y: A.top + A.h / 2 }, CT = { x: land.left + land.w / 2, y: land.top + land.h / 2 };
    const top = { x: CT.x, y: Math.min(A.top, land.top - fall.minFall) + land.h / 2 }, high = CT.y - top.y, upTo = fall.speed * fall.speedUpMs / 2;
    const fallMs = high <= upTo ? Math.sqrt(2 * high * fall.speedUpMs / fall.speed) : fall.speedUpMs + (high - upTo) / fall.speed;
    const fallen = t => t <= fall.speedUpMs ? fall.speed * t * t / (2 * fall.speedUpMs) : upTo + fall.speed * (t - fall.speedUpMs);
    // (a length of its own: the same way, faster or slower throughout)
    const total = fall.over + fallMs, time = timeOf(step.clock, ctx, (step.clock.ms === 'path' ? total : step.clock.ms) * ctx.slow);
    if (!time) return;
    const eased = easing(step.clock.easing), mix = (a, b, e) => a + (b - a) * e;
    const uA = fall.over / total;   // the share of its time at which it starts to fall
    const on = u => { if (u >= uA) return { x: CT.x, y: top.y + Math.min(high, fallen((u - uA) * total)) }; const e = eased(u / uA); return { x: mix(C0.x, top.x, e), y: mix(C0.y, top.y, e) }; };
    // it takes its new size by shrinkBy (the fall), eased on its own, and is cut by cutBy's pieces until it falls
    const pt = step.shrinkBy && step.shrinkBy.point, by = !step.shrinkBy || pt === 'end' || pt === 'landed' ? 1 : step.shrinkBy.step !== step.id ? (t => t ? clamp(0, 1, (t.start - time.start) / time.ms) : 1)(timeOf({ at: step.shrinkBy }, ctx, 0)) : pt === 'falls' ? uA : pt === 'start' ? 0 : pt;
    const shrink = easing(props.scale && props.scale.easing || 'linear');
    const left = (x, w) => ctx.rtl ? ctx.width - x - w : x;
    const frames = [];
    for (let i = 0; i <= PATH_FRAMES; i++) {
      const u = i / PATH_FRAMES, e = by > 0 ? shrink(Math.min(1, u / by)) : 1, w = mix(A.w, land.w, e), h = mix(A.h, land.h, e), c = on(u);
      const x = c.x - w / 2, y = c.y - h / 2, cut = u < uA ? Math.max(0, ...cuts.map(P => Math.min(h, y + h - P.top))) : 0;
      frames.push({ offset: u, left: left(x, w) + 'px', top: y + 'px', width: w + 'px', height: h + 'px', borderRadius: mix(r0, r1, e) + 'px', clipPath: 'inset(0px 0px ' + cut.toFixed(1) + 'px 0px)' });
    }
    const el = document.createElement('div'), shadow = props.shadow;
    el.style.cssText = 'position:absolute;z-index:' + ABOVE + ';pointer-events:none;left:' + left(A.left, A.w) + 'px;top:' + A.top + 'px;width:' + A.w + 'px;height:' + A.h + 'px;border-radius:' + r0 + 'px;background:' + (src.style.background || cs.background) + ';box-shadow:' + (shadow ? CSS.shadow.of(shadow.to, ctx) : 'none') + ';will-change:transform';
    const o = { duration: time.ms, delay: time.start, easing: 'linear', fill: 'both' };
    // a piece that isn't a picture (a row of words) becomes one on its way: its own drawing, laid out as it is and never scaled, is
    // cut to the shrinking box and fades out, and the picture of what it is about comes in. Both are done when it starts to fall
    if (!hasPicture(src)) {
      const words = stillOf(src, ctx), pic = document.createElement('div'), picture = pictureOf(src, step, ctx);
      let behind = src.parentElement; while (behind !== ctx.base && !solid(behind)) behind = behind.parentElement;   // (a row's own tint is on its drawing)
      Object.assign(el.style, { background: getComputedStyle(behind).backgroundColor, overflow: 'hidden' });
      words.dataset.still = '';
      Object.assign(words.style, { left: '0', right: 'auto', top: 'calc(50% - ' + A.h / 2 + 'px)', boxShadow: 'none', zIndex: 'auto' });
      pic.style.cssText = 'position:absolute;inset:0;background:' + picture;
      el.append(words, pic);
      run(play, words, [{ opacity: 1 }, { opacity: 0, offset: uA * 0.7 }, { opacity: 0 }], o);
      run(play, pic, [{ opacity: 0 }, { opacity: 0, offset: uA * 0.3 }, { opacity: 1, offset: uA }, { opacity: 1 }], o);
    }
    // what lies on it goes with it, sized as it is, and is gone by the time it falls
    else lyingOn(src, A, 'out', ctx).forEach(x => {
      Object.assign(x.el.style, { left: '0', top: '0', transformOrigin: '0 0', zIndex: 'auto' });
      el.appendChild(x.el);
      run(play, x.el, frames.map(f => ({ offset: f.offset, transform: 'scale(' + parseFloat(f.width) / A.w + ',' + parseFloat(f.height) / A.h + ')' })), o);
      marksOf(x.el).forEach(m => run(play, m, [{ opacity: 1 }, { opacity: 0, offset: Math.min(1, uA) }, { opacity: 0 }], o));
      after(play, ctx, time.start + time.ms, () => x.el.remove());
    });
    ctx.base.appendChild(el);
    play.nodes.push(el);
    ctx.copies.set(step.id, { el, land });
    const flight = run(play, el, frames, { duration: time.ms, delay: time.start, easing: 'linear', fill: 'forwards' });
    // its shadow and opacity change over the whole way, each eased on its own
    const over = (track, name, of) => track && track.from !== undefined && track.from !== track.to && run(play, el, [{ [name]: of(track.from) }, { [name]: of(track.to) }], { duration: time.ms, delay: time.start, easing: track.easing || 'linear', fill: 'both' });
    over(shadow, 'boxShadow', v => CSS.shadow.of(v, ctx));
    if (props.opacity) { over(props.opacity, 'opacity', v => v); el.style.opacity = props.opacity.to; }
    ['radius', 'rotate', 'background', 'color'].filter(k => props[k]).forEach(k => over({ ...props[k], from: props[k].from ?? cssFor(k).rest(src, ctx) }, cssFor(k).name, v => typeof v === 'number' && k === 'radius' ? px(v) : cssFor(k).of(v, ctx)));
    ctx.steps.set(step.id, { start: time.start, ms: time.ms, falls: uA });
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    // landing: it becomes part of the piece it joins (rides its motion), painted under `under`
    const freed = () => release(step, ctx);
    if (!joinOf(step)) return after(play, ctx, time.start + time.ms, () => { el.remove(); freed(); });
    const host = one(step.end.join, ctx), below = step.end.under && one(step.end.under, ctx), H = host && ctx.box(host);
    if (!host) return after(play, ctx, time.start + time.ms, freed);
    after(play, ctx, time.start + time.ms, () => {
      el.style.willChange = '';   // (from here it rounds to pixels with what it joins)
      flight.cancel();
      Object.assign(el.style, { left: '', insetInlineStart: land.left - H.left + 'px', top: land.top - H.top + 'px', width: land.w + 'px', height: land.h + 'px', borderRadius: radius, zIndex: below ? '0' : String(ABOVE) });
      if (below) below.parentElement.insertBefore(el, below); else host.appendChild(el);
      freed();
    });
  }

  // ── reveal: the piece is shown on one side of an edge that another piece's tween moves; shade: cast by that edge onto what is
  // still shown. Built with transforms only (an overflow-hidden window moving with the edge, the piece moving back inside it), so
  // it stays in step with the composited move it follows.
  function reveal(play, step, ctx) {
    if (step.shape.circle) return circle(play, step, ctx);
    if (step.shape.fromRect) return rects(play, step, ctx);
    const sh = step.shape.followEdge ? step.shape : wrong('a reveal by ' + Object.keys(step.shape).join());
    const copy = ctx.copies.get(step.piece), edge = one(sh.followEdge.edge, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    const T0 = edge && (ctx.tracks.get(edge) || {}).translateX, across = /^(start|end)$/.test(sh.followEdge.side);
    if (!copy || !T0 || T0.keys || !across || sh.keep !== 'after' || step.reverse || !time || Math.abs(T0.start - time.start) > 0.5 || T0.ms !== time.ms || T0.easing !== step.clock.easing) return byEdge(play, step, ctx, edge, time);
    if (!copy || !edge || !time) return;
    const t = T0, B = ctx.box(edge), size = copy.land.w, over = sh.overshoot || 0, side = sh.followEdge.side;
    // how much of the piece is cut at progress p: the edge's place past the piece's start, `over` further by the time it stops
    const c0 = B.left + (side === 'end' ? B.w : 0) + t.from - copy.land.left, slope = (t.to - t.from + over) || 1;
    const cut = p => clamp(0, size + over, c0 + slope * p);
    // its shade comes in with the edge, from `width` before the piece
    const w = sh.shade ? sh.shade.width : 0, shaded = p => clamp(0, size + over + w, c0 + slope * p + w);
    const at = [...new Set([0, 1, -(c0 + w) / slope, -c0 / slope, (size + over - c0) / slope].filter(o => o >= 0 && o <= 1))].sort((a, b) => a - b);
    // made once the reveal starts, on the edge's own start time: not a frame behind the move it follows
    const move = (el, x) => {
      const a = run(play, el, at.map(o => ({ offset: o, transform: 'translateX(' + (ctx.s * x(o)).toFixed(2) + 'px)' })), { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: 'forwards' });
      a.startTime = t.animation.startTime;
    };
    ctx.end = Math.max(ctx.end, time.start + time.ms);
    after(play, ctx, time.start, () => {
      const el = copy.el, win = document.createElement('div'), shade = document.createElement('div');
      win.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;will-change:transform;z-index:' + el.style.zIndex + ';width:' + el.style.width + ';height:' + el.style.height;
      Object.assign(win.style, { insetInlineStart: el.style.insetInlineStart, top: el.style.top });
      el.parentElement.insertBefore(win, el);
      win.appendChild(el);
      play.nodes.push(win);
      Object.assign(el.style, { insetInlineStart: '0px', top: '0px', overflow: 'hidden', transform: 'none' });
      if (sh.shade) {
        shade.style.cssText = 'position:absolute;top:0;bottom:0;inset-inline-start:' + -w + 'px;width:' + w + 'px;pointer-events:none;background:linear-gradient(to ' + (ctx.rtl ? 'left' : 'right') + ', ' + sh.shade.color + ', transparent)';
        el.appendChild(shade);
        move(shade, shaded);
      }
      move(win, cut);
      move(el, p => -cut(p));
    });
  }

  // any other piece, side or clock: cut by clip-path, sampled along the edge's own move. keep: the side of the edge that is shown
  // ('after': past it, toward the end or the bottom). reverse: played the other way round. Shade: a strip on what is shown
  function byEdge(play, step, ctx, edge, time) {
    const copy = ctx.copies.get(step.piece), el = copy ? copy.el : one(step.piece, ctx), sh = step.shape, side = sh.followEdge.side, across = side === 'start' || side === 'end';
    if (!el || !edge || !time) return;
    const B = ctx.box(edge), P = copy ? copy.land : ctx.box(el), k = across ? 'left' : 'top', z = across ? 'w' : 'h', prop = across ? 'translateX' : 'translateY';
    const t = (ctx.tracks.get(edge) || {})[prop], es = easing(t && t.easing), own = easing(step.clock.easing), rest = t ? CSS[prop].rest(edge, ctx) : 0;
    const moved = ms => {   // how far the edge's piece is from its rest at that moment of the play
      if (!t) return 0;
      const e = es(clamp(0, 1, (ms - t.start) / (t.ms || 1)));
      if (!t.keys) return t.from + (t.to - t.from) * e - rest;
      const n = Math.max(1, t.keys.findIndex(f => f.offset >= e)), [f, g] = [t.keys[n - 1], t.keys[n]];
      return f.value + (g.value - f.value) * (e - f.offset) / (g.offset - f.offset || 1) - rest;
    };
    const way = t && Math.sign(moved(t.start + t.ms) - moved(t.start)) || 1, at0 = B[k] + (side === 'end' || side === 'bottom' ? B[z] : 0) - P[k];
    const N = 40, shown = sh.keep === 'before' ? 'before' : 'after', w = sh.shade ? sh.shade.width : 0;
    const spot = u => { const v = step.reverse ? 1 - u : u; return at0 + moved(time.start + v * time.ms) + way * (sh.overshoot || 0) * own(v); };
    const cut = u => { const c = clamp(0, P[z], spot(u)), a = shown === 'after' ? c : 0, b = shown === 'after' ? 0 : P[z] - c; return across ? 'inset(0px ' + (ctx.rtl ? a : b) + 'px 0px ' + (ctx.rtl ? b : a) + 'px)' : 'inset(' + a + 'px 0px ' + b + 'px 0px)'; };
    const over = Array.from({ length: N + 1 }, (_, i) => i / N), o = { duration: time.ms, delay: time.start, easing: 'linear', fill: 'both' };
    run(play, el, over.map(u => ({ offset: u, clipPath: cut(u) })), o);
    if (w) {
      const box = document.createElement('div'), strip = document.createElement('div'), left = ctx.rtl ? ctx.width - P.left - P.w : P.left;
      const to = across ? (shown === 'after') !== ctx.rtl ? 'right' : 'left' : shown === 'after' ? 'bottom' : 'top';
      box.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;z-index:' + ABOVE + ';left:' + left + 'px;top:' + P.top + 'px;width:' + P.w + 'px;height:' + P.h + 'px';
      strip.style.cssText = 'position:absolute;' + (across ? 'top:0;bottom:0;inset-inline-start:0;width:' : 'left:0;right:0;top:0;height:') + w + 'px;background:linear-gradient(to ' + to + ', ' + sh.shade.color + ', transparent)';
      box.dataset.still = ''; box.style.direction = ctx.rtl ? 'rtl' : 'ltr'; box.appendChild(strip); ctx.base.appendChild(box); play.nodes.push(box);
      const x = u => spot(u) - (shown === 'after' ? 0 : w);
      run(play, strip, over.map(u => ({ offset: u, transform: across ? 'translateX(' + ctx.s * x(u) + 'px)' : 'translateY(' + x(u) + 'px)' })), o);
      after(play, ctx, time.start + time.ms, () => box.remove());
    }
    timed(step, time, ctx);
    ctx.end = Math.max(ctx.end, time.start + time.ms);
  }

  // the circle's radius now, while one is drawn
  const radiusNow = el => { const m = /^circle\(([\d.]+)px/.exec(getComputedStyle(el).clipPath); return m ? +m[1] : null; };
  function circle(play, step, ctx) {
    const el = one(step.piece, ctx), time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!el || !time) return;
    const at = rectIn(el, ctx.base), t = new DOMMatrixReadOnly(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
    const left = at.left - t.m41, top = at.top - t.m42, now = ctx.before.get(step.piece + ' circle');
    // a point of the shape, in the frame; null when its piece is not there
    const pointOf = p => {
      if (!p) return null;
      if (p.point) return ctx.press && { x: (ctx.rtl ? ctx.width - ctx.press.x : ctx.press.x) - left, y: ctx.press.y - top };
      if (!p.centreOn) wrong('a circle at ' + JSON.stringify(p));
      const b = p.centreOn === 'origin' ? ctx.originBox : boxOfPiece(p.centreOn, ctx);
      return b && { x: b.left + b.w / 2 - left, y: b.top + b.h / 2 - top };
    };
    let c = centres.get(el);
    if (!c || (!step.reverse && now === undefined)) c = pointOf(step.shape.circle) || pointOf(step.shape.else) || { x: 0, y: 0 };
    centres.set(el, c);
    timed(step, time, ctx);
    const far = Math.ceil(Math.hypot(Math.max(c.x, at.w - c.x), Math.max(c.y, at.h - c.y)));
    const shape = r => ({ clipPath: 'circle(' + r + 'px at ' + c.x + 'px ' + c.y + 'px)', transform: 'none' });
    run(play, el, [shape(now ?? (step.reverse ? far : 0)), shape(step.reverse ? 0 : far)], { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: 'both' });
    ctx.end = Math.max(ctx.end, time.start + time.ms);
  }
  function rects(play, step, ctx) {
    const el = one(step.piece, ctx), sh = step.shape, time = timeOf(step.clock, ctx, step.clock.ms * ctx.slow);
    if (!el || !time) return;
    if (sh.open && sh.open !== 'bottom') wrong('a rect open to the ' + sh.open);
    const P = rectIn(el, ctx.base);
    timed(step, time, ctx);
    // how far inside the piece the rect's sides are, and its corners
    const shape = ref => {
      const e = one(ref, ctx);
      if (!e) return { top: 0, right: 0, bottom: 0, left: 0, corners: ['0px', '0px', '0px', '0px'] };
      const r = rectIn(e, ctx.base), c = getComputedStyle(e), open = sh.open === 'bottom';
      return { top: Math.max(0, r.top - P.top), right: Math.max(0, P.left + P.w - r.left - r.w), bottom: open ? 0 : Math.max(0, P.top + P.h - r.top - r.h), left: Math.max(0, r.left - P.left),
        corners: [c.borderTopLeftRadius, c.borderTopRightRadius, open ? '0px' : c.borderBottomRightRadius, open ? '0px' : c.borderBottomLeftRadius] };
    };
    const band = sh.band === undefined ? null : sh.band;
    const clip = s => band === null ? 'inset(' + s.top + 'px ' + s.right + 'px ' + s.bottom + 'px ' + s.left + 'px round ' + s.corners.join(' ') + ')'
      : 'polygon(0px 0px, 100% 0px, 100% ' + band + 'px, 0px ' + band + 'px, 0px ' + s.top + 'px, 100% ' + s.top + 'px, 100% 100%, 0px 100%)';
    const ends = [shape(sh.fromRect), shape(sh.toRect)];
    if (step.reverse) ends.reverse();
    // what leaves is held at the end; what stays is then drawn as it rests
    run(play, el, ends.map(s => ({ clipPath: clip(s), visibility: 'visible' })), { duration: time.ms, delay: time.start, easing: step.clock.easing, fill: step.piece.endsWith('@before') ? 'both' : 'backwards' });
    ctx.end = Math.max(ctx.end, time.start + time.ms);
  }

  // a piece's box in the frame, as laid out (physical)
  const boxOfPiece = (ref, ctx) => { const el = one(ref, ctx); return el && rectIn(el, ctx.base); };

  const holds = (c, ctx) => {
    if (c.shown) return find(c.shown, ctx).slice(0, 1).some(shown);
    if (c.not) return !holds(c.not, ctx);
    if (c.all) return c.all.every(x => holds(x, ctx));
    if (c.event) { const e = ctx.event || {}, d = e.details || {}; return String(c.event in d ? d[c.event] : e[c.event]) === String(c.equals); }
    return condition ? condition(c) : wrong('the condition ' + JSON.stringify(c));
  };

  // ── swap: out → commit → in. Its two halves of one event run side by side and share one commit.
  const lookOf = el => { const c = getComputedStyle(el); return { opacity: c.opacity, transform: c.transform }; };
  // how far to the side (y: down) what comes in starts; what goes out ends as far on the other side
  const aside = (step, ctx) => step.axis ? (step.axis.axis === 'y' ? 1 : ctx.s) * (step.axis.distance || 0) * (step.axis.direction || 0) : 0;
  const slid = (step, d) => (step.axis && step.axis.axis === 'y' ? 'translateY(' : 'translateX(') + d + 'px)';
  // a still copy of a piece where it is, in its inherited ink and type (stands in while the page changes under it)
  function stillOf(el, ctx) {
    const r = rectIn(el, ctx.base), g = el.cloneNode(true), cs = getComputedStyle(el);
    [g, ...g.querySelectorAll('[data-piece]')].forEach(x => x.removeAttribute('data-piece'));
    g.style.removeProperty('inset-inline-start');
    Object.assign(g.style, { position: 'absolute', left: r.left + 'px', top: r.top + 'px', right: 'auto', bottom: 'auto', width: r.w + 'px', height: r.h + 'px', maxWidth: 'none', margin: '0', zIndex: String(ABOVE - 1), pointerEvents: 'none', transition: 'none',
      color: cs.color, fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStretch: cs.fontStretch, lineHeight: cs.lineHeight, direction: cs.direction, boxSizing: 'border-box' });
    g.inert = true;
    return g;
  }
  function copyInPlace(play, el, ctx) {
    const g = stillOf(el, ctx);
    ctx.base.appendChild(g);
    play.nodes.push(g);
    return g;
  }
  // ── keep: the component goes on looking as it did before the change until a point of another step, then shows what it is now, all
  // at once. Only the look is kept: under the still copy the component itself is there, unseen, so a press and a screen reader get
  // the new one. A step it waits for that did not run keeps nothing.
  function keep(play, step, ctx) {
    const g = ctx.stills.get(step.piece), el = one(step.piece, ctx);
    if (!g) return;
    const time = timeOf({ at: step.until }, ctx, 0);
    if (!time || !el) return g.remove();
    (play.kept = play.kept || []).push(el);
    // let go by the landing itself, not by a clock beside it: else the copy could land under the look still kept
    const unseen = run(play, el, [{ opacity: 0 }, { opacity: 0 }], { duration: time.start, fill: 'forwards' }), free = () => { unseen.cancel(); g.remove(); };
    if (step.until.point === 'landed') ctx.landed.set(step.until.step, [...(ctx.landed.get(step.until.step) || []), free]); else after(play, ctx, time.start, free);
    ctx.end = Math.max(ctx.end, time.start);
  }
  // the still copy left for a keep and for '<component>@before': where the piece is, over it, scrolled as it is; kept: piece names, so its
  // parts are found in it (and by nothing else: data-still)
  function keepStill(play, component, ctx) {
    const el = one(component, ctx);
    if (!el) return;
    // it goes into the box that places the piece, beside what holds the piece there, so that it outlasts the piece
    const box = el.offsetParent, g = el.cloneNode(true), r = rectIn(el, box);
    let held = el; while (held.parentElement !== box) held = held.parentElement;
    Object.assign(g.style, { position: 'absolute', inset: 'auto', left: r.left + 'px', top: r.top + 'px', width: r.w + 'px', height: r.h + 'px', margin: '0', pointerEvents: 'none', transition: 'none' });
    g.dataset.still = '';
    g.inert = true;
    if (component.includes('.')) [g, ...g.querySelectorAll('[data-piece]')].forEach(x => x.removeAttribute('data-piece'));   // a part's is inside its component: it is not that part
    box.insertBefore(g, held.nextSibling);
    const was = [el, ...el.querySelectorAll('*')], copies = [g, ...g.querySelectorAll('*')];
    was.forEach((x, i) => { ctx.twins.set(x, copies[i]); if (x.scrollTop) copies[i].scrollTop = x.scrollTop; if (x.scrollLeft) copies[i].scrollLeft = x.scrollLeft; });
    play.nodes.push(g);
    ctx.stills.set(component, g);
  }
  const contentOf = el => el.textContent.trim() + '|' + [...el.querySelectorAll('[aria-label]')].map(x => x.getAttribute('aria-label')).join('|');
  const drawnOf = (ref, ctx) => find(ref, ctx).filter(el => el.getClientRects().length);

  const finite = a => Number.isFinite(a.effect.getComputedTiming().endTime);   // (one that loops for ever ends with the play)
  // held at their start for a frame, so that drawing the change takes nothing from the way there
  function held(play, anims, then) {
    anims.forEach(a => a.pause());
    requestAnimationFrame(() => { if (plays.has(play)) { anims.forEach(a => a.play()); if (then) then(); } });
  }

  // a matching swap: what it compares, taken before the change, each piece left as a copy …
  function compared(play, step, ctx) {
    const olds = step.out.flatMap(ref => drawnOf(ref, ctx).map(el => ({ key: ref + '|' + contentOf(el), el, r: rectIn(el, ctx.base), copy: copyInPlace(play, el, ctx) })));
    return { olds, shows: olds.map(o => hide(play, o.el)) };
  }
  // … and after it: one found on both sides slides to its new place, the other old ones fade, and the new ones come in after them
  function pair(play, step, olds, ctx, OUT, comes) {
    const left = [...olds], news = [], ran = [];
    step.in.forEach(ref => drawnOf(ref, ctx).forEach(el => {
      const k = left.findIndex(o => o.key === ref + '|' + contentOf(el));
      if (k < 0) return news.push(el);
      const [o] = left.splice(k, 1), r = rectIn(el, ctx.base), x = o.r.left - r.left, y = o.r.top - r.top;
      o.copy.remove();
      if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) ran.push(run(play, el, [{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }], { duration: step.slide.ms * ctx.slow, easing: step.slide.easing }));
    }));
    left.forEach(o => ran.push(run(play, o.copy, [{ opacity: 0 }], { duration: OUT, easing: step.easingOut, fill: 'forwards' })));
    news.forEach(el => comes(el, left.length ? OUT : 0));
    return ran;
  }
  // a swap's enter: its pieces rise in one after another, up to how each is drawn (a header's title stays hidden while its details show)
  function rise(play, { enter: e }, ctx) {
    return e.pieces.flatMap(r => find(r, ctx)).map((el, k, all) => {
      const delay = ((e.clock.delay || 0) + (e.stagger.order === 'startFirst' ? k : all.length - 1 - k) * e.stagger.each) * ctx.slow, ms = e.clock.ms * ctx.slow;
      ctx.end = Math.max(ctx.end, delay + ms);
      return run(play, el, [{ offset: 0, opacity: 0, transform: 'translateY(' + e.distance + 'px)' }], { duration: ms, delay, easing: e.clock.easing, fill: 'backwards' });
    });
  }

  // moves: what runs beside the swaps once the change is drawn (returns nothing; its animations are held with what comes in)
  function swap(play, steps, ctx, moves, finished) {
    const parts = steps.map(step => {
      const ms = step.ms * ctx.slow, OUT = Math.round(ms * step.split);
      const els = step.match ? [] : step.out.flatMap(r => find(r, ctx));
      return { step, OUT, IN: ms - OUT, els, from: els.map(el => ctx.looks.get(el) || lookOf(el)) };
    });
    const outs = new Map();
    parts.forEach(({ step, OUT, els, from }) => els.forEach((el, k) => {
      const dx = aside(step, ctx), to = { opacity: 0, ...(dx ? { transform: slid(step, -dx) } : {}) };
      outs.set(el, run(play, el, [dx ? from[k] : { opacity: from[k].opacity }, to], { duration: OUT, easing: step.easingOut, fill: 'forwards' }));
    }));
    // what a matching swap compares, taken as the change is made
    const keep = () => parts.filter(p => p.step.match).forEach(p => Object.assign(p, compared(play, p.step, ctx)));
    let waited = 0;
    const bringIn = () => {
      if (!plays.has(play)) return;
      // wait only while nothing that comes in is drawn yet (a piece that isn't there at all, such as an app-bar page, is left out)
      const found = parts.map(p => p.step.in.flatMap(r => find(r, ctx)));
      if (!found.some(els => els.length) && waited++ < DRAW_WAIT) return requestAnimationFrame(bringIn);
      parts.forEach(p => (p.shows || []).forEach(show => show()));
      const before = play.anims.length;
      moves();
      const ins = play.anims.slice(before);
      const comeIn = ({ step, IN }, el, delay) => {
        const dx = aside(step, ctx), sc = step.scaleIn ?? 1, held = outs.get(el);
        if (held) held.cancel();
        ins.push(run(play, el, [{ offset: 0, opacity: 0, ...(dx || sc !== 1 ? { transform: slid(step, dx) + ' scale(' + sc + ')' } : {}) }], { duration: IN, delay, easing: step.easingIn, fill: 'backwards' }));
      };
      parts.forEach((part, i) => {
        const { step, OUT } = part;
        if (step.match) {
          ins.push(...pair(play, step, part.olds, ctx, OUT, (el, delay) => comeIn(part, el, delay)));
        } else found[i].forEach(el => comeIn(part, el, 0));
        if (step.enter) ins.push(...rise(play, step, ctx));
      });
      held(play, ins, () => Promise.allSettled(ins.filter(finite).map(a => a.finished)).then(() => { if (plays.has(play)) finished(); }));
    };
    after(play, ctx, Math.max(0, ...parts.map(p => p.OUT)), () => { keep(); whenDrawn(() => commit(play), bringIn); });
  }
  // a swap whose change is already made: what goes out (as it looked before) fades, then what comes in fades in
  function crossing(play, step, { olds: outs, shows = [] }, ctx) {
    const ms = step.ms * ctx.slow, OUT = Math.round(ms * step.split), sc = step.scaleIn ?? 1;
    const dx = aside(step, ctx), way = (x, k) => [x && slid(step, x), k !== 1 && 'scale(' + k + ')'].filter(Boolean).join(' ');
    const comes = (el, delay) => run(play, el, [{ offset: 0, opacity: 0, ...(dx || sc !== 1 ? { transform: way(dx, sc) } : {}) }], { duration: ms - OUT, delay, easing: step.easingIn, fill: 'backwards' });
    if (step.enter) rise(play, step, ctx);
    if (step.match) {
      shows.forEach(show => show());
      pair(play, step, outs, ctx, OUT, comes);
      ctx.end = Math.max(ctx.end, ms, step.slide.ms * ctx.slow);
      return;
    }
    outs.forEach(({ el, from }) => run(play, el, [{ opacity: from.opacity }, { opacity: 0, ...(dx ? { transform: way(-dx, 1) } : {}) }], { duration: OUT, easing: step.easingOut, fill: 'forwards' }));
    step.in.flatMap(r => find(r, ctx)).forEach(el => comes(el, OUT));
    ctx.end = Math.max(ctx.end, ms);
  }

  // measures are taken at rest: a component's own motion that the change set off (the place of the mini player's art opening) is put
  // at its end while they are, then goes on from where it was
  function atRest(play, fn) {
    const going = [...play.roots].flatMap(el => el.getAnimations({ subtree: true })).filter(a => !play.anims.includes(a) && Number.isFinite(a.effect.getComputedTiming().endTime)).map(a => [a, a.currentTime]);
    going.forEach(([a]) => { a.currentTime = a.effect.getComputedTiming().endTime; });
    try { fn(); } finally { going.forEach(([a, t]) => { a.currentTime = t; }); }
  }

  // the components steps move
  const componentsOf = steps => steps.flatMap(piecesOf).map(r => r.split(/[.[@]/)[0]).filter(n => components()[n]);
  // while a play's change is being made, what it sends about the components it moves is that play's
  let moving = [];
  const making = (steps, fn) => { const was = moving; moving = [...was, ...componentsOf(steps)]; try { fn(); } finally { moving = was; } };
  // makes the change, then goes on as soon as the app says it has drawn (drawn()), before that is painted; a change that
  // draws nothing: after a wait
  const waiting = new Set();
  function whenDrawn(change, then) {
    let went = false, frames = 0;
    const go = () => { if (went) return; went = true; waiting.delete(go); then(); };
    waiting.add(go);
    change();
    const tick = () => { if (!went) (frames++ < DRAW_WAIT ? requestAnimationFrame(tick) : go()); };
    requestAnimationFrame(tick);
  }
  // once everything this render set off is drawn too (a size a component reports draws it again, before the paint)
  const drawn = () => { if (waiting.size) { const now = [...waiting]; queueMicrotask(() => now.forEach(go => go())); } };
  const commit = play => { const fn = play.commit; play.commit = null; if (fn) making(play.steps, fn); };

  function stop(play) {
    plays.delete(play);
    play.anims.forEach(a => a.cancel());
    play.nodes.forEach(n => n.remove());
    play.undo.forEach(f => f());
    if (play.done) play.done();
  }

  // ── a change to the overlays: tweens on what it brings in or takes away. Called before the change is drawn.
  function overlays(steps, { base, event, commit, done }) {
    const ctx = { base, slow: slow(), copies: new Map(), stills: new Map(), rtl: getComputedStyle(base).direction === 'rtl', width: base.offsetWidth }, comes = event.to > event.from;
    ctx.s = ctx.rtl ? -1 : 1;
    ctx.box = el => { const r = rectIn(el, base); return ctx.rtl ? { ...r, left: ctx.width - r.left - r.w } : r; };
    const all = step => [...base.querySelectorAll('[data-piece="' + step.piece + '"]')];
    const before = steps.map(step => all(step).map(el => ({ el, copy: comes ? null : stillOf(el, ctx), opacity: getComputedStyle(el).opacity })));
    const p = { roots: new Set(), anims: [], nodes: [], undo: [], field: event.changed, done, commit: null };
    plays.add(p);
    // as the page changes, before it is painted: a frame later would show what comes in at full strength
    const watch = new MutationObserver(() => draw());
    const draw = () => {
      if (!plays.has(p)) return watch.disconnect();
      const found = steps.map((step, i) => comes ? all(step).filter(el => !before[i].some(b => b.el === el)) : before[i].filter(b => !b.el.isConnected));
      if (!found.some(els => els.length)) return;
      watch.disconnect();
      found.forEach((els, i) => els.forEach(x => {
        const el = comes ? x : x.copy;
        if (!comes) { el.style.opacity = x.opacity; base.appendChild(el); p.nodes.push(el); }
        const { props, clock } = steps[i];
        Object.entries(props).forEach(([prop, t]) => {
          const css = cssFor(prop), key = (offset, v) => ({ offset, ...(v === undefined ? {} : { [css.name]: css.of(value(v, ctx, { el, prop }), ctx, el) }) });
          run(p, el, t.keys ? t.keys.map(x => key(x.at, x.value)) : [key(0, t.from), key(1, t.to)], { duration: clock.ms * ctx.slow, delay: (clock.delay || 0) * ctx.slow, easing: clock.easing, fill: 'both' });
        });
      }));
      Promise.allSettled(p.anims.map(a => a.finished)).then(() => { if (plays.has(p)) stop(p); });
    };
    watch.observe(base, { childList: true, subtree: true });
    if (commit) making(steps, commit);
    // nothing to fade (the same element keeps being drawn): the play ends
    let waited = 0;
    const wait = () => { if (!plays.has(p) || p.anims.length) return; if (waited++ < DRAW_WAIT) return requestAnimationFrame(wait); watch.disconnect(); stop(p); };
    requestAnimationFrame(wait);
  }

  const piecesOf = s => [...[].concat(s.piece || []), ...(s.cutBy || []), ...(s.end && s.end.join ? [s.end.join] : []), ...[].concat(s.do === 'travel' && s.props && s.props.size ? s.to : []), ...(s.out || []), ...(s.in || [])].filter(Boolean);
  // steps: of one event · event: that event (a page stack's: which way it goes, and the item a page was opened from) · base: the
  // app frame · origin: the control the user activated (may be null) · commit: makes the state change, for a swap that commits
  // midway (without one it is made right away) · done: called once, when the play is over or cut short. Call it before the change
  // is drawn: what the pieces show now is kept for `from: 'previous'`; the motion starts once the change is drawn.
  function play(steps, { base, origin, commit: change, event, done }) {
    // where the control is now: the change may take it away
    const originBox = origin && origin.isConnected ? rectIn(origin, base) : null;
    if (!change) {
      if (steps.some(s => s.do === 'swap')) return;
      // nor a move of what left: it is gone already
      if (steps.some(s => piecesOf(s).some(r => r.endsWith('@before')))) return;
      steps = steps.filter(s => !componentsOf([s]).some(n => moving.includes(n)));
    }
    checkSteps(steps);
    if (event && event.changed === 'app.overlays') {
      if (steps.some(s => s.do !== 'tween' || s.props.scroll)) wrong('anything but tweens on the overlays');
      return overlays(steps, { base, event, commit: change, done });
    }
    const swaps = steps.filter(s => s.do === 'swap'), keeps = steps.filter(s => s.do === 'keep'), moves = steps.filter(s => s.do !== 'swap' && s.do !== 'keep'), field = event && event.changed;
    // a change made at once, under the motion; else a swap makes it midway
    const midway = swaps.some(s => s.commit), under = !midway && (swaps.length > 0 || keeps.length > 0 || steps.some(s => s.do === 'travel' && s.path === 'straight' && s.from === 'visible'));
    // (one that commits makes the change for them all: the others then wait for it too)
    if (!steps.length) { if (change) change(); return; }
    const W = base.offsetWidth, ends = endsOf(base, origin, event), ctx = { base, origin, originBox, id: event && event.id, width: W, copies: new Map(), landed: new Map(), later: [], event, stills: new Map(), twins: new Map(), steps: new Map(), tracks: new Map(), before: new Map(), looks: new Map(), source: ends.source, target: ends.target, slow: slow(), end: 0 };
    // the reading direction of what the steps move: distances along x count from its start side
    const readingOf = () => { ctx.rtl = getComputedStyle(componentsOf(steps).map(n => rootOf(base, n)).find(Boolean) || base).direction === 'rtl'; ctx.s = ctx.rtl ? -1 : 1; };
    ctx.box = el => { const r = rectIn(el, base); return ctx.rtl ? { ...r, left: W - r.left - r.w } : r; };
    // the press that sent it, from the start side; sent by a key or by no control: the control's middle
    const pt = pressed && originBox && (r => pressed.x >= r.left && pressed.x <= r.right && pressed.y >= r.top && pressed.y <= r.bottom)(origin.getBoundingClientRect()) ? (b => ({ x: (pressed.x - b.left) * W / (b.width || 1), y: (pressed.y - b.top) * W / (b.width || 1) }))(base.getBoundingClientRect())
      : originBox && { x: originBox.left + originBox.w / 2, y: originBox.top + originBox.h / 2 };
    ctx.press = pt && { x: getComputedStyle(base).direction === 'rtl' ? W - pt.x : pt.x, y: pt.y };
    // where the pieces that move from there are now
    const keepBefore = () => moves.forEach(st => {
      if (st.do === 'reveal' && st.shape.circle) { const el = one(st.piece, ctx), r = el && radiusNow(el); if (r !== null) ctx.before.set(st.piece + ' circle', r); return; }
      if (st.do === 'tween') Object.entries(st.props).forEach(([prop, t]) => {
        if (!fromBefore(t) || steps.some(o => o.id === st.piece)) return;   // a step's copy is not there before
        const els = find(st.piece, ctx, movesOnly(st));
        ctx.before.set(st.piece + ' ' + prop, els.map(el => cssFor(prop).rest(el, ctx)));
      });
    });
    readingOf();
    if (!midway) keepBefore();
    // ends the earlier plays on what these steps move (so that everything is measured at rest) and begins this one
    const begin = () => {
      // the components the steps move
      const roots = new Set(componentsOf(steps).map(n => ofEvent(rootsOf(base, n), ctx.id)[0]).filter(Boolean));
      const earlier = [...plays].filter(p => [...p.roots].some(r => roots.has(r) || !r.isConnected) || (p.kept || []).some(el => [...roots].some(r => r.contains(el))));   // (nor is a look kept in what now moves)
      readingOf();
      // how the pieces that swap look now, kept before an earlier play lets them go
      swaps.filter(s => !s.match).forEach(s => s.out.filter(r => !r.endsWith('@before')).flatMap(r => find(r, ctx)).forEach(el => ctx.looks.set(el, lookOf(el))));
      // a page stack's changes build on each other: none is ever dropped
      earlier.forEach(p => { if (p.field !== field || /\.stack$/.test(field)) commit(p); stop(p); });
      const p = { steps, roots, anims: [], nodes: [], undo: [], field, done, commit: midway ? change : null };
      plays.add(p);
      return p;
    };
    const straight = moves.filter(s => s.do === 'travel' && (s.path === 'straight' || s.path.first)), rest = moves.filter(s => !straight.includes(s));
    let flights = [], outs = [];
    // under: what leaves is copied, and what flies from it lifted, before the change is made
    const prepare = p => {
      new Set(steps.flatMap(piecesOf).filter(r => r.endsWith('@before')).map(r => r.split(/[.[@]/)[0]).concat(keeps.map(s => s.piece))).forEach(n => keepStill(p, n, ctx));
      outs = swaps.map(s => s.match ? compared(p, s, ctx) : { olds: s.out.flatMap(r => find(r, ctx)).map(el => ({ el, from: ctx.looks.get(el) || lookOf(el) })) });
      flights = straight.map(s => lift(p, s, ctx)).filter(Boolean);
    };
    const start = begun => {
      const p = begun || begin();
      // over once both the swaps and what moves beside them are
      let waiting = midway && moves.length ? 2 : 1;
      const over = () => {
        if (--waiting) return;
        const done = p.done;
        if (!done) return stop(p);
        p.done = null;
        whenDrawn(done, () => { if (plays.has(p)) stop(p); });
      };
      const holding = s => !s.when || holds(s.when, ctx);
      try {
        if (!under) flights = straight.filter(holding).map(s => lift(p, s, ctx)).filter(Boolean);
        const move = () => {
          // (all asked before anything moves or is hidden)
          const runs = rest.filter(holding);
          atRest(p, () => {
            // (in the order given, straight travels first; one timed by a step still to come waits for it)
            const queue = [...flights.map(f => ({ s: f.step, go: () => fly(p, f, ctx) })), ...runs.map(s => ({ s, go: () => ({ tween, travel, reveal })[s.do](p, s, ctx) }))];
            const needs = s => [s.clock.at, s.shrinkBy].filter(a => a && a.step !== s.id).map(a => a.step);
            while (queue.length) {
              const k = queue.findIndex(({ s }) => !needs(s).some(id => queue.some(x => x.s !== s && x.s.id === id)));
              queue.splice(Math.max(0, k), 1)[0].go();
            }
            ctx.later.forEach(fn => fn());
            keeps.forEach(s => keep(p, s, ctx));
          });
          if (moves.length && !under) after(p, ctx, ctx.end, over);
        };
        // (what moves first: a travel finds where it lands before that fades in from nothing)
        if (under) { move(); swaps.forEach((s, i) => crossing(p, s, outs[i], ctx)); after(p, ctx, ctx.end, over); held(p, [...p.anims]); }
        else if (midway) {
          const commitNow = p.commit;
          p.commit = () => { keepBefore(); keeps.forEach(s => keepStill(p, s.piece, ctx)); if (commitNow) commitNow(); };
          swap(p, swaps, ctx, move, over);
        } else { move(); held(p, [...p.anims]); }
      } catch (e) { commit(p); stop(p); throw e; }
    };
    // once the change is drawn (a swap that commits makes it itself, midway: it starts on the next frame)
    if (midway) requestAnimationFrame(() => start());
    else if (under) {
      const p = begin();
      try { prepare(p); } catch (e) { stop(p); throw e; }
      // (as in swap: wait only while nothing that comes in is drawn yet)
      const comes = swaps.flatMap(s => s.in);
      let waited = 0;
      const go = () => {
        if (!plays.has(p)) return;
        if (comes.length && !comes.some(r => find(r, ctx).length) && waited++ < DRAW_WAIT) return requestAnimationFrame(go);
        start(p);
      };
      whenDrawn(() => { if (change) making(steps, change); }, go);
    } else whenDrawn(() => { if (change) making(steps, change); }, () => start());
  }
  // ends every play: the app starts over
  const end = () => [...plays].forEach(stop);
  return { play, drawn, end, own };
}
