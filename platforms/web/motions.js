// What the web app moves outside the choreography's steps (platforms/web/steps.js): a flash, a looping pulse, measuring, and
// scroll that the shell sets. It holds no timing, easing or distance of its own.

/* lint:off CSS spec keyword curves (not design values) */
const KEYWORDS = { linear: [0, 0, 1, 1], ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] };
/* lint:on */

export const SLOW_KEY = 'backdrop-nav-slow-motion';

// demo slow motion (debug, not design): every duration × 2^step; step from localStorage SLOW_KEY (0 = real speed)
export const slowFactor = () => { try { return Math.pow(2, Math.max(0, +localStorage.getItem(SLOW_KEY) || 0)); } catch (e) { return 1; } };

export function createMotions({ fallbackEasing }) {
  // a missing easing is a design error (design/checks.js): reported, then the shell's fallback so the motion still runs
  const E = () => { console.error('[motions] easing param missing — declare it / give it a value in the design'); return fallbackEasing() || 'linear'; };
  const timers = {};
  const clear = key => { clearTimeout((timers[key] || {}).a); clearTimeout((timers[key] || {}).b); delete timers[key]; };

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

  // scroll-driven moves: a user's scroll moves bars directly (no transition); a scroll the shell sets (restoring a page's
  // position after a change) must not count as one, or it would cancel that change's motion
  const restoring = new WeakSet();
  function restoreScroll(el, top) { if (Math.abs(el.scrollTop - top) <= 1) return false; restoring.add(el); el.scrollTop = top; return true; }
  function userScrolled(el) { if (restoring.has(el)) { restoring.delete(el); return false; } return true; }

  const TIMED = /^(ms|stagger|fallScale)$|Ms$|Stagger$|Delay$/;
  const scaleD = (d, f) => { if (!d || typeof d !== 'object' || Array.isArray(d)) return d; const o = { ...d }; for (const k in o) if (TIMED.test(k) && typeof o[k] === 'number') o[k] *= f; return o; };
  const slowed = fn => (...args) => { const f = slowFactor(); return f === 1 ? fn(...args) : fn(...args.map(x => !x || typeof x !== 'object' || Array.isArray(x) ? x : scaleD(x, f))); };
  const api = { easing, flash: slowed(flash), pulse: slowed(pulse), rectIn, restoreScroll, userScrolled };
  return api;
}
