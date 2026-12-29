// Backdrop Nav — CONTRACT TREE (18.0)
// Pure: state + config + composition + design (+ shell measurements) → the drawn objects of this moment, as nodes.
// A node is one drawn object and its schema (api/contracts.js): what its holder gave it (needs), the thing itself (entity),
// what it offers the component (given), and what composition hired to draw it — the free component, its props (clauses
// resolved), its slots (filled with child nodes) and its events (each an intent, or the config's own action).
// The platform walks the tree and draws node.component with node.props.
//
// given.props are read off the schema's paths, and each held node's needs off its slot's gives paths: nothing is filled
// in beside the schema. A path to a rule hands over its answer, and null where nothing is written.
//
//   contractTree(model, specs, composition, opts) → ContractTree: the app's node, its slots also under their own names
//   opts = { look (compose.js lookAt), measured: { <pageId>: { panel } }, peek: number, data: DataSource }
//   Node = { key, contract, at, page, needs, entity, given: { props, slots }, hire, component, variants, props, slots, events, shown? }
//   shown: false on an item whose when does not hold (lists keep it, so a platform can fade it in and out)
//   events: { <event>: payload → Intent | { action: Actions } | null } — every intent carries sentBy, the node's key

import { placementFor, hireOf, freeComponent } from './compose.js';
import * as Layout from './layout.js';
import { moreControls, backRows, newPageState, deckPageKey, overlayKey, slotKey, buttonKey } from './navigation.js';
import { filledRows } from './buttons.js';
import { resolvedSchemas } from '../api/contracts.js';

const SCHEMAS = resolvedSchemas();
// a schema path ('needs.title', 'config.header', 'computed.view.state') in one node's needs and entity.
// held: the config of the thing a slot gives to — $key reads the entry it names, from the first path whose key it has
const read = (src, paths, held = {}) => {
  const path = [].concat(paths).find(p => !p.includes('$') || held[p.split('$')[1]] != null);
  return path && path.split('.').reduce((x, k) => x == null ? x : x[k[0] === '$' ? held[k.slice(1)] : k], src);
};
// written as a rule, to be answered (PropValue, a template's title)
const isRule = x => x !== null && typeof x === 'object' && !Array.isArray(x) && ['bind', 'derived', 'text', 'if', 'from'].some(k => k in x);
// an action as a node sends it: its intents say which node
const sentFrom = (a, key) => Array.isArray(a) ? a.map(x => sentFrom(x, key)) : a && a.nav ? { ...a, nav: { ...a.nav, sentBy: key } } : a && a.player ? { ...a, player: { ...a.player, sentBy: key } } : a;

