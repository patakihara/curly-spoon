// Backdrop Nav — web: what the shell (Backdrop Nav Skeleton) and the Components page's examples (examples.js) share: the
// simulated devices, loading the modules, and the drawing of the contract tree (model → tree → draw.js → App's props).

export const PHONE_H = 720;
export const DEVICES = {
  phone:   { label: 'Phone 360',    width: 360,  touch: true },
  tablet:  { label: 'Tablet 720',   width: 720,  touch: true },
  window:  { label: 'Window 720',   width: 720,  touch: false },
  desktop: { label: 'Desktop 1100', width: 1100, touch: false }
};
export const underIndex = st => { for (let i = st.length - 1; i >= 0; i--) if (st[i].page.config.kind === 'backdrop') return i; return 0; };
const SHELL_ACTIONS = ['copyLink'];   // shell actions this mockup implements (§20)
const INERT = {};   // not a control: an instance without resolve renders disabled

// load(path) → a module; read(path) → a file's text
export async function loadModules(load, read) {
  const [M, SM, Pl, P, IX, O, DL, CP, K, DR, SC, ST, RO, web, App] = await Promise.all([load('./core/navigation.js'), load('./app/fake-backend.js'), load('./core/player.js'), load('./core/layout.js'), load('./core/interaction.js'), load('./design/overrides.js'), load('./design/load.js'), load('./core/compose.js'), load('./core/contracts.js'), load('./platforms/web/draw.js'), load('./platforms/web/scroll.js'), load('./platforms/web/steps.js'), load('./platforms/web/reorder.js'), read('platforms/web.json').then(JSON.parse), load('./app/load-app.js')]);
  const [comp, appCfg, fileSpecs] = await Promise.all([App.loadComposition(read), App.loadApp(read), DL.loadDesignRaw(p => read('design/' + p))]);   // raw design; edits patch it, then extends is resolved
  const S = { ...SM, ...SM.bind(appCfg) };
  let design = DL.resolveExtends(fileSpecs);
  try { design = DL.resolveExtends(O.applySpecs(fileSpecs, JSON.parse(localStorage.getItem(O.PATCH_KEY) || 'null'))); } catch (e) {}
  return { M, S, Pl, P, IX, O, DL, CP, K, DR, SC, ST, RO, web, comp, design, fileSpecs };
}

