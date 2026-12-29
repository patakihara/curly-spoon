// Backdrop Nav — web: collapse-first scrolling (API 15.0) on any scroll surface (platform mechanics: input → offsets).
// While a page's bar is (partly) expanded, wheel / touch input on a surface collapses or expands the bar instead of
// scrolling it (the page grows); native scrolling takes over once the bar has collapsed. The page's scroll is one offset:
// the collapsed part (0 … distance) plus the surface's own native offset. Nothing here has values of its own: the
// distance and the current offset come from the engine (Layout.barView, the page state) through `state`.
//
// bind(el, s): makes el a collapse-first surface. s: { state() → { distance, top } (top: the page's offset on this
//   surface), send(top) (an absolute offset, while the bar collapses), reduced?() (no gliding), native?(top, e) (an absolute offset, from a native
//   scroll of el) }. Binds once per element; a later call replaces s.
// forward(el, target): wheel / touch on el (a surface that does not scroll itself, e.g. a header's detail) act on
//   target() — a bound surface — as if they happened there.
// offsetOf(state) → the native offset the surface should hold: the page's offset past the collapse.
export function offsetOf({ distance, top }) { return Math.max(0, top - (distance || 0)); }

const deltaOf = (e, el) => e.deltaY * (e.deltaMode === 1 ? el.clientHeight / 20 : e.deltaMode === 2 ? el.clientHeight : 1);

// moves the page's offset on a surface by dy: down collapses the bar first, up expands it last
function move(el, dy) {
  const s = el._cf, { distance: d, top } = s ? s.state() : {}, c = d ? Math.min(+top || 0, d) : 0;
  const bar = to => { el._moved = true; s.send(to); };
  if (dy > 0) {
    const u = d ? Math.min(dy, d - c) : 0;
    if (u > 0) bar(c + u);
    el.scrollTop += dy - u;
  } else {
    const u = Math.min(-dy, el.scrollTop);
    el.scrollTop -= u;
    if (dy + u < 0 && c > 0) bar(Math.max(0, c + dy + u));
  }
}

