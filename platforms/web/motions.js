// Web motion runtime: one player per motion kind in design/motions/. Players read only the descriptor the design resolves
// (core/layout.js transitionFor → { kind, ms, easing, split, … }); they hold no timing, easing or distance of their own.
// The shell decides WHEN (which event, which elements, when the state commits); this file decides HOW elements move.
// Implemented kinds are listed in platforms/web.json `motions`.

import { cutCopy } from './steps.js';

/* lint:off CSS spec keyword curves (not design values) */
const KEYWORDS = { linear: [0, 0, 1, 1], ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] };
/* lint:on */

export const SLOW_KEY = 'backdrop-nav-slow-motion';

// demo slow motion (debug, not design): every duration × 2^step; step from localStorage SLOW_KEY (0 = real speed)
export const slowFactor = () => { try { return Math.pow(2, Math.max(0, +localStorage.getItem(SLOW_KEY) || 0)); } catch (e) { return 1; } };

export function createMotions({ fallbackEasing }) {
  // a missing easing is a design error (design/checks.js): reported, then the shell's fallback so the motion still runs
  const E = () => { console.error('[motions] easing param missing — declare it / give it a value in the design'); return fallbackEasing() || 'linear'; };
  const timers = {}, anims = {};
  const clear = key => { clearTimeout((timers[key] || {}).a); clearTimeout((timers[key] || {}).b); delete timers[key]; };

  // fade-through timing of a descriptor: out / in derived from the motion's declared ms + split
  function timing(d) {
    const ms = d.fadeMs ?? d.ms ?? 0, split = d.split ?? 0, out = Math.round(ms * split);
    return { OUT: out, IN: ms - out, eo: d.easingOut || d.easing || E(), ei: d.easingIn || d.easing || E(), sc: d.scaleIn ?? 1 };
  }
  const msOf = d => !d || d.kind === 'instant' ? 0 : d.ms ?? ((d.outMs || 0) + (d.inMs || 0));
  const easeOf = d => (d && (d.easing || d.easingIn)) || E();

  // CSS easing string → progress function
  function easing(css) {
    const m = /cubic-bezier\(([^)]+)\)/.exec(css || ''), [x1, y1, x2, y2] = m ? m[1].split(',').map(Number) : (KEYWORDS[css] || KEYWORDS.linear);
    const B = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
    return x => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (B(t, x1, x2) < x) lo = t; else hi = t; } return B(t, y1, y2); };
  }

  // CSS transitions for state-driven elements: which properties each motion kind moves. part 'surface' = the moving box,
  // 'content' = what fades inside it. Duration / easing from the descriptor (containerMorph content: its fadeSplit share).
  const GEOMETRY = ['top', 'left', 'right', 'bottom', 'width', 'height', 'transform', 'border-radius'];
  const PARTS = {
    move: { surface: GEOMETRY, content: ['opacity'] }, containerMorph: { surface: GEOMETRY, content: ['opacity'] },
    fade: { surface: ['opacity'], content: ['opacity'] },
    circularReveal: { surface: ['clip-path'], content: ['opacity'] }, expandSurface: { surface: ['clip-path', ...GEOMETRY], content: ['opacity'] }
  };
  function css(d, part = 'surface') {
    if (!d || d.kind === 'instant') return 'none';
    const props = (PARTS[d.kind] || PARTS.move)[part], ms = part === 'content' && d.fadeSplit != null ? Math.round(msOf(d) * d.fadeSplit) : msOf(d), e = easeOf(d);
    return props.map(p => p + ' ' + ms + 'ms ' + e).join(', ');
  }
  const cssAll = d => ({ surface: css(d, 'surface'), content: css(d, 'content'), both: css(d, 'surface') + (d && d.kind !== 'instant' ? ', ' + css(d, 'content') : ''), ms: msOf(d), ease: easeOf(d) });
  // per-property transitions from several descriptors: { opacity: d1, transform: d2 }
  const cssFor = map => Object.entries(map).filter(([, d]) => d && d.kind !== 'instant').map(([p, d]) => p + ' ' + msOf(d) + 'ms ' + easeOf(d)).join(', ') || 'none';
  // show-then-hide flash (e.g. scroll thumb): fade in, hold, fade out — timings from the component's visuals
  function flash(key, el, { inMs, holdMs, outMs }) {
    clear(key);
    el.style.transition = 'opacity ' + inMs + 'ms'; el.style.opacity = '1';
    timers[key] = { a: setTimeout(() => { el.style.transition = 'opacity ' + outMs + 'ms'; el.style.opacity = '0'; }, holdMs) };
  }
  // pulse (placeholders): opacity 1 → low → 1, looping; element i starts i · stagger · ms later
  function pulse(els, d) {
    const ms = d && d.kind === 'pulse' ? +d.ms || 0 : 0;
    els.forEach((el, i) => {
      if (el._phMs === ms) return;
      if (el._ph) el._ph.cancel();
      el._phMs = ms; el._ph = ms ? el.animate([{ opacity: 1 }, { opacity: d.low ?? 1 }, { opacity: 1 }], { duration: ms, delay: Math.round(i * ms * (d.stagger || 0)), iterations: Infinity, easing: d.easing || E() }) : null;
    });
  }
  const NONE = { surface: 'none', content: 'none', both: 'none', ms: 0, ease: 'linear' };

  function rectIn(el, base) { const b = base.getBoundingClientRect(), r = el.getBoundingClientRect(), k = base.offsetWidth / (b.width || 1); return { top: (r.top - b.top) * k, left: (r.left - b.left) * k, w: r.width * k, h: r.height * k }; }

  // ── shared element (descriptor shared: 'image'): the source image flies into the target image ([data-piece="image"]) — a copy
  // (cutCopy) cut where the header meets it, the cut part of the image; the real images stay hidden until it lands. Same both ways.
  // fn's result with every running animation / transition on el or an ancestor at its end, then everything put back
  function atRest(el, fn) {
    const list = document.getAnimations().filter(x => { const t = x.effect && x.effect.target; return t && t.contains(el) && isFinite(x.effect.getComputedTiming().endTime); });
    const was = list.map(x => x.currentTime);
    list.forEach(x => { x.currentTime = x.effect.getComputedTiming().endTime; });
    try { return fn(); } finally { list.forEach((x, i) => { x.currentTime = was[i]; }); }
  }
  function sharedFlight(d, src, base, findTarget) {
    if (!d || d.kind === 'instant' || d.shared !== 'image' || !src || !base) return;
    const S = boxOf(src, base), cS = topCut(src, base, null), bS = bottomCut(src, base), bg = src.style.background || getComputedStyle(src).background, giveUp = performance.now() + (d.ms || 0) + (d.sharedMs || 0);
    let copy = cutCopy(base, bg, S, S, cS, cS, bS, bS);
    src.style.visibility = 'hidden';
    let target = null;
    const done = () => { if (copy) copy.root.remove(); copy = null; src.style.visibility = ''; if (target) target.style.visibility = ''; };
    const wait = () => {
      const t = findTarget();
      if (!t || t === src) return performance.now() > giveUp ? done() : requestAnimationFrame(wait);
      target = t; t.style.visibility = 'hidden';
      const [T, cT, bT] = atRest(t, () => [boxOf(t, base), topCut(t, base, null), bottomCut(t, base)]);
      copy.root.remove();
      copy = cutCopy(base, bg, S, T, cS, cT, bS, bT);
      copy.run(d.sharedMs || 0, d.sharedEasing || E(), easing(d.sharedEasing || E())).onfinish = done;
    };
    requestAnimationFrame(wait);
  }
  // ── fade through (every player): the old fades out (OUT, easingOut); only once it is out does the new fade in (IN, easingIn,
  // from scaleIn). fadeOut → whenOut(fn): fn runs when every fade-out has finished or been cancelled · fadeIn(…, held): held
  // fade-ins wait at their start (opacity 0) until play()ed.
  const fadeOut = (P, els) => els.filter(Boolean).map(el => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: P.OUT, easing: P.eo, fill: 'forwards' }));
  const whenOut = (P, outs, fn) => {
    if (!outs.length) return setTimeout(fn, P.OUT);
    Promise.allSettled(outs.map(a => a.finished)).then(fn);   // cancelled mid-way: still commits (the intent must land)
    return null;
  };
  const fadeIn = (P, els, held) => els.filter(Boolean).map(el => { const a = el.animate([{ opacity: 0, transform: 'scale(' + P.sc + ')' }, { opacity: 1, transform: 'none' }], { duration: P.IN, easing: P.ei, fill: 'backwards' }); if (held) a.pause(); return a; });
  // the image's box: rect + corner radius (px)
  const boxOf = (el, base) => {
    const r = rectIn(el, base), cs = getComputedStyle(el).borderTopLeftRadius, n = parseFloat(cs) || 0;
    return { ...r, rad: Math.min(cs.endsWith('%') ? n / 100 * Math.min(r.w, r.h) : n, Math.min(r.w, r.h) / 2) };
  };
  // what covers el from above (the header): horizontal bands in base coordinates { top, bottom, moves }, cut exactly where the
  // header meets the image. moves: part of the front layer (moves with the front surface). Below / at the sides nothing cuts: content
  // renders under the peek / nav bar / rail, so the copy is whole there.
  const bandsOf = (el, base, front) => {
    const e = rectIn(el, base), mid = e.top + e.h / 2, F = front ? rectIn(front, base) : null, out = [];
    for (let p = el.parentElement; p && p !== base; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === 'visible') continue;
      const q = rectIn(p, base), inF = !!(front && (front === p || front.contains(p)));
      if (q.top > e.top + 0.5) out.push({ top: inF ? F.top : 0, bottom: q.top, moves: inF });
    }
    for (const o of base.querySelectorAll('[data-occluder]')) {
      if (o.contains(el) || !(o.checkVisibility ? o.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : o.offsetParent)) continue;
      const q = rectIn(o, base);
      if (q.top + q.h / 2 >= mid || q.top + q.h <= e.top || q.top >= e.top + e.h || q.left >= e.left + e.w || q.left + q.w <= e.left) continue;
      const ob = o.getBoundingClientRect(), eb = el.getBoundingClientRect(), hit = document.elementFromPoint((Math.max(ob.left, eb.left) + Math.min(ob.right, eb.right)) / 2, (Math.max(ob.top, eb.top) + Math.min(ob.bottom, eb.bottom)) / 2);
      if (!hit || !o.contains(hit)) continue;
      out.push({ top: q.top, bottom: q.top + q.h, moves: !!(front && front.contains(o)) });
    }
    return out;
  };
  // how much of el the peek / nav bar ([data-occluder="bottom"]) hide at its bottom (px): from the highest top of those over it
  const bottomCut = (el, base) => {
    const e = rectIn(el, base); let m = Infinity;
    for (const o of base.querySelectorAll('[data-occluder="bottom"]')) {
      if (o.contains(el) || !(o.checkVisibility ? o.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : o.offsetParent)) continue;
      const q = rectIn(o, base);
      if (q.left >= e.left + e.w || q.left + q.w <= e.left || q.top >= e.top + e.h) continue;
      m = Math.min(m, q.top);
    }
    return Math.max(0, Math.min(e.h, e.top + e.h - m));
  };
  // how much of el the header hides at its top (px): cut exactly where the header meets the image
  const topCut = (el, base, front) => { const e = rectIn(el, base), m = Math.max(-Infinity, ...bandsOf(el, base, front).map(x => x.bottom)); return Math.max(0, Math.min(e.h, m - e.top)); };
  // role 'detail': the page's own image (DetailHeader) — not an item image in its list
  const sharedIn = (root, name = 'image', role) => (root && root.querySelector('[data-piece="' + name + '"]' + (role ? '[data-shared-role="' + role + '"]' : ''))) || null;

  // ── expandSurface (app-bar page): surface + page clipped from the front layer's shape to the content area; front content
  // fades out, page fades in. reverse: the clip shrinks back and the page fades out while the front content fades in.
  // surfaceTo: where the surface lands when the page's own top differs from its surface (an app bar whose top row sits on
  // back-layer colours: the front-coloured surface only grows into the sheet below it).
  function expandSurface(key, d, { surface, page, content, from, to, surfaceTo, reverse }) {
    cancel(key);
    const P = timing(d), st = surfaceTo || to, t = { duration: d.ms, easing: d.easing, fill: 'forwards' };
    const clip = reverse ? [{ clipPath: to }, { clipPath: from }] : [{ clipPath: from }, { clipPath: to }], sclip = reverse ? [{ clipPath: st }, { clipPath: from }] : [{ clipPath: from }, { clipPath: st }];
    // the page fades as its parts: the sheet's own fill and corners stay solid (they slide with the surface), only what is on it fades
    const pg = page && page.firstChild ? pageParts(page, d) : [], leave = reverse ? pg : [content].filter(Boolean), enter = reverse ? [content].filter(Boolean) : pg;
    const outs = fadeOut(P, leave), ins = fadeIn(P, enter, true), band = revealBand(d, page, content, reverse, t);
    anims[key] = [
      surface && surface.animate(sclip, t), page && !band && page.animate(clip, t), ...(band ? [band] : []),
      ...(slides(d, 'sheet') ? sheetSlide(page, content, reverse, t) : []), ...outs,
      ...ins
    ];
    const go = whenOut(P, outs, () => ins.forEach(a => a.play()));
    // fade through: the old content stays out until the new is in (push: then released, under the page)
    const total = Math.max(d.ms || 0, P.OUT + P.IN);
    timers[key] = { a: go, b: !reverse && outs.length ? setTimeout(() => outs.forEach(a => a.cancel()), total) : null };
    return total;
  }
  // revealBand (px): the page doesn't grow from the front layer's shape. It is shown only in its top revealBand px (still) and
  // from its sheet's top down — that edge moves with the sheet (from the front layer's top, same ms / easing); nothing else moves.
  const revealBand = (d, page, content, reverse, t) => {
    if (!d.revealBand || !page) return null;
    const sh = page.querySelector('[data-sheet]'), fr = content && content.parentElement, P0 = page.getBoundingClientRect().top;
    const y1 = (sh ? sh.getBoundingClientRect().top : P0) - P0, y0 = fr ? fr.getBoundingClientRect().top - P0 : y1, b = d.revealBand;
    const shape = y => 'polygon(0px 0px, 100% 0px, 100% ' + b + 'px, 0px ' + b + 'px, 0px ' + y + 'px, 100% ' + y + 'px, 100% 100%, 0px 100%)';
    const k = [{ clipPath: shape(y0) }, { clipPath: shape(y1) }];
    return page.animate(reverse ? k.reverse() : k, reverse ? t : { ...t, fill: 'backwards' });
  };
  // what of an app-bar page fades: the design names its parts (expandSurface fadeParts: data-part names, 'sheetContent' = what
  // is on the sheet); nothing named: the page's content as a whole. Parts not named (fills, the sheet) stay solid.
  const pageParts = (page, d) => {
    const names = String(d.fadeParts || '').split(/\s+/).filter(Boolean);
    if (!names.length) return [page.firstChild];
    const sh = page.querySelector('[data-sheet]');
    return names.flatMap(n => n === 'sheetContent' ? (sh ? [...sh.children] : []) : [...page.querySelectorAll('[data-part="' + n + '"]')]);
  };
  const slides = (d, part) => String(d.slideParts || '').split(/\s+/).includes(part);
  // the page's sheet ([data-sheet], Header) starts where the front layer is and slides to its place with the surface (same
  // ms / easing); reverse: back down onto the front layer
  const sheetSlide = (page, content, reverse, t) => {
    const sh = page && page.querySelector('[data-sheet]'), fr = content && content.parentElement;
    if (!sh || !fr) return [];
    const dy = fr.getBoundingClientRect().top - sh.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) return [];
    const k = [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }];
    return [sh.animate(reverse ? k.reverse() : k, reverse ? t : { ...t, fill: 'backwards' })];
  };
  const clipShape = (top, corners, cornerTo) => corners ? 'inset(' + top + 'px 0px 0px 0px round ' + corners + ' 0px 0px)' : 'inset(0px 0px 0px 0px round ' + (cornerTo ?? 0) + 'px)';

  // ── right-to-left: a motion with a side is written for left to right and mirrored for an element laid out right to left
  const isRtl = el => !!el && getComputedStyle(el).direction === 'rtl';
  const mirrorShadow = v => String(v).replace(/(^|,\s*)(-?)(\d*\.?\d+)(px)?(?=\s)/g, (m, sep, sign, n, px) => sep + (sign || !+n ? '' : '-') + n + (px || ''));   // x offsets negated

  // ── enterApp: the cover's logo flies into the app's logo (or the sign-in logo); the cover fades; layers rise in, staggered.
  // els: { base, bg, text, logo, target, toGate, back, front: [], side: [], bottom: [], peek: [] }
  function enterApp(key, d, els) {
    cancel(key);
    const ms = d.ms || 0, lm = d.logoMs || ms, L = d.layerMs || ms, st = d.stagger || 0, pst = d.peekStagger ?? st, ease = d.easing || E(), eo = d.easingOut || ease, A = [];
    const shown = el => el && el.getBoundingClientRect().width > 0;
    const fade = el => el && A.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: eo, fill: 'forwards' }));
    fade(els.bg); fade(els.text);
    let hidden = null;
    if (els.logo && els.base && shown(els.target)) {
      const a = rectIn(els.logo, els.base), b = rectIn(els.target, els.base);
      hidden = els.target; hidden.style.visibility = 'hidden';
      els.logo.style.transformOrigin = '0 0';
      A.push(els.logo.animate([{ transform: 'none', color: getComputedStyle(els.logo).color }, { transform: 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px) scale(' + (b.h / (a.h || 1)) + ')', color: getComputedStyle(els.target).color }], { duration: lm, easing: d.logoEasing || ease, fill: 'forwards' }));
    } else fade(els.logo);
    if (!els.toGate) {
      const dist = d.distance || 0, rise = (el, from, delay) => el && A.push(el.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: '0 0' }], { duration: L, delay, easing: ease, fill: 'backwards' }));
      rise(els.back, '0 ' + dist + 'px', ms);
      (els.front || []).forEach(el => rise(el, '0 ' + dist + 'px', ms + st));
      (els.side || []).forEach(el => rise(el, (isRtl(el) ? dist : -dist) + 'px 0', ms + 2 * st));
      (els.bottom || []).forEach(el => rise(el, '0 ' + dist + 'px', ms + 2 * st));
      (els.peek || []).forEach(el => rise(el, '0 ' + dist + 'px', ms + 2 * st + pst));
    }
    anims[key] = A;
    const total = Math.max(lm, ms + 2 * st + pst + L);
    return { total, hidden, done: Promise.all(A.map(x => x.finished.catch(() => {}))) };
  }

  // scroll-driven moves: a user's scroll moves bars directly (no transition); a scroll the shell sets (restoring a page's
  // position after a change) must not count as one, or it would cancel that change's motion
  const restoring = new WeakSet();
  function restoreScroll(el, top) { if (Math.abs(el.scrollTop - top) <= 1) return false; restoring.add(el); el.scrollTop = top; return true; }
  function userScrolled(el) { if (restoring.has(el)) { restoring.delete(el); return false; } return true; }
  const forMove = (d, lastMove) => lastMove === 'scroll' ? NONE : cssAll(d);

  function cancel(key) { (anims[key] || []).forEach(a => a && a.cancel()); delete anims[key]; }

  const TIMED = /^(ms|stagger|fallScale)$|Ms$|Stagger$|Delay$/;
  const scaleD = (d, f) => { if (!d || typeof d !== 'object' || Array.isArray(d)) return d; const o = { ...d }; for (const k in o) if (TIMED.test(k) && typeof o[k] === 'number') o[k] *= f; return o; };
  const slowed = fn => typeof fn !== 'function' ? fn : (...args) => { const f = slowFactor(); return f === 1 ? fn(...args) : fn(...args.map(x => !x || typeof x !== 'object' || Array.isArray(x) ? x : ('kind' in x || 'inMs' in x) ? scaleD(x, f)
    : Object.values(x).some(v => v && typeof v === 'object' && 'kind' in v) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v && typeof v === 'object' && 'kind' in v ? scaleD(v, f) : v])) : x)); };
  const api = { timing, msOf, easeOf, easing, css, cssAll, cssFor, flash, pulse, NONE, rectIn, sharedFlight, sharedIn, expandSurface, clipShape, enterApp, restoreScroll, userScrolled, forMove, cancel, clear };
  Object.keys(api).forEach(k => { if (k !== 'rectIn' && k !== 'easing' && k !== 'sharedIn' && k !== 'clipShape' && k !== 'cancel') api[k] = slowed(api[k]); });
  return api;
}
