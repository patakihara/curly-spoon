// Web motion runtime: one player per motion kind in design/motions/. Players read only the descriptor the design resolves
// (core/layout.js transitionFor → { kind, ms, easing, split, … }); they hold no timing, easing or distance of their own.
// The shell decides WHEN (which event, which elements, when the state commits); this file decides HOW elements move.
// Implemented kinds are listed in platforms/web.json `motions`.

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

  function rectIn(el, base) { const b = base.getBoundingClientRect(), r = el.getBoundingClientRect(), k = base.offsetWidth / (b.width || 1); return { top: (r.top - b.top) * k, left: (r.left - b.left) * k, w: r.width * k, h: r.height * k }; }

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

  function cancel(key) { (anims[key] || []).forEach(a => a && a.cancel()); delete anims[key]; }

  const TIMED = /^(ms|stagger|fallScale)$|Ms$|Stagger$|Delay$/;
  const scaleD = (d, f) => { if (!d || typeof d !== 'object' || Array.isArray(d)) return d; const o = { ...d }; for (const k in o) if (TIMED.test(k) && typeof o[k] === 'number') o[k] *= f; return o; };
  const slowed = fn => typeof fn !== 'function' ? fn : (...args) => { const f = slowFactor(); return f === 1 ? fn(...args) : fn(...args.map(x => !x || typeof x !== 'object' || Array.isArray(x) ? x : ('kind' in x || 'inMs' in x) ? scaleD(x, f)
    : Object.values(x).some(v => v && typeof v === 'object' && 'kind' in v) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v && typeof v === 'object' && 'kind' in v ? scaleD(v, f) : v])) : x)); };
  const api = { timing, msOf, easing, flash, pulse, rectIn, enterApp, restoreScroll, userScrolled, cancel, clear };
  Object.keys(api).forEach(k => { if (k !== 'rectIn' && k !== 'easing' && k !== 'cancel') api[k] = slowed(api[k]); });
  return api;
}
