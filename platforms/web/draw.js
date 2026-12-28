// Backdrop Nav — web: contract nodes → the DCs that draw them (platform plumbing; NOTES decision 32).
// Which DC draws a hired free component comes from design and the platform manifest, not from a hand list: the nearest
// component up its extends chain that platforms/web.json implements, its DC named after it (frontLayer → FrontLayer) —
// so a variant the platform doesn't implement itself is drawn by its parent's DC. Each DC is fed:
//   the node's props (design prop names, clauses resolved) · nodeKey · component (the hired id, so a parent's DC can draw its variants)
//   · visuals (resolved for the node) · its interaction (only for components that extend interactive) · on (one handler per
//   event the node maps) · slots (each slot's nodes, drawn the same way) · motions (its design motions, by name)
//   · partVisuals and partMotions (those of each part another component draws) · stateVisuals (its visuals in each state design declares) · itemId (an item node's) · placeholderVisuals (a
//     placeholder item's) · symbolVisuals and symbolMotions (the symbol component's visuals on its surface, and its motions) · ixFor(spec) (interaction props for a piece the DC draws itself, e.g. a search field's clear button).
// A component whose options design draws as another component (ComponentDef.option: tabBar → tab) also gets optionProps:
// one per option, the option component's interaction (pressing it sends the node's option event — toggle, change or pick,
// whichever the node maps — with the option's value) and its visuals for the option's status.
// Platform context every DC gets too: transition (the timing of the engine's latest change: { surface, content, both, ms,
// ease }; NOTES decision 48 — later the motion player moves things itself), measure(name, px) (reports a size the engine's
// layout needs, e.g. the back layer's panel height), imageCss(ref) (an image reference as a CSS background), scroller
// (collapse-first scrolling for the node's scroll event: bind(el) makes el a scroll surface, forward(el, to?) passes wheel /
// touch on el to the surface the node scrolls (or the one in the ref to), offset() the native offset el should hold; platforms/web/scroll.js),
// rectOf(key) (where the control that sent that node's intent was, as a rectangle in the app frame; null when unknown),
// reorder(handle, visuals) (a movable row's: what drags it by its handle button; platforms/web/reorder.js), reduced (motion is
// to be reduced).
// Surface: a node sits on the nearest drawn ancestor whose component provides colour roles (design `provides`), unless that
// ancestor's visuals name another surface for the slot the node is in (<slot>Surface: the app bar's top row and sheet). A
// node with no such ancestor sits on the one its own design names (visual surface), else on itself.
// The shell supplies the context: how to resolve visuals, interaction and events. Nothing here has values of its own.

const pascal = id => id[0].toUpperCase() + id.slice(1);

// The controls intents were sent from, by node key (an intent's sentBy): sent(key, el) notes one as it sends, rectOf(key, frame)
// is where it was when first asked after that (what it opens stays put, though the control may since have gone), elementOf(key) is the control,
// focus(key) puts keyboard focus on the control of that key (core's focus command): the sender, or one the change draws (an
// open More's close). If a sender is gone once the screen has settled (it left with its page), focus goes to what is now on
// top where it was: the first control there, usually Back. measure(el, frame) → its rectangle in the frame.
const CONTROLS = '[tabindex]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]), select, a[href]';
const drawn = el => el.isConnected && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
const onTop = el => { const r = el.getBoundingClientRect(), x = r.width && r.height && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && el.contains(x); };
// once what the change draws is drawn and its motion has ended (endless animations aside)
const settled = f => requestAnimationFrame(function wait() {
  if (document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity)) requestAnimationFrame(wait); else f();
});
export function senderPlaces(measure) {
  const from = new Map();
  return {
    sent(key, el) {
      if (!key || !el) return;
      const around = []; for (let p = el.parentElement; p; p = p.parentElement) around.push(p);
      from.set(key, { el, around, rect: null });
    },
    rectOf(key, frame) {
      const x = from.get(key); if (!x) return null;
      if (!x.rect && x.el.isConnected && frame) x.rect = measure(x.el, frame);
      return x.rect;
    },
    elementOf(key) { const x = from.get(key); return x ? x.el : null; },
    focus(key) {
      // the control: the one that sent, while it is still drawn, else the one drawn under that key (data-key, interactive.js)
      const x = from.get(key), find = () => x && x.el.isConnected ? x.el : [...document.querySelectorAll('[data-key="' + CSS.escape(key) + '"]')].find(drawn);
      const now = find();
      if (now) now.focus({ preventScroll: true });   // a hidden control does not take it
      const then = document.activeElement;
      settled(() => {
        const at = document.activeElement;
        if (at !== then && at && at !== document.body) return;   // focus has moved on since
        const el = find();
        if (el && drawn(el)) return el.focus({ preventScroll: true });
        for (const a of x ? x.around : []) {
          const c = a.isConnected && [...a.querySelectorAll(CONTROLS)].find(e => drawn(e) && onTop(e));
          if (c) return c.focus({ preventScroll: true });
        }
      });
    },
  };
}

