// What the web app does beside the step player (platforms/web/steps.js): an easing as a function, measuring, and scroll that
// the shell sets. It holds no timing, easing or distance of its own.

/* lint:off CSS spec keyword curves (not design values) */
const KEYWORDS = { linear: [0, 0, 1, 1], ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] };
/* lint:on */

export const SLOW_KEY = 'backdrop-nav-slow-motion';

// demo slow motion (debug, not design): every duration × 2^step; step from localStorage SLOW_KEY (0 = real speed)
export const slowFactor = () => { try { return Math.pow(2, Math.max(0, +localStorage.getItem(SLOW_KEY) || 0)); } catch (e) { return 1; } };

export function createMotions() {
  // CSS easing string → progress function
  function easing(css) {
    const m = /cubic-bezier\(([^)]+)\)/.exec(css || ''), [x1, y1, x2, y2] = m ? m[1].split(',').map(Number) : (KEYWORDS[css] || KEYWORDS.linear);
    const B = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
    return x => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (B(t, x1, x2) < x) lo = t; else hi = t; } return B(t, y1, y2); };
  }

  function rectIn(el, base) { const b = base.getBoundingClientRect(), r = el.getBoundingClientRect(), k = base.offsetWidth / (b.width || 1); return { top: (r.top - b.top) * k, left: (r.left - b.left) * k, w: r.width * k, h: r.height * k }; }

  // scroll-driven moves: a user's scroll moves bars directly (no transition); a scroll the shell sets (restoring a page's
  // position after a change) must not count as one, or it would cancel that change's motion
  const restoring = new WeakSet();
  function restoreScroll(el, top) { if (Math.abs(el.scrollTop - top) <= 1) return false; restoring.add(el); el.scrollTop = top; return true; }
  function userScrolled(el) { if (restoring.has(el)) { restoring.delete(el); return false; } return true; }

  return { easing, rectIn, restoreScroll, userScrolled };
}
