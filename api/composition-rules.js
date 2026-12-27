// Backdrop Nav — COMPOSITION RULES (18.0)
// Check composition (app/composition.json) against the schemas (api/contracts.js), the config (app/app.json) and
// design's free components, tokens and texts.
//
// runCompositionRules(f) → [{ name, ok, skipped?, error? }]
// f = { schemas, unions, config, composition, components: { <id>: raw design json }, tokens: design tokens.json, designTexts: { <locale>: design/texts/<locale>.json } }

import { placementFor, hireOf as findHire, freeComponent } from '../core/compose.js';
import { filledConfig, filledRows } from '../core/buttons.js';
import { resolvedSchemas } from './contracts.js';

const assert = (c, msg) => { if (!c) throw new Error(msg); };
class Skip extends Error {}
const skip = msg => { throw new Skip(msg); };

const tokenExists = (tokens, name) => { let n = tokens; for (const k of name.split('.')) { if (!n || typeof n !== 'object' || !(k in n)) return false; n = n[k]; } return !!n && typeof n === 'object' && '$value' in n; };
const hireOf = (f, name) => findHire(f.composition, name);

// ── the drawn objects of the config: one 'place' per contract instance, with what placement may match on
export function placesOf(written) {
  const config = filledConfig(written), out = [];   // the shared buttons left out are there, under their names
  // a param control's place: matched by its param (name, type, axis) and whether it brings its own options (core/contracts.js at.param)
  const paramOf = (page, x) => { const sp = (page.params || {})[x.bind] || {}; return { name: x.bind, type: sp.type, axis: !!sp.axis, options: !!x.options }; };
  // within: the ancestor contracts, nearest first · items whose when does not hold are still drawn (hidden), so they count
  const item = (page, within, it) => {
    out.push({ contract: it.kind, page: page.id, within, kind: it.kind, name: it.name });
    if (it.kind === 'find') [it.openFind, it.closeFind].forEach(b => item(page, ['find', ...within], b));
  };
  const header = (page, within, h) => { const w = ['header', ...within]; out.push({ contract: 'header', page: page.id, within }); h.items.forEach(i => item(page, w, i)); if (h.detail) out.push({ contract: 'detail', page: page.id, within: w }); };
  const content = (page, within, c) => {
    const w = ['content', ...within];
    c.presentations.forEach(pr => {
      out.push({ contract: 'content', page: page.id, within, presentation: pr.key }, { contract: 'item', page: page.id, within: w, presentation: pr.key });
      out.push({ contract: 'item', page: page.id, within: ['item', ...w], presentation: pr.key });   // a shelf's entries (data decides whether any exist)
    });
    ['empty', 'error', 'offline', 'offlineStale'].forEach(state => out.push({ contract: 'contentState', page: page.id, within: w, state }));
    item(page, ['contentState', ...w], c.retry);
  };
  const control = (page, within, x) => out.push({ contract: 'paramControl', page: page.id, within, param: paramOf(page, x) });
  // param-control rows and their controls, and each control's More (its rows, or the default one row for the same param)
  // group: the back layer's group ('controls' · 'panel'), the row's name for placements; a More's rows have none
  const rows = (page, within, list, depth = 0, group) => (list || []).forEach(r => {
    out.push({ contract: 'paramControlRow', page: page.id, within, ...(group ? { name: group } : {}) });
    r.controls.forEach(x => {
      control(page, ['paramControlRow', ...within], x);
      if (x.bind && ((page.params || {})[x.bind] || {}).apply === 'onApply') [r.apply, r.cancel].forEach(b => item(page, ['paramControlRow', ...within], b));
      if (x.more) item(page, ['paramControl', 'paramControlRow', ...within], x.openMore);
      if (x.more && depth < 8) { const m = ['paramControlMore', ...within.slice(within.indexOf('backLayer'))]; out.push({ contract: 'paramControlMore', page: page.id, within: m.slice(1) }); item(page, m, x.more.close); rows(page, m, x.more.paramControls || filledRows([{ controls: [{ bind: x.bind }] }], config.buttons), depth + 1); }
    });
  });
  const pageOf = (p, within = []) => {
    const kind = p.kind === 'backdrop' ? 'backdropPage' : p.sheet ? 'playerPage' : 'appBarPage';   // core/layout.js pageContract
    out.push({ contract: kind, page: p.id, within });
    const w = [kind, ...within];
    if (p.kind === 'backdrop') {
      const b = ['backLayer', ...w], fr = ['frontLayer', ...w];
      out.push({ contract: 'backLayer', page: p.id, within: w }, { contract: 'frontLayer', page: p.id, within: w }, { contract: 'frontHeader', page: p.id, within: fr });
      header(p, b, p.back.header);
      (p.back.actions || []).forEach(i => item(p, b, i));
      (p.back.panelActions || []).forEach(i => item(p, b, i));
      rows(p, b, p.back.controls, 0, 'controls'); rows(p, b, p.back.panel, 0, 'panel');
      item(p, ['frontHeader', ...fr], p.front.header.disclosure);
      p.front.header.items.forEach(i => item(p, ['frontHeader', ...fr], i));
      content(p, fr, p.front.content);
    } else {
      header(p, w, p.header);
      (p.body || []).forEach(i => item(p, w, i));
      if (p.content) content(p, w, p.content);
      if (p.sheet) { const s = ['pageSheet', ...w]; out.push({ contract: 'pageSheet', page: p.id, within: w }); if (p.sheet.paramControl) control(p, s, p.sheet.paramControl); content(p, s, p.sheet.content); }
    }
  };
  config.decks.forEach(d => { pageOf(d.page); out.push({ contract: 'destination', page: null, within: ['navigation'], name: d.id }); });
  Object.values(config.pages || {}).forEach(p => pageOf(p));
  config.layers.forEach(L => {
    const kind = { sheet: 'sheetLayer', drawer: 'drawerLayer', fullscreen: 'fullscreenLayer' }[L.kind];
    out.push({ contract: kind, page: null, name: L.id });
    if (L.kind === 'sheet') ['compact', 'wide'].forEach(f => header({ id: null }, [kind], L[f].peek.header));
    Object.values(L.pages.set).forEach(p => pageOf(p, [kind]));
  });
  ((config.session || {}).gates || []).forEach(g => pageOf(g.page));
  out.push({ contract: 'app', page: null }, { contract: 'navigation', page: null });
  config.navigation.items.forEach(i => item({ id: null }, ['navigation'], i));
  ['dialog', 'snackbar'].forEach(overlay => out.push({ contract: 'overlay', page: null, overlay }));   // the shell's own (fixtures)
  ['confirm', 'cancel', 'dismiss'].forEach(name => item({ id: null }, ['overlay'], { kind: 'button', name }));   // their buttons
  const overlays = []; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.type === 'openOverlay' && o.overlay) overlays.push(o.overlay); Object.values(o).forEach(walk); } })(config);
  overlays.forEach(ov => { out.push({ contract: 'overlay', page: null, overlay: ov.kind, name: ov.id }); [ov.confirm, ov.cancel, ov.action, ...(ov.items || [])].filter(Boolean).forEach(i => item({ id: null }, ['overlay'], i)); });
  if (config.launch) out.push({ contract: 'splash', page: null });
  return out;
}