export function dcOf(specs, id, implemented) {
  for (let c = id; c; c = (specs.components[c] || {}).extends) if (implemented.includes(c)) return pascal(c);
  return null;
}

export function optionOf(specs, id) {
  for (let c = id; c; c = (specs.components[c] || {}).extends) if ((specs.components[c] || {}).option) return specs.components[c].option;
  return null;
}

export function extendsOf(specs, id, base) {
  for (let c = id; c; c = (specs.components[c] || {}).extends) if (c === base) return true;
  return false;
}

// an item component's placeholder form (design: placeholder.visuals), tokens resolved
const placeholderVisuals = (specs, id) => Object.fromEntries(Object.entries(((specs.components[id] || {}).placeholder || {}).visuals || {})
  .map(([k, x]) => { const d = x && x.default; return [k, d && d.token ? specs.tokens[d.token] : d]; }));

// ctx: { specs, implemented (the manifest's component ids), visuals(node, surface, extra?) → resolved visuals,
//   ix(node, surface, piece?) → interaction props (piece: { key, event, payload, component, variant, label } for a piece of the node),
//   motions(node) → its design motions by name, emit(node, event, payload, domEvent), transition() → the latest change's timing,
//   measure(node, name, px), image(ref) → CSS background, rectOf(key), scroller(node) → { bind(el), forward(el, to?), offset() },
//   reorder(handle, visuals) → { down(event), key(event) }, reduced }
// the state a node is drawn in, where design names the prop that says it (stateFrom: the front layer's position)
const stateOf = (specs, n) => { const f = (specs.components[n.component] || {}).stateFrom; return f && n.props[f] ? { state: n.props[f] } : undefined; };
const OPTION_EVENTS = ['toggle', 'change', 'pick'];
export function drawNode(n, ctx, surface) {
  if (!n || !n.component) return null;
  const kept = ctx.keep && ctx.keep.get(n);
  if (kept) return kept;
  const dc = dcOf(ctx.specs, n.component, ctx.implemented), own = surface || ctx.visuals(n).surface, on = own || n.component, inner = (ctx.specs.components[n.component] || {}).provides ? n.component : own;
  const props = { ...n.props, nodeKey: n.key, component: n.component, visuals: ctx.visuals(n, on, stateOf(ctx.specs, n)) };
  const states = (ctx.specs.components[n.component] || {}).states;
  if (states) props.stateVisuals = Object.fromEntries(states.map(st => [st, ctx.visuals(n, on, { state: st })]));
  if (n.contract === 'item') props.itemId = n.entity.data.id;
  if (n.props.placeholder) props.placeholderVisuals = placeholderVisuals(ctx.specs, n.component);
  // parts another component draws (design parts: part → drawer), for the DC that places that component's DC itself
  const parts = Object.entries((ctx.specs.components[n.component] || {}).parts || {}).filter(([, c]) => c);
  props.partVisuals = Object.fromEntries(parts.map(([part, c]) => [part, ctx.visuals({ component: c, variants: {} }, inner)]));
  props.partMotions = Object.fromEntries(parts.map(([part, c]) => [part, ctx.motions({ component: c })]));
  if (extendsOf(ctx.specs, n.component, 'interactive')) Object.assign(props, ctx.ix(n, on));
  props.on = Object.fromEntries(Object.keys(n.events || {}).map(ev => [ev, (payload, e) => ctx.emit(n, ev, payload, e)]));
  props.slots = Object.fromEntries(Object.entries(n.slots || {}).map(([k, v]) => [k, v.map(c => drawNode(c, ctx, props.visuals[k + 'Surface'] || inner)).filter(Boolean)]));
  props.motions = ctx.motions(n);
  props.animate = ctx.animate;
  props.symbolVisuals = ctx.visuals({ component: 'symbol', variants: {} }, inner);   // the symbol component's look on this surface, for glyphs a DC draws
  props.symbolMotions = ctx.motions({ component: 'symbol' });
  props.ixFor = piece => ({ ...ctx.ix(n, inner, { key: n.key + '/' + piece.key, ...piece }), symbolVisuals: props.symbolVisuals, symbolMotions: props.symbolMotions });
  props.measure = (name, px) => { if (ctx.measure) ctx.measure(n, name, px); };
  props.reduced = !!ctx.reduced;
  props.imageCss = ctx.image || (x => x || 'transparent');
  props.rectOf = key => ctx.rectOf ? ctx.rectOf(key) : null;
  props.scroller = n.events && n.events.scroll && ctx.scroller ? ctx.scroller(n) : null;
  props.reorder = (n.slots || {}).move && ctx.reorder ? ctx.reorder : null;
  const opt = optionOf(ctx.specs, n.component), ev = OPTION_EVENTS.find(e => n.events && n.events[e]);
  if (opt && Array.isArray(n.props.options)) {
    props.optionProps = n.props.options.map(o => ({ ...ctx.ix(n, inner, { key: n.key + '/' + o.value, event: ev, payload: o.value, component: opt, variant: {}, label: o.label }),
      visuals: ctx.visuals({ component: opt, variants: {} }, inner, { status: o.selected ? ['selected'] : [] }) }));
  }
  const drawn = { key: n.key, contract: n.contract, variants: n.variants || {}, dc, is: { [dc]: true }, shown: n.shown !== false, surface: on, props };
  if (ctx.keep) ctx.keep.set(n, drawn);
  return drawn;
}