// the browser smooths what it scrolls itself; what is moved here glides the same: towards a goal, by a share of what is left
// in each frame (tau: ms), a wheel's notch quickly, a flick running out slowly. A turn back starts from where the page is
const NOTCH = 60, FLICK = 325;
function glide(el, dy, tau) {
  const now = offsetNow(el), g = el._glide, on = g && Math.sign(g.goal - now) === Math.sign(dy);
  const goal = Math.max(0, (on ? g.goal : now) + dy);
  if (g) { Object.assign(g, { goal, tau }); return; }
  const run = el._glide = { goal, tau, at: performance.now(), still: 0 };
  const step = at => {
    if (el._glide !== run) return;
    const was = offsetNow(el), rest = run.goal - was, part = rest * (1 - Math.exp(-Math.max(1, at - run.at) / run.tau));
    run.at = at;
    move(el, Math.abs(rest) < 1 ? rest : Math.sign(rest) * Math.max(1, Math.abs(part)));
    run.still = offsetNow(el) === was ? run.still + 1 : 0;   // at the end of the page
    if (Math.abs(rest) < 1 || run.still > 5) el._glide = null; else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const halt = el => { el._glide = null; };

// whether a move by dy on a surface is made here: its bar has a part in it, or it is moving already. Else it scrolls natively
function ours(el, dy) {
  const { d, c } = barOf(el);
  return !!el._glide || (dy > 0 ? c < d : c > 0 && el.scrollTop < -dy);
}

// one surface answers a wheel or a move: the innermost (_cf on the event). What is passed on keeps to the vertical: a sideways
// wheel or swipe stays with what is under it (a row of chips)
function listen(src, target) {
  let y = null, x = null, manual = false, sideways = null, path = [], stopped = false;
  const noPress = () => window.dispatchEvent(new Event('touch-scroll'));   // what is under the finger is not being pressed (interactive.js)
  const mine = e => { if (e._cf) return false; e._cf = true; return true; };
  const calm = t => !!(t._cf && t._cf.reduced && t._cf.reduced());
  src.addEventListener('wheel', e => {
    const t = target(); if (!t || (src !== t && Math.abs(e.deltaX) > Math.abs(e.deltaY)) || !mine(e)) return;
    const dy = deltaOf(e, t); if (!dy || (src === t && !ours(t, dy))) return;
    if (e.cancelable) e.preventDefault();
    // a touchpad sends many small steps, smooth as they are; a mouse wheel a few large ones
    if (calm(t) || (e.deltaMode === 0 && Math.abs(dy) < 40)) { halt(t); move(t, dy); } else glide(t, dy, NOTCH);
  }, { passive: false });
  src.addEventListener('touchstart', e => {
    ({ clientX: x, clientY: y } = e.touches[0]); manual = false; sideways = null; path = [];
    const t = target(); stopped = !!(t && t._glide); if (t) halt(t);
    if (stopped) noPress();
  }, { passive: true });
  src.addEventListener('touchmove', e => {
    const t = target(); if (y == null || !t) return; const { clientX: nx, clientY: ny } = e.touches[0], dy = y - ny;
    if (sideways === null) sideways = src !== t && Math.abs(nx - x) > Math.abs(dy);
    if (sideways || !mine(e)) return;
    y = ny;
    if (!manual && src === t && !ours(t, dy)) return;
    if (!e.cancelable) return;
    if (!manual) noPress();
    e.preventDefault(); manual = true;   // a gesture that began here is carried on here
    path = [...path.filter(p => e.timeStamp - p.at < 100), { at: e.timeStamp, dy }];
    move(t, dy);
  }, { passive: false });
  src.addEventListener('touchend', e => {
    const t = target(), first = path[0], ms = first ? e.timeStamp - first.at : 0, last = path[path.length - 1];
    // let go while moving: it runs on
    if (manual && t && !calm(t) && ms > 0 && e.timeStamp - last.at < 60) {
      const speed = path.slice(1).reduce((sum, p) => sum + p.dy, 0) / ms;
      if (Math.abs(speed) > 0.1) glide(t, speed * FLICK, FLICK);
    }
    if (stopped && !manual && e.cancelable) e.preventDefault();   // a touch that stops the scroll presses nothing
    y = null; manual = false; path = []; stopped = false;
  }, { passive: false });
}

export function bind(el, s) {
  if (!el) return;
  if (el._cf) { el._cf = s; return; }   // already bound: keep the newest state / send
  el._cf = s;
  listen(el, () => el);
  el.addEventListener('scroll', e => { const st = el._cf; if (!st || !st.native) return; const { distance: d, top } = st.state(); st.native((d ? Math.min(+top || 0, d) : 0) + el.scrollTop, e); }, { passive: true });
}

export function forward(el, target) {
  if (!el) return;
  const bound = el._cfFwd; el._cfFwd = target;   // keep the newest target
  if (!bound) listen(el, () => el._cfFwd());
}

// the collapsed part of a surface's bar, and the distance it can collapse
function barOf(el) { const s = el._cf && el._cf.state(), d = (s && s.distance) || 0; return { d, c: d ? Math.min(+s.top || 0, d) : 0 }; }
// the page's offset on a surface: the collapsed part of its bar plus its native offset
function offsetNow(el) { return barOf(el).c + el.scrollTop; }
// how far that offset can go: the bar's distance, then what the surface still scrolls once it has collapsed. drawn: the
// collapsed part the surface is now drawn with (it may trail the page's)
function offsetRange(el, drawn = barOf(el).c) { const { d } = barOf(el); return d + Math.max(0, el.scrollHeight - el.clientHeight - (d - drawn)); }
// what lies along the surface's end edge, over it (the alphabetical index): the thumb and its strip stand inside of it
const beside = t => { const i = t.parentElement.querySelector(':scope > [data-piece="index"]'); return i ? i.offsetWidth : 0; };

// a scroll thumb t along the surface el, placed and timed by visuals V (design frontLayer's scrollThumb*): clipTop is the
// part of el hidden under a bar (app-bar page sheet), with a spacer of the same height in the content. The thumb shows the
// page's whole offset on the track the surface has with its bar expanded, which stays put on the screen while the bar
// collapses: scrolling down always moves it down. → { visible (px of el seen), travel (px the thumb can move) }, or null:
// nothing to scroll.
function placeThumb(el, t, V, clipTop) {
  const drawn = (t._bar && t._bar.drawn) || 0, range = offsetRange(el, drawn);
  if (range <= 1) return null;
  const inset = +V.scrollThumbInset || 0, view = el.clientHeight - clipTop - drawn;
  const size = Math.min(view - 2 * inset, Math.max(+V.scrollThumbMin || 0, view * view / (view + range))), travel = view - size - 2 * inset;
  t.style.insetInlineEnd = (beside(t) + inset) + 'px';
  t.style.top = (el.offsetTop + clipTop + drawn + inset + travel * Math.min(1, offsetNow(el) / range)) + 'px';
  t.style.height = size + 'px';
  return { visible: el.clientHeight - clipTop, travel };
}
// → whether the thumb is now to show and fade (not while the mouse holds it: scrollbar)
export function showThumb(el, t, V, clipTop) { return !!placeThumb(el, t, V, clipTop) && !t._held; }

// the mouse on a surface's scroll thumb (touch and pen are left alone). A strip at the end edge (V.scrollThumbHit wide;
// inside of the index where one shows), while there is something to scroll: the thumb shows and takes its hover look; dragging it scrolls; a press above or below
// it moves one page. No element lies there: the events are taken on the thumb's parent, before what is under the strip
// gets them; what lies over the surface (index, header, scrim) keeps its own. o: { visuals, clipTop, motions, animate (the
// component's own motion, steps.js createOwn) }. Called after each draw: binds once per thumb, a later call replaces o and
// places the thumb anew, showing it when wheel or touch moved the bar (no scroll event says so).
export function scrollbar(el, t, o) {
  if (!el || !t) return;
  const bound = t._bar;
  t._bar = { el, ...o, drawn: barOf(el).c };
  if (bound) {
    const moved = el._moved; el._moved = false;
    if (t._place() && moved && !t._held && o.animate) o.animate.run(t.parentElement, o.motions, 'scrollThumb');
    return;
  }
  const root = t.parentElement;
  let drag = null;
  const place = t._place = () => { const { el, visuals, clipTop = 0 } = t._bar; return placeThumb(el, t, visuals, clipTop); };
  const hit = (e, target) => {
    const { el, visuals: V, clipTop = 0 } = t._bar;
    if (!el.contains(target)) return false;
    const r = el.getBoundingClientRect(), k = el.offsetWidth / (r.width || 1), y = (e.clientY - r.top) * k;
    const fromEnd = (getComputedStyle(el).direction === 'rtl' ? e.clientX - r.left : r.right - e.clientX) * k;
    return fromEnd >= beside(t) && fromEnd <= beside(t) + (+V.scrollThumbHit || 0) && y >= clipTop && y <= el.offsetHeight && !!place();
  };
  const hold = on => {
    if (!!t._held === on) return;
    t._held = on;
    const { visuals: V, motions, animate } = t._bar, H = on ? 'Hover' : '';
    if (animate) animate.change(root, motions);   // notes how it is drawn now, to move from
    const fades = t.getAnimations().filter(a => a.effect.getKeyframes().some(f => 'opacity' in f));
    if (on && animate) animate.run(root, motions, 'scrollThumbShow');   // from as it looks: run before the fade is let go
    if (on) fades.forEach(a => a.cancel());
    t.style.opacity = on ? 1 : 0;
    t.style.width = V['scrollThumb' + H + 'Width'] + 'px';
    t.style.borderRadius = V['scrollThumb' + H + 'Radius'] + 'px';
    t.style.background = V['scrollThumb' + H];
    if (animate) animate.change(root, motions);
    if (!on && animate) animate.run(root, motions, 'scrollThumb');   // stays for the usual pause, then fades
  };
  root.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !hit(e, e.target)) return;
    e.preventDefault(); e.stopPropagation();   // no text selection; nothing under the strip is pressed
    root.setPointerCapture(e.pointerId);
    halt(t._bar.el);
    hold(true);
    const { el } = t._bar, track = place(), r = t.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom) { move(el, e.clientY < r.top ? -track.visible : track.visible); place(); drag = {}; return; }
    const box = el.getBoundingClientRect();
    // the pointer's way is measured from where it was pressed, at the scale of the track (1:1 where the thumb has nowhere
    // to go): no jump, and the way back ends where it began
    drag = { y: e.clientY, k: el.offsetHeight / (box.height || 1), offset: offsetNow(el), ratio: track.travel >= 1 ? offsetRange(el, t._bar.drawn) / track.travel : 1 };
  }, true);
  root.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    if (!drag) { if (!e.buttons) hold(hit(e, e.target)); return; }
    if (!drag.ratio) return;   // a page press, still held
    const { el } = t._bar, box = el.getBoundingClientRect();
    // off the surface: all the way to that end
    const to = e.clientY >= box.bottom ? Infinity : e.clientY <= box.top ? 0 : drag.offset + (e.clientY - drag.y) * drag.k * drag.ratio;
    move(el, Math.max(-offsetNow(el), Math.min(el.scrollHeight, to - offsetNow(el))));
    place();
  });
  const release = e => {
    if (!drag) return;
    drag = null;
    hold(hit(e, document.elementFromPoint(e.clientX, e.clientY)));
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('lostpointercapture', release);
  root.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !drag) hold(false); });
}

// scroll-driven moves: a user's scroll moves bars directly (no transition); a scroll the shell sets (restoring a page's
// position after a change) must not count as one, or it would cancel that change's motion
const restoring = new WeakSet();
export function restoreScroll(el, top) { if (Math.abs(el.scrollTop - top) <= 1) return false; restoring.add(el); el.scrollTop = top; return true; }
export function userScrolled(el) { if (restoring.has(el)) { restoring.delete(el); return false; } return true; }