export function contractTree(model, specs, composition, opts = {}) {
  const s = model.getState(), c = model.config, q = model.query, look = opts.look, data = opts.data || model.data;
  const kept = opts.kept || (() => null);   // key → a node known not to have changed since it was last built (the platform's), taken as it is
  const env = Layout.env(s, c, q), g = Layout.geometry(s, c, q, look);
  const text = id => q.text(s, c, id);
  const val = (v, page, scope) => q.value(s, c, v, page, scope);
  const holds = (it, page, scope) => !it.when || q.condition(s, c, it.when, page, scope);
  // what a button's $item is: the row's item, a menu's, else what opened the page
  const itemOf = ctx => ctx.item ?? (ctx.page?.opener && val({ bind: '$opener' }, ctx.page));
  // a button that would open a menu with nothing in it is not drawn
  const offers = (cfg, page, scope) => {
    const o = cfg.action?.nav?.type === 'openOverlay' ? cfg.action.nav.overlay : null;
    if (!o || o.kind !== 'menu') return true;
    const item = o.item === undefined ? scope.item : q.resolved(o.item, page, scope);
    return o.items.some(it => holds(it, page, { item }));
  };
  // an item's words (ItemText, or several parts) and its badge, in the app's language
  const words = x => Array.isArray(x) ? x.map(words).filter(Boolean).join(' · ') : x && typeof x === 'object' ? text(x) : x;
  const badgeView = B => ({ tone: B.tone, icon: B.icon, label: text(B.label), short: B.short ? text(B.short) : null });
  const pageIdOf = page => page ? Layout.pageId(page) : null;
  const player = q.playerView() || null;
  // the answer of a value, on a page: null where none is written; a rule answers in text, empty where it finds nothing to say
  const answer = (x, page, scope) => {
    if (x === undefined) return null;
    if (!isRule(x)) return x;
    const v = val(x, page, scope);
    if (v && /\.image$/.test(x.bind || '')) return v;   // a picture, or the several a cover is made of: as they are
    if (/^\$(opener|item|player)\./.test(x.bind || '') && v) {   // an item's words and badge, worded
      if (v.tone) return badgeView(v);
      if (v.text || Array.isArray(v)) return words(v);
    }
    return v == null || typeof v === 'object' && !Array.isArray(v) ? '' : typeof v === 'number' ? String(v) : v;
  };

  // ── a node: needs (of what its holder gives, those its schema asks for) and entity → given; placement → hire → free
  // component; props and events from the hire's clauses (implied where names match). fill(give, press) → its slots' nodes,
  // where give(slot, held) is what that slot gives a node in it (held: that node's config) and press(slot, …) is the button
  // that slot holds: the one at its path, none while its `while` does not hold
  function node(contract, key, ctx, gifts, entity, fill = () => ({}), extra = {}) {
    const X = SCHEMAS[contract], needs = {};
    for (const k of Object.keys(X.needs)) { const name = k.replace('?', ''); if (gifts[name] !== undefined) needs[name] = gifts[name]; }
    const src = { needs, ...entity };
    const on = extra.on || ctx.page, value = (p, held) => answer(read(src, p, held), on, extra.scope);   // on: the page rules are answered on
    const props = Object.fromEntries(Object.entries(X.contract.props).map(([k, p]) => [k, value(p)]));
    const give = (slot, held) => Object.fromEntries(Object.entries(X.contract.slots[slot].gives).map(([k, p]) => [k, value(p, held)]));
    const press = (slot, at, bctx, here) => {
      const { from, while: when } = X.contract.slots[slot];
      return when && !read(src, when) ? null : buttonNode(read(src, from), slotKey(at, slot), bctx, here);
    };
    const slots = Object.fromEntries(Object.entries(fill(give, press)).filter(([, v]) => v));
    const at = { contract, page: pageIdOf(ctx.page), within: ctx.within, env, ...extra.at };
    const hn = placementFor(composition, at), h = hn ? hireOf(composition, hn) : null;
    const n = { key, contract, at, page: ctx.page || null, needs, entity, given: { props, slots }, hire: h ? h.name : hn === null ? null : undefined, component: h ? h.hires : null, variants: {}, props: {}, slots: {}, events: {} };
    if (h) dress(n, h, ctx, extra);
    return n;
  }
  function dress(n, h, ctx, extra) {
    const fc = freeComponent(specs.components, h.hires) || { props: {}, slots: [], events: [] };
    n.variants = { ...(fc.picks || {}), ...(h.picks || {}) };   // the settings in force: its component's picks and the hire's
    const tok = name => specs.tokens[name], given = n.given.props;
    for (const prop of Object.keys(fc.props)) {
      const cl = h.clauses.find(x => x.prop === prop);
      n.props[prop] = !cl ? given[prop]
        : 'cases' in cl ? tok(((cl.cases.find(k => k.equals === String(given[cl.from])) || {}).token))
        : 'from' in cl ? given[cl.from] ?? (cl.orText ? text(cl.orText) : given[cl.from])
        : 'token' in cl ? tok(cl.token)
        : 'text' in cl ? text(cl.text) : undefined;
    }
    for (const ev of fc.events) {
      const cl = h.clauses.find(x => x.event === ev); if (!cl) continue;
      n.events[ev] = payload => {
        const r = intentFor(n, cl.send, payload, ctx, extra, cl);
        // a menu's item closes its menu once its action has run
        return !r ? r : 'action' in r ? { action: sentFrom(ctx.menu ? [].concat(r.action, { nav: { type: 'closeOverlay', id: ctx.menu } }) : r.action, n.key) } : { ...r, sentBy: n.key };
      };
    }
    // slots: written fills (a schema slot, items picked from it, other hires on this same node), else the slot of the same name
    const picked = new Set(), held = name => [].concat(n.given.slots[name] || []);
    const fills = h.clauses.filter(x => 'slot' in x);
    const pickFrom = (list, sel) => sel.rest ? null : list.filter(m => (!sel.kind || m.at.kind === sel.kind) && (!sel.name || m.at.name === sel.name));
    for (const cl of fills) for (const src of cl.fill) if ('from' in src && src.pick) { const L = held(src.from); src.pick.forEach(sel => (pickFrom(L, sel) || []).forEach(m => picked.add(m))); }
    for (const slot of fc.slots) {
      const cl = fills.find(x => x.slot === slot);
      if (!cl) { if (slot in n.given.slots) n.slots[slot] = held(slot); continue; }
      n.slots[slot] = cl.fill.flatMap(src => {
        if ('hire' in src) { const o = hireOf(composition, src.hire); if (!o) return []; const m = { ...n, key: n.key + '#' + src.hire, hire: o.name, component: o.hires, variants: {}, props: {}, slots: {}, events: {} }; dress(m, o, ctx, extra); return [m]; }
        const L = held(src.from);
        if (!src.pick) return L;
        return src.pick.flatMap(sel => sel.rest ? L.filter(m => !picked.has(m)) : pickFrom(L, sel));
      });
    }
  }

  // following is the sheet's of the page the action sits on
  const followsOn = (pid, a) => Array.isArray(a) ? a.map(x => followsOn(pid, x)) : a.nav && a.nav.type === 'setFollow' ? { nav: { ...a.nav, page: pid } } : a;
  // what choosing a value on a control does: its preference or param takes it, and the control's own action runs
  function chosen(config, page, value, apply) {
    const pref = config.pref, v = pref && c.prefs[pref].type === 'number' ? +value : value;
    if (!pref && !config.bind) return null;
    const set = pref ? { type: 'setPrefs', prefs: { [pref]: v } } : { type: 'setParams', values: { [config.bind]: v }, page: page.config.id, ...(apply ? { apply: true } : {}) };
    return config.action ? { action: [{ nav: set }].concat(q.resolved(config.action, page, { value: v })) } : set;
  }
  const actionsOf = r => 'action' in r ? r.action : { nav: r };

  // ── intents: what a node's event sends ('action': the config's own action, or an item's open / itemAction)
  function intentFor(n, send, payload, ctx, extra, cl) {
    const page = ctx.page, pid = page ? page.config.id : undefined, { config, data: item, computed } = n.entity, given = n.given.props;
    switch (send) {
      case 'action': {
        if (n.contract === 'item') return item.opens ? { type: 'open', item, origin: ctx.origin } : n.needs.itemAction && !computed.placeholder && !item.note ? { action: followsOn(pid, q.resolved(n.needs.itemAction, page, { item })) } : null;
        if (!config.action) return null;
        // a movable row's handle: payload is the place it is moved to, among those it can move among
        const P = ctx.place, move = P ? { id: ctx.item.id, from: P.position - 1, to: payload, over: P.items[payload] } : undefined;
        const a = q.resolved(config.action, page, { ...extra.scope, move });
        // a button that opens an item (a link) opens it from where it sits
        const nav = a.nav && a.nav.type === 'open' && !a.nav.origin ? { ...a.nav, origin: ctx.origin } : null;
        return { action: nav ? { nav } : followsOn(pid, a) };
      }
      case 'setParams': {
        if (n.contract === 'switch') return computed.next == null ? null : { type: 'setParams', values: { [config.param]: computed.next }, page: pid };
        if (n.contract === 'find') return { type: 'setParams', values: { [config.param]: payload }, page: pid };
        if (n.contract !== 'paramControl') return null;
        return chosen(config, page, payload, cl.apply);
      }
      // a control's choices as a menu, the chosen one ticked; choosing one does what the control's change does
      case 'openOverlay': {
        if (n.contract !== 'paramControl') return null;
        const items = computed.options.map(o => ({ kind: 'button', name: 'choice', id: o.value, label: o.label, checked: o.selected, action: actionsOf(chosen(config, page, o.value, true)) }));
        return { type: 'openOverlay', overlay: { id: 'choice', kind: 'menu', blocking: true, items } };
      }
      case 'toggleParam': return n.contract === 'paramControl' ? { type: 'toggleParam', name: config.bind, option: String(payload), page: pid } : null;
      case 'applyParams': return n.contract === 'paramControl' ? { type: 'applyParams', names: [config.bind], page: pid } : null;
      case 'editParam': return n.contract === 'paramControl' && config.bind ? { type: 'editParam', name: config.bind, editing: !!payload, page: pid } : null;
      case 'discardParams': return n.contract === 'paramControl' ? { type: 'discardParams', names: [config.bind], page: pid } : null;
      case 'seek': return { action: { player: { type: 'seek', positionMs: +payload || 0 } } };
      case 'toggleExpanded': return { type: 'toggleExpanded' };
      case 'setFollow': return { type: 'setFollow', follow: !!payload, page: pid };
      case 'scroll': {   // a header's detail scrolls the surface below it: the back layer's panel while revealed, else the content; a back layer's own scroll is its panel's
        const panel = n.contract === 'backLayer' || n.contract === 'header' && page && page.config.kind === 'backdrop' && page.back.expanded && ((page.config.back.panel || []).length || (page.back.openMore || []).length);
        return { type: 'scroll', top: Math.max(0, +payload || 0), ...(panel ? { surface: 'panel' } : {}) };
      }
      case 'openLayer': return { type: 'openLayer', layer: config.id };
      case 'closeLayer': return { type: 'closeLayer', layer: config.id };
      case 'closeOverlay': return { type: 'closeOverlay', id: config.id, result: payload };   // this overlay, not whichever is on top
      case 'switchDeck': return { type: given.selected ? 'reselectDeck' : 'switchDeck', deck: given.deck };
      case 'reselectDeck': return { type: 'reselectDeck', deck: given.deck };
    }
    return null;
  }

  // ── what the things on a page are given of it: what each param is, its value (pending where one waits), which are pending
  const paramsOf = page => ({
    specs: page.config.params || {},
    prefs: c.prefs,
    values: Object.fromEntries(Object.keys(page.config.statePolicy.params || {}).map(k => [k, q.value(s, c, { bind: 'pending.' + k }, page)])),
    pending: Object.keys(page.pending || {}),
  });
  // is the local search open (FindState): content scrolled and not closed, or opened, or its text not empty
  const findOpen = (page, items) => {
    const it = items.find(x => x.kind === 'find'); if (!it) return false;
    const app = page.config.kind === 'appBar', F = (app ? page.find : page.front.find) || { opened: false, closed: false };
    const scrolled = +(app ? page.scroll : page.front.scroll) > 0;
    return (scrolled && !F.closed) || F.opened || String(paramOf(page, it.param) ?? '') !== '';
  };

  // a button whose action is a rule (IfActions) has the action that holds now
  const acting = (cfg, page, scope) => cfg.action && 'if' in cfg.action ? { ...cfg, action: q.condition(s, c, cfg.action.if, page, scope) ? cfg.action.then : cfg.action.else } : cfg;

  // ── a button in a slot (none where it is not written or its when does not hold); here: what its binds read as $here
  function buttonNode(cfg, key, ctx, here = {}) {
    if (!cfg) return null;
    const scope = { item: itemOf(ctx), place: ctx.place, here: { page: ctx.page ? ctx.page.config.id : undefined, ...here } };
    if (!holds(cfg, ctx.page, scope) || !offers(cfg, ctx.page, scope)) return null;
    return node('button', buttonKey(key, cfg.name), ctx, {}, { config: acting(cfg, ctx.page, scope), computed: {} }, undefined, { at: { kind: 'button', name: cfg.name }, scope });
  }

  // ── items: header items, body items, actions, navigation items, overlay items
  const paramOf = (page, name) => page ? q.value(s, c, { bind: 'params.' + name }, page) : undefined;
  function itemNode(it, key, ctx, gifts) {
    if (it.kind === 'button') it = acting(it, ctx.page, { item: itemOf(ctx) });
    const page = ctx.page, k = key + ':' + it.name + (it.id ? '.' + it.id : ''), at = { kind: it.kind, name: it.name };
    const make = (computed = {}, extra = {}) => node(it.kind, k, ctx, gifts, { config: it, computed }, undefined, { at, ...extra });
    switch (it.kind) {
      case 'button': return make({}, { scope: { item: itemOf(ctx) } });
      case 'text': return make();
      case 'logo': return make({ playing: !!(player && player.status === 'playing') });
      case 'switch': {
        const options = q.paramOptions(s, c, page, it.param) || [], v = paramOf(page, it.param), ix = options.findIndex(o => o.value === v);
        return make({ value: v ?? null, next: options.length ? options[(ix + 1) % options.length].value : null, options });
      }
      case 'find': {
        const here = { placeholder: answer(it.placeholder, page) };
        return node('find', k, ctx, gifts, { config: it, computed: { value: String(paramOf(page, it.param) ?? '') } },
          (give, press) => ({ openFind: press('openFind', k, inside(ctx, 'find'), here), closeFind: press('closeFind', k, inside(ctx, 'find'), here) }), { at });
      }
      case 'paramControl': return paramControlNode(it, k, ctx, gifts, at);
      case 'detail': return detailNode(it.detail, k, ctx, gifts, at);
      case 'seek': {
        const cur = player && player.current;
        return make({ positionMs: player ? +player.positionMs || 0 : 0, durationMs: cur ? cur.durationMs ?? null : null });
      }
    }
    return null;
  }
  const detailNode = (d, key, ctx, gifts, at = {}) => node('detail', key, ctx, gifts, { config: d },
    (give, press) => ({ link: press('link', key, inside(ctx, 'detail')) }), { at });
  // every item, each with shown (its when holds): a platform keeps hidden ones drawn so they can fade in and out
  const items = (list, key, ctx, gifts) => (list || []).map(it => {
    const n = itemNode(it, key, ctx, typeof gifts === 'function' ? gifts(it) : gifts), scope = { item: itemOf(ctx) };
    if (n) n.shown = holds(it, ctx.page, scope) && (it.kind !== 'button' || offers(it, ctx.page, scope));
    return n;
  }).filter(Boolean);
  const inside = (ctx, contract) => ({ ...ctx, within: [contract, ...ctx.within] });

  // a Source: a list, or a data source with params (values resolved on the page)
  const sourceItems = (src, page) => Array.isArray(src) ? src : src && src.dataSource ? (data.get(src.dataSource, Object.fromEntries(Object.entries(src.params || {}).map(([n, v]) => [n, val(v, page)]))).items || []) : [];

  // a control whose options come from data that could not be had (offline with nothing saved, or failed) is left out
  const unavailable = (cfg, page) => {
    if (cfg.pref) return false;
    const src = cfg.options || ((page.config.params || {})[cfg.bind] || {}).options;
    if (!src || !src.dataSource) return false;
    const d = data.get(src.dataSource, Object.fromEntries(Object.entries(src.params || {}).map(([n, v]) => [n, val(v, page)])));
    return d.status === 'error' && !(d.items || []).length;
  };

  // ── headers: the back layer's, an app-bar page's, the peek's
  function headerNode(H, key, ctx, gifts) {
    const w = inside(ctx, 'header');
    return node('header', key, ctx, { title: null, progress: 0, ...gifts }, { config: H }, give => ({
      items: items(H.items, key + '.items', w, it => give('items', it)),
      detail: H.detail ? detailNode(H.detail, key + '.detail', w, give('detail')) : null,
    }));
  }

  // ── param controls: one control for one page param; rows of them (only those whose when holds)
  const textOf = (l, fallback) => typeof l === 'object' && l ? text(l) : l == null ? fallback : String(l);
  // what a control shows: a page param (bind) or a preference (pref): its spec and its name
  const specOf = (page, cfg) => cfg.pref ? c.prefs[cfg.pref] : (page.config.params || {})[cfg.bind] || {};
  const labelOf = (page, cfg) => { const spec = specOf(page, cfg); return spec.label != null ? String(val(spec.label, page) ?? '') : null; };
  function paramControlNode(cfg, key, ctx, gifts, at = {}) {
    const page = ctx.page, name = cfg.pref || cfg.bind, spec = specOf(page, cfg);
    const value = cfg.pref ? s.prefs[name] : val({ bind: 'pending.' + name }, page) ?? null, many = spec.type === 'choices';
    const fetched = cfg.options ? sourceItems(cfg.options, page) : null;
    const raw = fetched ? fetched.map(o => ({ value: String(o.value), label: textOf(o.label, String(o.value)) })) : cfg.pref ? (spec.options || []).map(o => ({ value: o.value, label: textOf(o.label, String(o.value)) })) : q.paramOptions(s, c, page, name) || [];
    const options = raw.map(o => ({ value: o.value, label: o.label, selected: many ? Array.isArray(value) && value.includes(o.value) : String(value) === String(o.value) }));
    const computed = { value, options, pending: !!(!cfg.pref && page.pending && name in page.pending), summary: options.filter(o => o.selected).map(o => o.label).join(', ') };
    const entity = { config: cfg, computed };
    return node('paramControl', key, ctx, gifts, entity, (give, press) => ({ openMore: press('openMore', key, inside(ctx, 'paramControl'), { param: name }) }), { at: { ...at, param: { name, type: spec.type, axis: !!spec.axis, options: !!cfg.options } } });
  }
  // the open More (the newest in BackLayerState.openMore): its rows, or one row with a control for the same param (all its options)
  function moreNode(B, page, key, ctx, gifts) {
    const name = (gifts.openMore || []).slice(-1)[0], x = name && moreControls(backRows(B)).find(m => m.bind === name); if (!x) return null;
    const rows = x.more.rows || filledRows([{ controls: [{ bind: name }] }], c.buttons);
    return node('paramControlMore', key, ctx, gifts, { config: x.more, computed: { title: labelOf(page, { bind: name }), rows } },
      (give, press) => ({ close: press('close', key, inside(ctx, 'paramControlMore')), rows: paramControlRows(rows, key + '.rows', inside(ctx, 'paramControlMore'), give('rows')) }));
  }
  // group: the back layer's group the rows sit in ('controls' · 'panel'; a More's rows have none) — placements match it as the row's name
  function paramControlRows(rows, key, ctx, gifts, group) {
    const page = ctx.page, rw = inside(ctx, 'paramControlRow');
    // (as with items, a hidden row of the controls stays there, with shown false, so that it can fade)
    return (rows || []).map((r, j) => [r, j, holds(r, page)]).filter(([, , on]) => on || group === 'controls').map(([r, j, on]) => {
      const held = r.controls.map((x, i) => [x, i]).filter(([x]) => holds(x, page)), controls = held.filter(([x]) => !unavailable(x, page));
      if (held.length && !controls.length) return null;
      // the params of this row whose value waits: Apply and Cancel act on them (a text param applies on submit)
      const waiting = controls.map(([x]) => x).filter(x => x.bind && page.pending && x.bind in page.pending && specOf(page, x).type !== 'text').map(x => x.bind);
      // no heading over a flag, nor over a source that has nothing to offer
      const bare = x => specOf(page, x).type === 'flag' || x.options && !sourceItems(x.options, page).length;
      const computed = { label: controls.length && !bare(controls[0][0]) ? labelOf(page, controls[0][0]) : null,
        pending: waiting.length > 0 };
      const n = node('paramControlRow', key + ':' + j, ctx, gifts, { config: r, computed },
        (give, press) => ({
          controls: controls.map(([x, i]) => paramControlNode(x, key + ':' + j + '.controls:' + i, rw, give('controls', x))),
          apply: press('apply', key + ':' + j, rw, { params: waiting }), cancel: press('cancel', key + ':' + j, rw, { params: waiting }),
        }),
        group ? { at: { name: group } } : {});
      n.shown = on;
      return n;
    }).filter(Boolean);
  }

  // ── an item's words, worded; label: all it says to a screen reader, where that is more than its title
  function itemWords(it) {
    const title = words(it.title), subtitle = words(it.subtitle) || null;
    const badge = it.badge ? badgeView(it.badge) : null, dot = it.dot ? text(it.dot) : null;
    const said = Array.isArray(it.subtitle) || badge || dot;
    const label = said ? [title, subtitle, badge && badge.label, dot].filter(Boolean).join(', ') : null;
    return { title, subtitle, badge, dot, label, reason: it.reason ? words(it.reason) : null };
  }
  // the item in use: its data says so, or its track is the one the player is on
  const isCurrent = it => !!(it.current || (it.track && player && player.current && it.track.id === player.current.id));

  // ── content: the page's data under its params, by presentation
  function contentNode(C, key, ctx, gifts, origin) {
    const was = kept(key); if (was) return was;
    const page = ctx.page, w = inside(ctx, 'content');
    const d = data.get(C.dataSource, q.contentParams(page, C)), view = q.contentView(page, d, c, !!data.offline), P = q.presentation(page, C);
    const shown = view.showItems ? q.visibleItems(page, d) : [];
    // while loading: stand-ins for the items to come, with nothing to show and nothing to open
    const standIns = Array.from({ length: view.placeholders }, (_, j) => ({ id: 'placeholder:' + j, title: '', subtitle: null, image: null, shape: 'square', current: false, opens: null }));
    // items placed in the player's track (data.at): the last one reached is the current one, those after it are to come
    const position = player ? +player.positionMs || 0 : 0, ahead = it => it.at != null && it.at > position;
    const reached = shown.filter(it => it.at != null && !ahead(it)).pop();
    const itemNodeOf = (it, k, wctx, given, placeholder = false, place = null, layout = it.layout) => {   // layout: a shelf's own; an entry's: its shelf's
      return node('item', k, wctx, given, { data: it, computed: { placeholder, current: it === reached || isCurrent(it), ahead: ahead(it), ...itemWords(it) } },
        (give, press) => ({
          entries: it.entries ? it.entries.map((e, j) => itemNodeOf(e, k + '.entries:' + (e.id ?? j), inside(wctx, 'item'), give('entries'), false, null, it.layout)) : null,
          actions: (given.itemActions || []).map(cfg => buttonNode(cfg, slotKey(k, 'actions'), { ...inside(wctx, 'item'), item: it })).filter(Boolean),
          more: it.note ? null : press('more', k, { ...inside(wctx, 'item'), item: it }),
          move: press('move', k, { ...inside(wctx, 'item'), item: it, place }),
        }),
        { at: { presentation: P.key, layout } });
    };
    const itemCtx = { ...w, origin };
    const st = ['empty', 'error', 'offline'].includes(view.state) ? view.state : null;
    const stateNode = (slot, notice, give) => node('contentState', key + '.' + slot, w, give(slot), { computed: {} },
      (give, press) => ({ retry: press('retry', key + '.' + slot, inside(w, 'contentState'), { dataSource: C.dataSource }), action: press('action', key + '.' + slot, inside(w, 'contentState')) }), { at: { state: notice.state } });
    const groups = q.groups(s, c, page, shown, C), G = (P.groups || []).find(g => !g.when || q.condition(s, c, g.when, page));   // the group spec in force
    // a movable item's place among those of its group it can be moved among
    const places = new Map(groups.flatMap(x => x.items.filter(i => i.movable).map((i, j, all) => [i, { position: j + 1, count: all.length, items: all }])));
    // a group's header button, where its when holds for '$item', the group's first item
    const actions = G && G.action ? groups.map((x, j) => buttonNode(G.action, key + '.groupActions:' + j, { ...w, item: x.items[0] })) : [];
    const computed = {
      groups: groups.map((x, j) => ({ key: x.key, count: x.items.length, ...(actions[j] ? { action: true } : {}) })), index: !!(G && G.index) && groups.length > 1,
      items: [...shown, ...standIns], itemAction: P.itemAction, itemMove: P.onMove ? { ...C.move, action: P.onMove } : undefined,
      state: st ? { state: st, retry: st !== 'empty' && !!view.retry, action: st === 'empty' ? C.emptyAction : undefined } : null,
      banner: view.banner ? { state: 'offlineStale', retry: !!view.retry } : null,
    };
    return node('content', key, ctx, gifts, { config: C, data: d, computed }, give => ({
      items: [
        ...shown.map((it, j) => itemNodeOf(it, key + '.items:' + (it.id ?? j), itemCtx, give('items'), false, places.get(it))),
        ...standIns.map((it, j) => itemNodeOf(it, key + '.items:placeholder:' + j, itemCtx, give('items'), true)),
      ],
      groupActions: actions.filter(Boolean),
      state: st ? stateNode('state', computed.state, give) : null,
      banner: computed.banner ? stateNode('banner', computed.banner, give) : null,
    }), { at: { presentation: P.key } });
  }

  // ── pages
  function pageNode(page, key, ctx, origin) {
    const cfg = page.config, params = paramsOf(page);
    if (cfg.kind === 'backdrop') {
      const w = { ...inside(ctx, 'backdropPage'), page }, bw = inside(w, 'backLayer'), fw = inside(w, 'frontLayer');
      const bar = Layout.barView(page, look), measured = (opts.measured || {})[cfg.id] || {};
      const backNode = (B, k, gifts) => node('backLayer', k, w, gifts,
        { config: B, state: page.back, statePolicy: cfg.statePolicy.back, computed: { regions: Layout.regions(page, look, measured, g), headerProgress: bar.progress } },
        give => ({
          header: headerNode(B.header, k + '.header', bw, give('header')),
          actions: items(B.actions, k + '.actions', bw, give('actions')),
          controls: paramControlRows(B.controls, k + '.controls', bw, give('controls'), 'controls'),
          panel: paramControlRows(B.panel, k + '.panel', bw, give('panel'), 'panel'),
          panelActions: items(B.panelActions, k + '.panelActions', bw, give('panelActions')),
          more: moreNode(B, page, slotKey(k, 'more'), bw, give('more')),
        }));
      const frontHeaderNode = (H, k, gifts) => node('frontHeader', k, fw, gifts, { config: H },
        (give, press) => ({ disclosure: press('disclosure', k, inside(fw, 'frontHeader')), items: items(H.items, k + '.items', inside(fw, 'frontHeader'), it => give('items', it)) }));
      const frontNode = (F, k, gifts) => {
        const fl = Layout.frontLayer(page, g, look, { measured }, opts.peek || 0);
        return node('frontLayer', k, w, gifts,
          { config: F, state: page.front, statePolicy: cfg.statePolicy.front, computed: { position: gifts.expanded ? Layout.collapseOf(page, look) : 'expanded', top: fl.top, findOpen: findOpen(page, F.header.items) } },
          give => ({
            header: frontHeaderNode(F.header, k + '.header', give('header')),
            content: contentNode(F.content, k + '.content', fw, give('content'), origin),
          }));
      };
      return node('backdropPage', key, ctx, {}, { config: cfg, state: page, statePolicy: cfg.statePolicy, computed: { params } },
        give => ({ back: backNode(cfg.back, slotKey(key, 'back'), give('back')), front: frontNode(cfg.front, key + '.front', give('front')) }), { on: page });
    }
    const pc = Layout.pageContract(cfg), w = { ...inside(ctx, pc), page, origin };
    const bar = Layout.barView(page, look, ctx.within);
    const computed = { params, headerProgress: bar.progress, findOpen: findOpen(page, cfg.header.items) };
    const sheetNode = (S, k, gifts) => {
      const sw = inside(w, 'pageSheet'), state = page.sheet || { expanded: false };
      const follow = q.presentation(page, S.content).follow, computed = { follows: !!follow, follow: (state.away && follow) || null };
      return node('pageSheet', k, w, gifts, { config: S, state, statePolicy: cfg.statePolicy.sheet, computed }, (give, press) => ({
        paramControl: S.paramControl ? paramControlNode(S.paramControl, k + '.paramControl', sw, give('paramControl', S.paramControl)) : null,
        content: contentNode(S.content, k + '.content', sw, give('content'), origin),
        follow: press('follow', k, sw),
      }));
    };
    return node(pc, key, ctx, {}, { config: cfg, state: page, statePolicy: cfg.statePolicy, computed }, give => ({
      header: headerNode(cfg.header, key + '.header', w, give('header')),
      content: cfg.content ? contentNode(cfg.content, key + '.content', w, give('content'), origin) : null,
      body: items(cfg.body, key + '.body', w, give('body')),
      controls: paramControlRows(cfg.controls, key + '.controls', w, give('controls')),
      sheet: cfg.sheet ? sheetNode(cfg.sheet, key + '.sheet', give('sheet')) : null,
    }), { on: page, at: { page: pageIdOf(page) } });   // the page itself is placed as its own page's things are
  }
  const top = stack => stack[stack.length - 1].page;

  // ── layers, navigation, overlays, launch
  function layerNode(L) {
    const kind = { sheet: 'sheetLayer', drawer: 'drawerLayer', fullscreen: 'fullscreenLayer' }[L.kind], LS = s.layers[L.id], wide = g.wide;
    const ctx = { within: [kind], page: null }, key = 'layer:' + L.id, origin = { layer: L.id };
    const was = kept(key); if (was) return was;
    const entity = { config: L, state: LS, statePolicy: L.statePolicy, computed: { label: text(L.name) } };
    let peek = null;
    if (kind === 'sheetLayer') {
      const under = q.underPage(s), fl = wide && under && under.config.kind === 'backdrop' ? Layout.frontLayer(under, g, look, { measured: (opts.measured || {})[under.config.id] || {} }, opts.peek || 0).top : 0;   // the peek floats only in the wide form
      entity.computed = { ...entity.computed, form: wide ? 'sideSheet' : 'bottomSheet', side: wide ? q.sideMode(s, c, L.id) : null, peekPlace: Layout.peekPlacement(s, c, g, fl, under && under.config.kind === 'backdrop' ? under : null, look), params: paramsOf(top(LS.stack)) };
      peek = L.peek.header;
    }
    return node(kind, key, { within: [], page: null }, {}, entity, give => ({
      page: pageNode(top(LS.stack), key + '.page', ctx, origin),
      peek: peek ? headerNode(peek, key + '.peek', { within: [kind], page: top(LS.stack) }, give('peek')) : null,
    }), { at: { name: L.id } });
  }
  function navigationNode(gifts) {
    const was = kept('nav'); if (was) return was;
    const ctx = { within: ['navigation'], page: null }, expanded = g.wide && s.navigation.expanded;   // the bar of a narrow screen has no expanded form
    const destinationNode = (d, gifts) => node('destination', 'nav.destinations:' + d.id, ctx, gifts, { config: d, computed: { selected: d.id === gifts.activeDeck } }, undefined, { at: { name: d.id, ...(expanded ? { state: 'expanded' } : {}) } });
    return node('navigation', 'nav', { within: [], page: null }, gifts, { config: c.navigation, state: s.navigation, statePolicy: c.navigation.statePolicy, computed: { visible: q.navVisible(s, c) } }, give => ({
      destinations: c.decks.map(d => destinationNode(d, give('destinations'))),
      items: items(c.navigation.items, 'nav.items', { ...ctx, page: model.query.currentPage(s) }, it => give('items', it)),
    }));
  }
  function overlayNode(entry, j) {
    // origin: where what a menu item opens goes, from where its menu was opened
    const origin = s.layers[s.focus]?.open ? { layer: s.focus } : { deck: s.activeDeck };
    const o = entry.spec, ctx = { within: ['overlay'], page: model.query.currentPage(s), menu: o.kind === 'menu' ? o.id : null, item: o.item, origin }, key = overlayKey(o.id || j);
    return node('overlay', key, { within: [], page: null }, {}, { config: o, state: entry }, give => ({
      confirm: buttonNode(o.confirm, key + '.confirm', ctx), cancel: buttonNode(o.cancel, key + '.cancel', ctx), action: buttonNode(o.action, key + '.action', ctx),
      items: items(o.items, key + '.items', ctx, it => give('items', it)),
    }), { on: ctx.page, at: { overlay: o.kind, name: o.id } });
  }
  const splashNode = () => node('splash', 'splash', { within: [], page: null }, {}, { config: c.launch });

  // a deck's page as it is drawn: its own keys, so what one page's controls sent is not another's
  const deckNode = page => pageNode(page, deckPageKey(s.activeDeck, page.config.id), { within: [], page: null }, { deck: s.activeDeck });
  const deckPage = top(s.decks[s.activeDeck].stack), underPage = deckPage.config.kind === 'backdrop' ? null : q.underPage(s);
  const gid = q.gate(s, c), gate = gid ? c.session.gates.find(x => x.id === gid) : null, gatePage = gate ? newPageState(gate.page) : null;   // in no stack: as the page starts
  const app = node('app', 'app', { within: [], page: null }, {}, { config: c, state: s, computed: { dir: q.dir(s, c), covered: q.covered(s, c) } }, give => ({
    navigation: navigationNode(give('navigation')),
    deck: deckNode(deckPage),
    under: underPage ? deckNode(underPage) : null,
    layers: c.layers.map(layerNode),
    overlays: (s.overlays || []).map(overlayNode),
    splash: s.launch === 'starting' && c.launch ? splashNode() : null,
    gate: gatePage ? pageNode(gatePage, 'gate:' + gid, { within: [], page: gatePage }, { deck: s.activeDeck }) : null,
  }));
  const { navigation, deck, under = null, layers, overlays, splash = null, gate: gateNode = null } = app.given.slots;
  return Object.assign(app, { navigation, deck, under, layers, overlays, splash, gate: gateNode });
}

// every node of a tree, depth first (given slots, then slots' own hire nodes)
export function walk(n, f, seen = new Set()) {
  if (!n || !n.contract || seen.has(n)) return; seen.add(n);
  f(n);
  Object.values(n.given.slots).flat().forEach(k => walk(k, f, seen));
  Object.values(n.slots || {}).flat().forEach(k => walk(k, f, seen));
}