// The drawing's methods, given to a host (drawingOn). The host holds: model, player, dataSrc, design, darkDevice, comp,
// fileComp, the modules (CP, K, DR, DL, P, IX, O, S), web, keep, measured, places, reorder, steps, phoneRef, state.layout,
// props.peek; and the platform's own: runAction, measure, scrollerFor, frontPlatform, appPagePlatform, coverSlot, focus.
const Drawing = {
  // the design under the preferences (theme, text size)
  get specs() { return this.model ? this.DL.forPrefs(this.design, this.model.getState().prefs, this.darkDevice.matches) : this.design; },
  get reduced() { return !!(this.model && this.ms.prefs.reducedMotion); },
  get ms() { return this.model.getState(); },
  cur() {
    const s = this.ms, stack = s.decks[s.activeDeck].stack, ui = underIndex(stack);
    return { s, stack, ui, ps: stack[ui].page, top: stack[stack.length - 1] };
  },
  // a drawn node with more props
  put(n, props) { return { ...n, props: { ...n.props, ...props } }; },
  measuredFor(ps) { return this.measured[ps.config.id] || {}; },

  // ── model access ───────────────────────────────────────
  // 18.0: sizes come from design through composition (a look per env); what to draw comes from the contract tree
  newModel(d) { return this.M.createModel(this.S.config, { width: d.width, touch: d.touch }, this.dataSrc, this.player, this.P.sizes(this.CP.lookAt(this.specs, this.comp, { layout: 'wide' }))); },
  // the composition with the Tokens page's unsaved hire edits over it (design/overrides.js applyHires)
  patchedComp() { let p = null; try { p = JSON.parse(localStorage.getItem(this.O.PATCH_KEY) || 'null'); } catch (e) {} return { ...this.fileComp, hires: this.O.applyHires(this.fileComp.hires, p) }; },
  look() { return this.CP.lookAt(this.specs, this.comp, this.lenv()); },
  tree() { return this.K.contractTree(this.model, this.specs, this.comp, { look: this.look(), measured: this.measured, peek: this.props.peek ?? 0, data: this.dataSrc, kept: this.keep.node }); },

  // ── geometry (view) ────────────────────────────────────
  // sizes come from layout (config + design tokens); the shell keeps none of its own
  geometry() {
    const D = DEVICES[this.state.layout], g = this.pgeom();
    this.G = { PW: D.width, PH: g.height, touch: D.touch, layout: this.model.query.layoutClass(this.ms, this.model.config), side: g.side, RAIL: g.railWidth, CW: g.contentWidth, H: g.contentHeight, coveredBottom: g.coveredBottom };
  },
  pgeom() { return this.P.geometry(this.ms, this.model.config, this.model.query, this.look()); },
  lenv() { return this.P.env(this.ms, this.model.config, this.model.query); },
  frontLayerView(ps) { return this.P.frontLayer(ps, this.pgeom(), this.look(), { measured: this.measuredFor(ps) }, this.props.peek ?? 0); },

  // ── §20 interactive components: props for one placed instance (state lives in the instance, keyed by id = node key)
  ix(id, action, run, o = {}) {
    const comp = o.component || 'button', T = this.specs.tokens, surface = o.surface, variant = o.variant || {};
    return {
      id, label: o.label || '', dim: o.op ?? 1,
      resolve: input => this.IX.resolveInteraction(action, input, { model: this.model, player: this.player, shellActions: SHELL_ACTIONS }, o.facts),
      look: (st, status) => this.P.resolveVisuals(this.specs, comp, st, { surface, variant, over: o.over, env: this.lenv(), status, page: o.page || null }),
      activate: run || undefined,
      motions: this.motionsOf(comp), animate: this.steps.own
    };
  },
  // a component's motions by name: their steps, worked out once for the same specs and motion preference
  motionsOf(comp) {
    const specs = this.specs, prefs = this.model ? this.ms.prefs : {}, calm = !!prefs.reducedMotion;
    if (!this.motions || this.motions.specs !== specs || this.motions.calm !== calm) this.motions = { specs, calm, of: {} };
    return this.motions.of[comp] || (this.motions.of[comp] = this.motionSteps(comp, prefs));
  },
  motionSteps(comp, prefs) {
    const M = (this.specs.components[comp] || {}).motion || {};
    return Object.fromEntries(Object.keys(M).map(k => [k, this.P.componentSteps(this.specs, comp, k, prefs)]));
  },
  // ── contract nodes (core/contracts.js): the action a node's event sends, its interactive props
  actOf(n, ev = 'press', payload) { const f = n && n.events && n.events[ev], i = f ? f(payload) : null; return !i ? null : i.action ? i.action : { nav: i }; },
  nix(n, o = {}) {
    if (!n || !n.component) return INERT;
    const a = o.action !== undefined ? o.action : this.actOf(n, o.event || 'press', o.payload);
    return this.ix(o.key || n.key, a, o.run || (e => this.runAction(a, e)), { component: o.component || n.component, variant: o.variant || n.variants, over: o.component && o.component !== n.component ? null : n.hireVisuals, facts: { checked: n.given.props.checked }, label: o.label ?? (n.props.label || n.given.props.label || n.props.text || n.props.title || n.given.props.title || ''), surface: o.surface, page: n.page });
  },
  // a node drawn by its DC (platforms/web/draw.js): props, visuals, interaction, events and slots, on the given surface
  drawn(n) { return this.DR.drawNode(n, { keep: this.keep, specs: this.specs, implemented: this.web.implements, visuals: (x, sf, extra) => this.vis(x, { surface: sf, ...(extra || {}) }), ix: (x, sf, piece) => this.nix(x, { surface: sf, ...(piece || {}) }),
    motions: x => this.motionsOf(x.component), animate: this.steps.own, emit: (x, ev, payload, e) => this.runAction(this.actOf(x, ev, payload), e),
    reduced: this.reduced, measure: (x, name, px) => this.measure(x, name, px), image: this.S.imageCss, rectOf: k => this.places.rectOf(k, this.phoneRef.current), scroller: x => this.scrollerFor(x),
    reorder: (handle, visuals) => this.reorder.bind(handle.props.on.press, visuals) }); },
  vis(n, extra = {}) { return n && n.component ? this.P.resolveVisuals(this.specs, n.component, extra.state || 'enabled', { variant: n.variants || {}, over: n.hireVisuals, env: this.lenv(), ...extra }) : {}; },

  // ── the app: the tree's root as App takes it, each node with what only the platform has (geometry() first) ──
  // a backdrop page's front layer and an app-bar page
  frontVals(F, ps, bottom, covered) {
    return this.put(F, { visuals: this.frontLayerView(ps).visual,   // its visuals in the state of its position (Layout)
      covered, bottom, reduced: this.reduced, ...this.frontPlatform(ps) });
  },
  appPageVals(n, page, bottom) { return this.put(n, { width: this.G.CW, bottom, ...this.appPagePlatform(page) }); },
  // fill: the backdrop's fill where it is not the back layer's own → { props, backFill }
  arrange(TR, fill) {
    const { ps, top } = this.cur(), APP = this.drawn(TR), slots = { ...APP.props.slots };
    const bottom = this.G.PH - this.G.H, covered = top.page.config.kind === 'appBar';
    // the backdrop page (under the app-bar page that covers it, else the deck's) and its front layer
    const at = covered ? 'under' : 'deck', BP = slots[at][0], BS = BP.props.slots;
    // the phone's fill behind the screen is the back layer's
    const backFill = fill || (BS.back[0].props.visuals || {}).fill || 'transparent';
    slots[at] = [this.put(BP, { onPress: () => this.focus(this.ms.activeDeck), fill,
      slots: { ...BS, front: [this.frontVals(BS.front[0], ps, bottom, covered)] } })];
    if (covered) slots.deck = [this.appPageVals(slots.deck[0], top.page, bottom)];
    // core lays out from the start and end sides (the rail, a side sheet beside the content); here is where they become left and right
    const dir = APP.props.dir, start = this.G.RAIL, end = this.G.PW - this.G.RAIL - this.G.CW;
    const insets = { start, end, ...(dir === 'rtl' ? { left: end, right: start } : { left: start, right: end }) };
    // the layers: the sheet layer's frame and what covers its bottom; the others, which layer each is and the sides it leaves free
    const layerIds = Object.fromEntries(TR.layers.map(n => [n.key, n.entity.config.id])), frame = { width: this.G.PW, height: this.G.PH };
    slots.layers = (slots.layers || []).map(n => { const id = layerIds[n.key], onFocus = () => this.focus(id);
      return this.put(n, n.contract === 'sheetLayer' ? { ...frame, bottom, onFocus } : { ...frame, layerId: id, insets, dir, onFocus }); });
    slots.overlays = (slots.overlays || []).map(n => n.dc === 'Snackbar' ? this.put(n, { insets, width: this.G.PW, bottom: this.G.coveredBottom }) : n);
    // the covers: launch splash (AppConfig.launch) and sign-in gate
    slots.splash = this.coverSlot(slots, 'splash', { fill });
    slots.gate = this.coverSlot(slots, 'gate', {});
    return { props: { ...APP.props, slots, insets }, backFill };
  }
};
export const drawingOn = host => Object.defineProperties(host, Object.getOwnPropertyDescriptors(Drawing));
