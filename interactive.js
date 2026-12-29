// Web platform helper for every interactive component (design/components/interactive): one implementation of
// the state input (hover / press / focus), the state layer, ripples, focus ring and the base
// state-transition motions, which are design's steps played by the motion player (props.animate). Component DCs (IconButton, Button, Chip, Tab, NavItem, ListItem, ListRow, GridCard,
// ContentBlock) delegate to it and add only their own content. Loaded as a classic script: window.DCInteractive.
// Props from the shell: id (slot path), label, resolve(input) → InteractionView (core §20), look(state, status) →
// visuals (design), activate(event), dim, held (a picture of a press), motions (design's, by name), animate (the player of a component's own motion).
(function () {
  const set = (c, p) => c.setState(s => ({ input: { ...(s.input || {}), ...p } }));
  const view = c => { const r = c.props.resolve; return r ? r((c.state && c.state.input) || {}) : { state: 'disabled', enabled: false, activatable: false, flags: {}, status: [] }; };
  const look = (c, st, status) => c.props.look ? c.props.look(st, status || []) || {} : {};
  // what scrolls under a still pointer is not hovered: an enter where the pointer last moved, after a scroll, is the
  // content's move. Such a control is hovered once the pointer moves on it
  let at = null, scrolled = false, scrolledAt = -1e9;
  const passed = new Set();
  addEventListener('scroll', () => { scrolled = true; scrolledAt = performance.now(); }, { capture: true, passive: true });
  addEventListener('pointermove', e => {
    at = [e.clientX, e.clientY]; scrolled = false;
    passed.forEach(c => { if (c.rootRef.current && c.rootRef.current.contains(e.target)) set(c, { hovered: true }); });
    passed.clear();
  }, { capture: true, passive: true });
  // (a finger does not hover: it presses, or it scrolls)
  function enter(c, e) { if (e.pointerType === 'touch') return; if (scrolled && at && e.clientX === at[0] && e.clientY === at[1]) passed.add(c); else set(c, { hovered: true }); }
  function leave(c) { passed.delete(c); if (c.state && c.state.input && c.state.input.hovered) set(c, { hovered: false }); }
  function drop(c) { passed.delete(c); if (c._offUp) c._offUp(); (c._rips || []).forEach(b => b.remove()); c._rips = []; c._endRipple = null; c._heldAs = null; }
  // a press's disc, drawn whole where it was pressed (part ripple), moved by the press and release steps
  function ripple(c, e, strength) {
    const el = (c.pressRef && c.pressRef.current) || c.rootRef.current; if (!el || !strength || !c.props.animate) return;   // pressRef: the part that shows a press, where it is not the whole
    const r = el.getBoundingClientRect(), k = el.offsetWidth / (r.width || 1);
    const w = el.offsetWidth, h = el.offsetHeight, within = (v, max) => Math.max(0, Math.min(max, v)), x = within((e.clientX - r.left) * k, w), y = within((e.clientY - r.top) * k, h);
    const R = Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y)));
    const box = document.createElement('span'), dot = document.createElement('span');
    box.style.cssText = 'position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none';
    dot.style.cssText = 'position:absolute;left:' + (x - R) + 'px;top:' + (y - R) + 'px;width:' + 2 * R + 'px;height:' + 2 * R + 'px;border-radius:50%;background:currentColor;opacity:' + strength + ';transform:scale(1)';
    dot.dataset.piece = 'ripple';
    box.appendChild(dot); el.appendChild(box);
    const release = c.props.animate.press(box, c.props.motions);
    if (!release) { box.remove(); return; }
    (c._rips = c._rips || []).push(box);
    c._endRipple = () => release().then(() => { box.remove(); c._rips = (c._rips || []).filter(b => b !== box); }, () => {});
  }
  const WAIT = 100, SLOP = 10, STOPS = 80;   // ms a finger stays before its press shows · px it may move · ms since a scroll moved
  function down(c, e) {
    e.stopPropagation();
    const v = view(c); if (!v.activatable) return;
    if (c._offUp) c._offUp();
    // a finger may be about to scroll: its press shows once it has stayed a moment, or on letting go, and not at all once it
    // moves away or scrolls, nor where it only stops a scroll
    const touch = e.pointerType === 'touch', x = e.clientX, y = e.clientY;
    if (touch && performance.now() - scrolledAt < STOPS) return;
    let shown = false;
    const show = () => { shown = true; set(c, { pressed: true }); ripple(c, { clientX: x, clientY: y }, look(c, 'pressed', v.status).ripple); };
    const end = () => { c._offUp(); if (!shown) return; set(c, { pressed: false }); if (c._endRipple) { c._endRipple(); c._endRipple = null; } };
    const up = () => { if (!shown) show(); end(); };
    const moved = m => { if (touch && m.pointerId === e.pointerId && Math.hypot(m.clientX - x, m.clientY - y) > SLOP) end(); };
    const timer = touch ? setTimeout(show, WAIT) : show();
    const on = { pointerup: up, pointercancel: end, pointermove: moved, 'touch-scroll': end };
    Object.entries(on).forEach(([k, f]) => window.addEventListener(k, f));
    c._offUp = () => { clearTimeout(timer); Object.entries(on).forEach(([k, f]) => window.removeEventListener(k, f)); c._offUp = null; };
  }
  // a picture of the pressed state (props.held) shows a whole press, its disc too, pressed in the middle
  function hold(c) {
    const el = c.rootRef.current; if (!el) return;
    const strength = look(c, 'pressed', view(c).status).ripple, b = el.getBoundingClientRect(), as = [b.width, b.height, strength].join();
    if (c._heldAs === as) return;
    drop(c); c._heldAs = as;
    ripple(c, { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }, strength);
  }
  // what the instance's own motion follows: called once it is drawn
  function drawn(c) {
    if (c.rootRef.current && c.props.id) c.rootRef.current.dataset.key = c.props.id;   // the focus command finds it by its key
    const a = c.props.animate; if (!a) return;
    a.change(c.rootRef.current, c.props.motions);
    a.change(c.rootRef.current, c.props.symbolMotions);   // its glyph fills as it is selected
    if (c.props.held) hold(c);
    if (c.phRef && c.phRef.current) a.loop(c.phRef.current, c.props.motions, 'placeholder', true);   // the placeholder form's
  }
  const place = id => String(id).slice(0, String(id).lastIndexOf(':'));   // a slot path without the control's own name
  function update(c, prev) {
    drawn(c);
    if (prev.id !== c.props.id) { drop(c); if (c.props.held) hold(c); if (Object.keys((c.state && c.state.input) || {}).length) c.setState({ input: {} }); }
    // another glyph turns in. A component with a motion of its own for that plays it when the same control's glyph changes;
    // any other plays the symbol's, also when the control in its place gives way to another (Play → Last)
    const p = c.props, own = !!(p.motions || {}).icon;
    if (prev.icon && p.icon && prev.icon !== p.icon && p.animate && (own ? prev.id === p.id : place(prev.id) === place(p.id))) p.animate.run(c.rootRef.current, own ? p.motions : p.symbolMotions, 'icon');
  }
  // a control is busy at once (it takes no press, and says so), but looks it only when that lasts longer than busyDelayMs: most
  // loading is over sooner, and would only flash
  function looks(c, v) {
    const busy = (v.status || []).includes('busy'), calm = () => look(c, v.state, v.status.filter(s => s !== 'busy'));
    if (!busy || c._busyId !== c.props.id) { clearTimeout(c._busyTimer); c._busyTimer = c._busyShown = null; c._busyId = busy ? c.props.id : null; }
    if (!busy || c._busyShown) return look(c, v.state, v.status);
    const vis = calm();
    if (!vis.busyDelayMs) return look(c, v.state, v.status);
    if (!c._busyTimer) c._busyTimer = setTimeout(() => { c._busyShown = true; if (c.rootRef.current) c.forceUpdate(); }, vis.busyDelayMs);
    return vis;
  }
  function base(c) {
    const v = view(c), vis = looks(c, v), a = vis.stateLayer || 0;
    const tint = vis.stateLayerColor && vis.stateLayerColor !== 'content' ? vis.stateLayerColor : 'currentColor';
    const mix = 'color-mix(in srgb, ' + tint + ' ' + Math.round(a * 1000) / 10 + '%, transparent)';
    const fire = e => { if (v.activatable && c.props.activate) c.props.activate(e); };
    return {
      vis, rootRef: c.rootRef, status: (v.status || []).join(' '), busy: (v.status || []).includes('busy'), disabled: !v.enabled, tab: v.enabled ? 0 : -1, label: c.props.label || '',
      layerShadow: 'inset 0 0 0 999px ' + (a ? mix : 'transparent'),
      outline: vis.focusRing ? vis.focusRingWidth + 'px solid ' + vis.focusRing : vis.focusRingWidth + 'px solid transparent', ringOffset: vis.focusRingOffset + 'px',
      radius: (vis.radius ?? 0) + 'px', op: (vis.contentOpacity ?? 1) * (+(c.props.dim ?? 1)), cur: vis.cursor || 'default',
      onClick: e => { e.stopPropagation(); fire(e); },
      onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fire(e); } },
      onPointerEnter: e => enter(c, e), onPointerLeave: () => leave(c),
      onPointerDown: e => down(c, e),
      onFocus: e => { if (e.target === e.currentTarget) set(c, { focused: true, focusVisible: !!(e.target.matches && e.target.matches(':focus-visible')) }); },
      onBlur: e => { if (e.target === e.currentTarget) set(c, { focused: false, focusVisible: false }); }
    };
  }
  // before the script loads: inert values (a component re-renders on 'dc-interactive-ready')
  const pending = c => ({ vis: {}, rootRef: c.rootRef, status: '', busy: false, disabled: true, tab: -1, label: c.props.label || '', layerShadow: 'none', outline: 'none', ringOffset: '0px', radius: '0px', op: 1, cur: 'default', onClick: () => {}, onKeyDown: () => {}, onPointerEnter: () => {}, onPointerLeave: () => {}, onPointerDown: () => {}, onFocus: () => {}, onBlur: () => {} });
  window.DCInteractive = { base, update, drawn, drop, pending };
  window.dispatchEvent(new Event('dc-interactive-ready'));
})();