// a placement Q catches every place P catches (P listed later is then never reached)
const covers = (q, p) => q.contract === p.contract
  && (!q.within || (!!p.within && [].concat(q.within).every((w, i) => [].concat(p.within)[i] === w)))
  && ['overlay', 'presentation', 'state'].every(k => q[k] == null || q[k] === p[k])
  && (!q.match || (!!p.match && Object.entries(q.match).every(([k, v]) => p.match[k] === v)))
  && (!q.param || (!!p.param && Object.entries(q.param).every(([k, v]) => p.param[k] === v)))
  && (!q.env || (!!p.env && q.env.env === p.env.env && q.env.equals === p.env.equals));
const sameHire = (a, b) => a.hires === b.hires && a.contract === b.contract && JSON.stringify(a.clauses) === JSON.stringify(b.clauses)
  && JSON.stringify(a.picks || {}) === JSON.stringify(b.picks || {}) && JSON.stringify(a.visuals || {}) === JSON.stringify(b.visuals || {});

export const COMPOSITION_RULES = [
  ['every hire wraps a registered free component and meets a declared contract', f => {
    f.composition.hires.forEach(h => {
      assert(f.components[h.hires], h.name + ': free component ' + h.hires + ' is not registered in design');
      assert(f.schemas[h.contract], h.name + ': contract ' + h.contract + ' is not declared');
    });
  }],
  ['hire names are unique', f => {
    const seen = new Set(); f.composition.hires.forEach(h => { assert(!seen.has(h.name), 'two hires named ' + h.name); seen.add(h.name); });
  }],
  ['every placement names a hire for its own contract (or null)', f => {
    [...f.composition.placements, ...(f.composition.pages || []).flatMap(p => p.placements)].forEach(p => {
      if (p.hire === null) return;
      const h = hireOf(f, p.hire); assert(h, 'placement for ' + p.contract + ' names unknown hire ' + p.hire);
      assert(h.contract === p.contract, 'placement for ' + p.contract + ' names ' + p.hire + ', a hire for ' + h.contract);
    });
  }],
  ['every clause names a prop, event or slot the free component declares', f => {
    const errs = [];
    f.composition.hires.forEach(h => {
      const c = freeComponent(f.components, h.hires); if (!c) return;
      h.clauses.forEach(cl => {
        if ('slot' in cl && !c.slots.includes(cl.slot)) errs.push(h.name + ': ' + h.hires + ' has no slot ' + cl.slot);
        if ('prop' in cl && !(cl.prop in c.props)) errs.push(h.name + ': ' + h.hires + ' has no prop ' + cl.prop);
        if ('event' in cl && !c.events.includes(cl.event)) errs.push(h.name + ': ' + h.hires + ' has no event ' + cl.event);
      });
    });
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['every clause names a prop, intent or slot its contract offers', f => {
    f.composition.hires.forEach(h => {
      const C = (f.schemas[h.contract] || {}).contract; if (!C) return;
      h.clauses.forEach(cl => {
        if ('from' in cl) assert(cl.from in C.props, h.name + ': contract ' + h.contract + ' has no prop ' + cl.from);
        if ('send' in cl) assert(C.intents.includes(cl.send), h.name + ': contract ' + h.contract + ' does not send ' + cl.send);
        if ('apply' in cl) assert(cl.send === 'setParams', h.name + ': apply on ' + cl.send + ' (only setParams applies)');
        if ('fill' in cl) cl.fill.forEach(s => {
          if ('from' in s) assert(C.slots[s.from], h.name + ': contract ' + h.contract + ' has no slot ' + s.from);
          if ('hire' in s) { const o = hireOf(f, s.hire); assert(o, h.name + ': unknown hire ' + s.hire); assert(o.contract === h.contract, h.name + ': ' + s.hire + ' meets ' + o.contract + ', not ' + h.contract); }
        });
      });
    });
  }],
  ['every slot of a contract reaches a slot of its component (written or implied by name), or of a hire on the same node: required ones in every placed hire, optional ones in at least one', f => {
    const nested = new Set(f.composition.hires.flatMap(h => h.clauses.filter(cl => 'fill' in cl).flatMap(cl => cl.fill.filter(s => 'hire' in s).map(s => s.hire))));
    const draws = (h, k) => { const c = freeComponent(f.components, h.hires); return !!c && (c.slots.includes(k) || h.clauses.some(cl => 'fill' in cl && cl.fill.some(s => s.from === k || ('hire' in s && draws(hireOf(f, s.hire), k))))); };   // itself, or a hire it fills a slot with
    const errs = [];
    Object.entries(f.schemas).forEach(([id, C]) => Object.entries(C.contract.slots).forEach(([k, sl]) => {
      const hs = f.composition.hires.filter(h => h.contract === id && !nested.has(h.name));
      if (sl.optional) { if (hs.length && !hs.some(h => draws(h, k))) errs.push(id + ': no hire draws optional slot ' + k); }
      else hs.forEach(h => { if (!draws(h, k)) errs.push(h.name + ': slot ' + k + ' (' + h.hires + ' has no slot ' + k + ')'); });
    }));
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['every token a clause or a hire\'s visuals name is a design token, and a hire\'s visuals name visuals its component has', f => {
    const errs = [], toks = v => !v || typeof v !== 'object' ? [] : Array.isArray(v) ? v.flatMap(toks) : 'token' in v ? [v.token] : Object.values(v).flatMap(toks);
    const visualsOf = (id, k = 0) => { const d = f.components[id]; return !d || k > 8 ? [] : [...Object.keys(d.visuals || {}), ...visualsOf(d.extends, k + 1)]; };
    f.composition.hires.forEach(h => {
      h.clauses.forEach(cl => toks(cl.token ? { token: cl.token } : {}).concat(toks(cl.cases || [])).forEach(t => { if (!tokenExists(f.tokens, t)) errs.push(h.name + ': ' + t + ' is not a design token'); }));
      const has = new Set(visualsOf(h.hires));
      Object.entries(h.visuals || {}).forEach(([v, row]) => {
        if (!has.has(v)) errs.push(h.name + ': ' + h.hires + ' has no visual ' + v);
        toks(row).forEach(t => { if (!tokenExists(f.tokens, t)) errs.push(h.name + '.' + v + ': ' + t + ' is not a design token'); });
      });
    });
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['every design text a clause names exists in every locale', f => {
    const errs = [];
    f.composition.hires.forEach(h => h.clauses.forEach(cl => { if ('text' in cl) Object.entries(f.designTexts || {}).forEach(([loc, T]) => { if (!(cl.text in T)) errs.push(h.name + ': ' + cl.text + ' (' + loc + ')'); }); }));
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['a hire\'s picks name a setting its component still offers (not picked by a child) and one of its options', f => {
    f.composition.hires.forEach(h => {
      const c = freeComponent(f.components, h.hires); if (!c) return;
      Object.entries(h.picks || {}).forEach(([axis, option]) => { const ax = c.variants[axis]; assert(ax && ax.options.includes(option), h.name + ': ' + h.hires + ' offers no setting ' + axis + ' = ' + option); });
    });
  }],
  ['two hires are never the same (same free component, contract, clauses, picks and visuals)', f => {
    const errs = [];
    f.composition.hires.forEach((h, i) => f.composition.hires.slice(i + 1).forEach(o => { if (sameHire(h, o)) errs.push(h.name + ' = ' + o.name); }));
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['no placement is shadowed by an earlier one in the same list', f => {
    const errs = [];
    const check = (list, where) => list.forEach((p, j) => { const q = list.slice(0, j).find(q => covers(q, p)); if (q) errs.push(where + ': ' + JSON.stringify(p) + ' never reached (caught by ' + (q.hire === null ? 'null' : q.hire) + ')'); });
    check(f.composition.placements, 'defaults');
    (f.composition.pages || []).forEach(pg => check(pg.placements, pg.page));
    assert(!errs.length, errs.length + ': ' + errs.join(' · '));
  }],
  ['every prop of a hired free component is fed (by a clause or a contract prop of the same name), unless design marks it optional', f => {
    const errs = [];
    f.composition.hires.forEach(h => {
      const c = freeComponent(f.components, h.hires), C = f.schemas[h.contract]; if (!c || !C) return;
      Object.keys(c.props).forEach(prop => { if (!c.optional.includes(prop) && !h.clauses.some(cl => cl.prop === prop) && !(prop in C.contract.props)) errs.push(h.name + '.' + prop); });
    });
    assert(!errs.length, errs.length + ' unfed: ' + errs.join(' · '));
  }],
  ['every drawn config object has a placement on every layout', f => {
    const errs = new Set();
    placesOf(f.config).forEach(at => ['compact', 'wide'].forEach(layout => {
      if (placementFor(f.composition, { ...at, env: { layout } }) === undefined) errs.add(at.contract + (at.name ? ' ' + at.name : '') + (at.presentation ? ' ' + at.presentation : '') + (at.state ? ' ' + at.state : '') + (at.within ? ' in ' + at.within : '') + (at.page ? ' (' + at.page + ')' : '') + ' on ' + layout);
    }));
    assert(!errs.size, errs.size + ': ' + [...errs].slice(0, 40).join(' · '));
  }],
];

export function runCompositionRules(f) {
  f = { ...f, schemas: resolvedSchemas(f.schemas) };   // a schema that extends another offers the other's props, intents and slots too
  return COMPOSITION_RULES.map(([name, fn]) => {
    try { fn(f); return { name, ok: true }; }
    catch (e) { return e instanceof Skip ? { name, ok: true, skipped: true, error: e.message } : { name, ok: false, error: e.message }; }
  });
}
