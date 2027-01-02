// Core's part, until core does it itself: today's contract tree → the things of api/schemas.ts, each { kind, names, props, children, send }.
// Nothing here knows what draws a thing. Each contract is filled with exactly the props and children schemas.ts gives it.
export function things(app, h) {
  const hires = Object.fromEntries(h.comp.hires.map(x => [x.name, x]));
  const slot = (n, s) => [].concat((n.given.slots || {})[s] || []), one = (n, s) => slot(n, s)[0];
  // the action an intent stands for: today a hire's clause says which event sends it
  const acts = n => (intent, payload) => { const cl = ((hires[n.hire] || {}).clauses || []).find(c => c.send === intent); return cl && n.events[cl.event] ? h.actOf(n, cl.event, payload) : null; };
  const press = n => n ? acts(n)('action') : null;
  const T = (kind, n, props, children = {}, sends = {}, names = []) => ({
    kind, key: n.key, node: n, shown: n.shown !== false, names: names.length ? names : [n.at && n.at.name].filter(Boolean), props,
    children: Object.fromEntries(Object.entries(children).map(([k, v]) => [k, [].concat(v).filter(Boolean)]).filter(([, v]) => v.length)),
    send: (i, p) => i in sends ? sends[i](p) : acts(n)(i, p)
  });
  const P = (n, ...ks) => Object.fromEntries(ks.map(k => [k, n.given.props[k]]));
  const any = n => n && MAKE[n.contract] ? MAKE[n.contract](n) : null, all = l => l.map(any).filter(Boolean);
  const item = (n, i) => T('item', n, n.given.props, { entries: all(slot(n, 'entries')), actions: all(slot(n, 'actions')), more: any(one(n, 'more')) });
  const MAKE = {
    app: n => T('app', n, n.given.props, { navigation: any(one(n, 'navigation')), deck: any(one(n, 'deck')), layers: all(slot(n, 'layers')) }),
    navigation: n => T('navigation', n, P(n, 'expanded', 'labelsHidden', 'visible'), { destinations: all(slot(n, 'destinations')), items: all(slot(n, 'items')) }, {}, ['navigation']),
    destination: n => T('destination', n, P(n, 'deck', 'label', 'selected')),
    sheetLayer: n => T('sheetLayer', n, P(n, 'open', 'label', 'form', 'side', 'peekPlace'), { peek: peek(one(n, 'peek'), n) }),
    backdropPage: n => T('backdropPage', n, { title: n.entity.config.title }, { back: any(one(n, 'back')), front: any(one(n, 'front')) }, {}, [n.entity.config.id]),
    backLayer: n => T('backLayer', n, { ...P(n, 'expanded', 'headerHidden'), regions: Object.fromEntries(n.given.props.regions.map(r => [r.region, r])) },
      { header: any(one(n, 'header')), controls: all(slot(n, 'controls')), panel: all(slot(n, 'panel')), panelActions: all(slot(n, 'panelActions')) }),
    frontLayer: n => T('frontLayer', n, P(n, 'position', 'top'), { header: any(one(n, 'header')), content: any(one(n, 'content')) }),
    header: n => T('header', n, P(n, 'progress'), { items: all(slot(n, 'items')) }),
    frontHeader: n => T('frontHeader', n, { ...P(n, 'title'), expanded: n.page.back.expanded }, { items: all(slot(n, 'items')) }),
    button: n => T('button', n, P(n, 'label', 'text', 'checked', 'state', 'announce'), {}, {}),
    text: n => T('text', n, P(n, 'text'), {}, {}, n.at.name === 'tab' ? ['tabName'] : []),   // the one rename of the config (api/README.md)
    paramControlRow: n => { const cs = all(slot(n, 'controls')); return T('paramControlRow', n, { ...P(n, 'label'), pending: !!one(n, 'apply') }, { controls: cs }, { applyParams: () => press(one(n, 'apply')), discardParams: () => press(one(n, 'cancel')) }, []); },
    paramControl: n => {
      const g = n.given.props, p = n.at.param, me = T('paramControl', n, { type: p.type, axis: p.axis, more: !!one(n, 'openMore'), ...P(n, 'value', 'pending', 'summary', 'label', 'description', 'placeholder', 'min', 'max', 'step') }, {}, { openMore: () => press(one(n, 'openMore')) }, [p.name]);
      const os = (g.options || []).map(o => T('option', { ...n, key: n.key + '/' + o.value, at: {} }, { value: o.value, label: o.label, selected: !!o.selected }, {}, { setParams: () => me.send('setParams', o.value), toggleParam: () => me.send('toggleParam', o.value) }));
      if (os.length) me.children.options = os; return me;
    },
    content: n => {
      const g = n.given.props, its = slot(n, 'items'), acts = slot(n, 'groupActions').slice(); let at = 0;
      const gs = (g.groups.length ? g.groups : [{ key: '', count: its.length }]).map((x, i) => { const mine = its.slice(at, at += x.count); return T('group', { ...n, key: n.key + '.groups:' + i, at: {} }, { name: x.key || '' }, { items: mine.map(item), action: x.action ? any(acts.shift()) : null }); });
      if (at < its.length) gs.push(T('group', { ...n, key: n.key + '.groups:rest', at: {} }, { name: '' }, { items: its.slice(at).map(item) }));   // the stand-ins while loading
      return T('content', n, { presentation: n.at.presentation, status: n.entity.data.status, index: g.index, letters: g.groups.map(x => x.key) }, { groups: its.length ? gs : [], state: any(one(n, 'state')), banner: any(one(n, 'banner')) }, {}, ['content', n.at.presentation]);
    },
    item,
    contentState: n => T('contentState', n, { state: n.at.state, retry: !!one(n, 'retry'), ...P(n, 'text') }, { action: any(one(n, 'action')) }, { retry: () => press(one(n, 'retry')) })
  };
  const peek = (n, layer) => { const d = one(n, 'detail'); return T('peek', n, d ? P(d, 'title', 'subtitle', 'image') : {}, { items: all(slot(n, 'items')) }, { openLayer: () => acts(layer)('openLayer') }); };
  return any(app);
}
