// Core's part, until core does it itself: today's tree → the objects of schemas.ts, each { contract, name, props, children, send }, filled by the one rule.
// props: config, data, state and computed. children: the objects it holds, by the field they are in. Nothing here knows what draws an object.
import { things } from './old-things.js';
const ICON = { menu: 'menu', search: 'search', account: 'account', filter: 'filter', more: 'more', next: 'next', playNow: 'playNow', playNext: 'playNext', request: null };   // undecided: where icons belong
export function objects(app, h) {
  const T = things(app, h), run = (t, i, p) => t.send(i, p);
  const O = (contract, t, name, props, children = {}, sends = {}, key) => ({ contract, name, key: key || t.key, node: t.node, shown: t.shown, props, send: (i, p) => i in sends ? sends[i](p) : null,
    children: Object.fromEntries(Object.entries(children).map(([k, v]) => [k, [].concat(v).filter(Boolean)]).filter(([, v]) => v.length)) });
  const action = (t, name) => t && O('action', t, name || t.names[0], { label: t.props.label, figure: t.props.text, on: t.props.checked, icon: t.names[0] === 'playPause' ? t.props.state : ICON[t.names[0]] }, {}, { does: () => run(t, 'action') });
  const PICKS = { choice: 'one', choices: 'several', flag: 'yesNo', number: 'number', date: 'day', text: 'text' };
  const control = (row, filters) => row.children.controls.map(t => { const p = t.props, name = t.names[0], several = p.type === 'choices';
    return O(filters.includes(name) ? 'filter' : 'control', { ...t, shown: row.shown && t.shown }, name, { now: p.value, words: p.summary, waiting: row.props.pending, picks: PICKS[p.type], label: p.label ?? row.props.label, description: p.description, min: p.min, max: p.max, step: p.step, more: p.more },
      { options: (t.children.options || []).map(o => O('option', o, o.props.value, { value: o.props.value, label: o.props.label, selected: o.props.selected }, {}, { pick: () => run(o, several ? 'toggleParam' : 'setParams') })) },
      { set: v => run(t, 'setParams', v), offer: () => run(t, 'openOverlay'), openMore: () => run(t, 'openMore'), apply: () => run(row, 'applyParams'), discard: () => run(row, 'discardParams') }, row.key); });
  const entry = t => O('entry', t, null, t.props, { entries: (t.children.entries || []).map(entry), actions: (t.children.actions || []).map(a => action(a)), menu: (t.children.more || []).map(a => action(a)) }, { press: () => run(t, 'action') });
  const notice = (t, status) => t && O('notice', t, null, { ...t.props, status }, { actions: (t.children.action || []).map(a => action(a)) }, { retry: () => run(t, 'retry') });
  const list = t => { const c = t.children, o = O('list', t, 'list', { status: t.props.status, letters: t.props.index ? t.props.letters : null },
    { groups: (c.groups || []).map(g => O('group', g, null, { name: g.props.name }, { entries: (g.children.items || []).map(entry), actions: (g.children.action || []).map(a => action(a)) })), nothing: (c.state || []).map(x => notice(x, x.props.state)), stale: (c.banner || []).map(x => notice(x, 'stale')) }); return o; };
  const FILTERS = ['genre', 'year', 'years', 'published', 'downloaded'];
  const page = t => { const B = t.children.back[0], F = t.children.front[0], H = B.children.header[0], FH = F.children.header[0], open = B.props.expanded;
    const ctl = [...(B.children.controls || []), ...(B.children.panel || [])].flatMap(r => control(r, FILTERS)), toggle = { 'toggle $backOpen': () => run(B, 'toggleExpanded'), scroll: () => run(B, 'scroll') };
    const tab = ctl.find(c => c.name === 'tab'), seen = new Set(), own = ctl.filter(c => !seen.has(c.name) && seen.add(c.name));
    for (const c of own) c.shown = ctl.some(x => x.name === c.name && x.shown); if (tab) tab.shown = true;   // the tab itself is always there: that it hides while the back layer is open is the app component's
    const back = O('backLayer', B, 'back', { regions: B.props.regions, headerHidden: B.props.headerHidden, progress: H.props.progress }, { controls: own.filter(c => c.contract === 'control'), filters: own.filter(c => c.contract === 'filter'), actions: (B.children.panelActions || []).map(a => action(a)) }, toggle);
    const texts = FH.children.items.filter(i => i.kind === 'text').map(i => O('text', i, i.names[0], { text: i.props.text }));
    const front = O('frontLayer', F, 'front', { position: F.props.position, top: F.props.top, title: FH.props.title }, { texts, actions: FH.children.items.filter(i => i.kind === 'button').map(a => action(a)), list: F.children.content.map(list) }, { ...toggle, 'toggle $backOpen': () => run(FH, 'toggleExpanded'), scroll: () => run(F, 'scroll') });
    for (const i of H.children.items) if (i.kind === 'button') appActions[i.names[0]] = { ...action(i), shown: true };   // the app's own, for any page
    return O('page', t, t.names[0], { backOpen: open, view: t.node.entity ? app.view : 0, tab: tab && { now: tab.props.now, words: tab.props.words } }, { back, front }); };
  const appActions = {}, nav = T.children.navigation[0], sheet = T.children.layers.find(l => l.children.peek), P = sheet && sheet.children.peek[0];
  const open = () => run(P, 'openLayer'), pg = page(T.children.deck[0]);
  pg.props.view = T.children.deck[0].children.front[0].children.content[0].props.presentation;
  const layer = sheet && O('layer', sheet, 'player', { ...sheet.props, song: P.props }, { actions: P.children.items.map(a => action(a)) }, { open, close: () => run(sheet, 'closeLayer') });
  const ICONS = { browse: 'browse', library: 'library', search: 'search' };
  const bar = O('bar', nav, 'bar', nav.props, { decks: nav.children.destinations.map(d => O('deck', d, d.props.deck, { label: d.props.label, selected: d.props.selected, icon: ICONS[d.props.deck] }, {}, { open: () => run(d, d.props.selected ? 'reselectDeck' : 'switchDeck') })) });
  return O('app', T, 'app', T.props, { page: pg, bar, layers: layer, actions: Object.values(appActions) });
}
