// Backdrop Nav — web: moving a list's rows by their handles (platform mechanics: pointer and keys → a place). A movable
// row is a [data-row] holding a [data-handle]; it moves among the movable rows of its group ([data-group]). Dragged (mouse,
// touch or pen) it lifts and follows the pointer, the others make room, the list scrolls while the pointer is near an edge of
// what shows of it, and let go it slides into the place made for it. Arrow up / down on the handle moves it one place. Either
// way send(to) is told the new place (counted from 0 among those rows), and where the row now is is said to a screen reader
// (the handle's data-announce). Nothing here has values of its own: the clocks are the choreography's (sequence rowDrag), the
// lifted look and the edge the row's visuals (dragFill, dragShadow, dragEdge, dragSpeed: px a frame at the very edge).

const movable = row => [...row.closest('[data-group]').querySelectorAll('[data-row]')].filter(r => r.querySelector('[data-handle]'));
const scrollerOf = el => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return document.scrollingElement; };
// what of the scroller is not under anything else, along the pointer's x
function shown(box, x) {
  const r = box.getBoundingClientRect(), from = (y, step, end) => { while ((end - y) * step > 0 && !box.contains(document.elementFromPoint(x, y))) y += step; return y; };
  return { top: from(r.top + 1, 4, r.bottom), bottom: from(r.bottom - 1, -4, r.top) };
}

let region = null;   // one polite live region for the page
function say(words) {
  if (!region) {
    region = document.body.appendChild(document.createElement('div'));
    region.setAttribute('role', 'status'); region.setAttribute('aria-live', 'polite');
    region.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  }
  region.textContent = words;
}

// steps() → the sequence's steps as they are now (none under reduced motion) · slow() → the debug slow motion's factor ·
// redraw() → draw the app again
export function createReorder({ steps, slow, redraw }) {
  const clock = prop => { const s = steps().find(x => x.props && prop in x.props); return s ? { ms: s.clock.ms * slow(), easing: s.clock.easing } : null; };
  const css = (prop, c) => c ? prop + ' ' + c.ms + 'ms ' + c.easing : '';

  // once the list has been drawn with the row in its new place
  function after(list, f) {
    let done = false;
    const run = () => { if (done) return; done = true; watch.disconnect(); clearTimeout(late); f(); };
    const watch = new MutationObserver(run), late = setTimeout(run, 400);
    watch.observe(list, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-row-id'] });
    return run;
  }
  // the moved row, wherever it is drawn now: said, and (by keys) its handle focused
  function arrived(list, id, focus) {
    const row = list.querySelector('[data-row][data-row-id="' + CSS.escape(id) + '"]'), handle = row && row.querySelector('[data-handle]');
    if (!handle) return;
    say(handle.dataset.announce || '');
    if (focus) handle.querySelector('button').focus();
  }

  function drag(e, send, v) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget, row = handle.closest('[data-row]'), group = row.closest('[data-group]'), list = group.parentElement;
    const rows = movable(row), from = rows.indexOf(row), box = scrollerOf(group), id = row.dataset.rowId;
    const scale = group.getBoundingClientRect().height / group.offsetHeight || 1, top = () => group.getBoundingClientRect().top;
    const at = rows.map(r => ({ y: (r.getBoundingClientRect().top - top()) / scale, h: r.offsetHeight }));
    const me = at[from], last = at[at.length - 1], grab = e.clientY - row.getBoundingClientRect().top, view = shown(box, e.clientX);
    const lift = clock('shadow'), move = clock('translateY');
    let y = e.clientY, to = from, frame = 0;
    Object.assign(row.style, { zIndex: 3, background: v.dragFill, transition: [css('box-shadow', lift), css('background-color', lift)].filter(Boolean).join(',') });
    row.getBoundingClientRect();
    row.style.boxShadow = v.dragShadow;
    handle.style.cursor = 'grabbing';
    rows.forEach(r => { if (r !== row) r.style.transition = css('transform', move); });
    const follow = () => {
      const d = Math.max(at[0].y - me.y, Math.min(last.y + last.h - me.h - me.y, (y - grab - top()) / scale - me.y));
      row.style.transform = 'translateY(' + d + 'px)';
      const head = me.y + d, foot = head + me.h;
      to = from;
      at.forEach((r, i) => { if (i > from && foot > r.y + r.h / 2) to = i; });
      for (let i = from - 1; i >= 0 && head < at[i].y + at[i].h / 2; i--) to = i;
      rows.forEach((r, i) => { if (r !== row) r.style.transform = i > from && i <= to ? 'translateY(' + -me.h + 'px)' : i < from && i >= to ? 'translateY(' + me.h + 'px)' : ''; });
    };
    const tick = () => {
      const edge = +v.dragEdge, up = view.top + edge - y, down = y - (view.bottom - edge);
      const by = up > 0 ? -Math.min(1, up / edge) : down > 0 ? Math.min(1, down / edge) : 0;
      if (by) box.scrollTop += Math.sign(by) * Math.ceil(Math.abs(by) * v.dragSpeed);
      follow();
      frame = requestAnimationFrame(tick);
    };
    const clear = () => {
      rows.forEach(r => Object.assign(r.style, { transition: '', transform: '', zIndex: '', background: '', boxShadow: '' }));
      handle.style.cursor = 'grab';
    };
    const moved = m => { if (m.pointerId === e.pointerId) { y = m.clientY; follow(); } };
    const end = cancelled => {
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', moved); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true);
      if (cancelled) to = from;
      const rest = to > from ? at[to].y + at[to].h - me.h - me.y : at[to].y - me.y;
      row.style.transition = css('transform', move);
      row.style.transform = 'translateY(' + rest + 'px)';
      if (cancelled) rows.forEach(r => { if (r !== row) r.style.transform = ''; });
      setTimeout(() => {
        if (to === from) return clear();
        after(list, () => { clear(); arrived(list, id); });
        send(to);
        redraw();
      }, move ? move.ms : 0);
    };
    const up = m => { if (m.pointerId === e.pointerId) end(false); };
    const cancel = m => { if (m.pointerId === e.pointerId) end(true); };
    const key = k => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); end(true); } };
    addEventListener('pointermove', moved); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true);
    frame = requestAnimationFrame(tick);
  }

  function key(e, send) {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const row = e.currentTarget.closest('[data-row]'), list = row.closest('[data-group]').parentElement, rows = movable(row), to = rows.indexOf(row) + step, id = row.dataset.rowId;
    if (to < 0 || to >= rows.length) return say(e.currentTarget.dataset.announce || '');
    after(list, () => arrived(list, id, true));
    send(to);
    redraw();
  }

  return { bind: (send, visuals) => ({ down: e => drag(e, send, visuals), key: e => key(e, send) }) };
}