// While a page's bar collapses under a scroll, only the bar, the layers it moves and what floats on their edge change. The
// rest is kept as it was last drawn, and its components are not drawn again. next(moving) starts a drawing (moving: such a
// one; moves: the contracts that change in it); get and set are drawNode's; settle(Host) makes a component whose props are all the same skip
// a drawing (Host: the class every DC is drawn by).
export function createKeep() {
  let all = new Map(), moves = null;
  const still = n => !moves.includes(n.contract);
  const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(x => a[x] === b[x] || (x === '__hostStyle' && JSON.stringify(a[x]) === JSON.stringify(b[x]))); };
  return {
    next(moving) { moves = moving; if (!moving) all = new Map(); },
    get: n => (moves && still(n) && (all.get(n.key) || {}).drawn) || null,
    set(n, drawn) { all.set(n.key, { n, drawn }); },
    node: key => { const was = moves && all.get(key); return was && still(was.n) ? was.n : null; },   // for contractTree, which then need not build it
    settle(Host, React) {
      const P = Host.prototype, render = P.render;
      P.shouldComponentUpdate = function (props, state) { return !(moves && state === this.state && same(props, this.props)); };
      // each DC tells those in it which DCs they are in (a context, support.js), as a new list in every drawing, which would draw them
      // all again: the same list is told as the same one
      P.render = function () {
        const host = render.call(this), [error, told] = [].concat(host.props.children), list = told && told.props && told.props.value;
        if (!Array.isArray(list)) return host;
        if (!this.__told || this.__told.join() !== list.join()) this.__told = list;
        return this.__told === list ? host : React.cloneElement(host, null, error, React.cloneElement(told, { value: this.__told }));
      };
    },
  };
}
