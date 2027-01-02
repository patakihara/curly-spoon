// A core for the new app.json: it keeps the state, looks names up, and fills the contracts of types.ts. It draws nothing and knows no component.
// Only what Library and the app around it need: no stack of pages, no player, no types' actions beyond their labels.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), list = o => Object.entries(o || {});

export function createCore(A, backend, say, kept = {}) {   // kept: the state from last time
  const S = new Map(list(kept)), root = { id: 'app', has: A, up: null };
  const pages = {}, pageOf = n => pages[n] ||= { id: n, has: A.pages[n], up: root, page: true };

  // ── names: in this object, then in those around it
  const PARTS = ['choices', 'fields', 'lists', 'actions'];
  function find(o, name) {
    for (let x = o; x; x = x.up) {
      for (const p of PARTS) if (x.has[p] && name in x.has[p]) return { o: x, part: p, name, c: x.has[p][name] };
      if (name === 'filters' && x.has.filters) return { o: x, part: 'filters', name, c: x.has.filters };
    }
    if (A.pages[name]) return { o: root, part: 'pages', name, c: A.pages[name] };
    throw Error(`${o.id}: nothing around it has “${name}”`);
  }
  function read(o, path) {
    const [name, more] = path.split('.'), f = find(o, name);
    if (f.part === 'choices') return more === 'label' ? (optionsOf(f).find(x => x.value === String(stateOf(f, 'value'))) || {}).label : stateOf(f, 'value');
    if (f.part === 'fields') return stateOf(f, more || 'value');
    if (f.part === 'filters') { const v = filterValues(f); return more ? v[more] : v; }
    return dataOf(f)[more];
  }
  const value = (o, v) => typeof v === 'string' && v[0] === '$' ? read(o, v.slice(1)) : v;
  const given = (o, w) => Object.fromEntries(list(w).map(([k, v]) => [k, value(o, v)]));
  const words = (o, w) => w === undefined ? undefined : typeof w === 'string' ? (w[0] === '$' ? read(o, w.slice(1)) : say(w, {})) : say(w.text, given(o, w.args));

  // ── state: one value for each entry of a state policy
  const policyOf = (f, v) => f.part === 'page' ? merge(A.everyPage.statePolicy[v], (f.o.has.statePolicy || {})[v]) : (f.c.statePolicy || {})[v] || (v === 'typed' ? { default: f.c.statePolicy.value.default } : {});
  const merge = (a, b) => b ? { ...a, ...b, reactions: [...(a.reactions || []), ...(b.reactions || [])] } : a;
  const keyOf = (f, v) => { const p = policyOf(f, v); return `${f.o.id}/${f.name}.${v}` + (p.scope ? '@' + read(f.o, p.scope) : ''); };
  const stateOf = (f, v) => { const k = keyOf(f, v); return S.has(k) ? S.get(k) : value(f.o, policyOf(f, v).default); };
  const layerOf = o => ({ o, part: 'page', name: 'page', c: o.has });
  function change(f, v, to) {
    const was = stateOf(f, v), name = f.name + (v === 'typed' ? '.typed' : ''), again = same(was, to) && v === 'value'; if (!again) S.set(keyOf(f, v), to);
    if (f.part !== 'page') happens(f.o === root ? pageOf(read(root, 'place')) : f.o, again ? { again: name } : { change: name });
  }
  function happens(o, what) {
    const hit = on => same(on, what) || on === 'change' && 'change' in what;
    const go = (f, v) => (policyOf(f, v).reactions || []).filter(r => hit(r.on)).forEach(r => S.set(keyOf(f, v), r.set === 'toggle' ? !stateOf(f, v) : r.set));
    ['open', 'scroll'].forEach(v => go(layerOf(o), v));
    for (const p of ['choices', 'fields']) list(o.has[p]).forEach(([name, c]) => go({ o, part: p, name, c }, 'value'));
  }

  // ── data
  const ask = (o, d, more) => backend.get(d.from, { ...given(o, d.with), ...more });
  const optionsOf = f => f.c.data ? ask(f.o, f.c.data).options : list(f.c.options).map(([v, w]) => ({ value: v, label: words(f.o, w) }));
  const picked = f => stateOf(f, 'picked');
  const filtersOf = f => ask(f.o, f.c.data, { picked: picked(f) }).filters;
  const filterValues = f => Object.fromEntries(filtersOf(f).map(x => [x.name, picked(f)[x.name] ?? x.default]));
  const dataOf = f => ask(f.o, f.c.data);

  // ── contracts. `is` is read off the place it is written in: nobody writes it
  const fill = {
    choices: f => {
      const v = stateOf(f, 'value'), c = f.c, pick = to => change(f, 'value', to);
      return { is: 'choice', name: f.name, label: words(f.o, c.label), about: words(f.o, c.about), value: v, pick, range: c.range, step: c.step,
        options: c.options || c.data ? optionsOf(f).map(x => ({ is: 'option', name: f.name + '.' + x.value, ...x, selected: String(v) === x.value, pick: () => pick(x.value) })) : undefined };
    },
    filters: f => {
      const fs = filtersOf(f), vs = filterValues(f);
      const set = (x, to) => { const { [x.name]: _, ...rest } = picked(f); change(f, 'picked', same(to, x.default) ? rest : { ...rest, [x.name]: to }); };
      const narrowing = fs.filter(x => x.narrows && !same(vs[x.name], x.default));
      return { is: 'filters', name: 'filters', narrowing: narrowing.length,
        filters: fs.map(x => { const v = vs[x.name], all = [].concat(v); return { is: 'filter', ...x, value: v, pick: to => set(x, to),
          options: x.options && x.options.map(y => ({ is: 'option', name: x.name + '.' + y.value, ...y, selected: all.includes(y.value), pick: () => set(x, x.several ? (v.includes(y.value) ? v.filter(z => z !== y.value) : [...v, y.value]) : y.value) })) }; }),
        ...(narrowing.length ? { clear: { is: 'action', name: 'clear', do: () => change(f, 'picked', Object.fromEntries(list(picked(f)).filter(([k]) => !fs.find(x => x.name === k && x.narrows)))) } } : {}) };
    },
    fields: f => ({ is: 'field', name: f.name, hint: words(f.o, f.c.hint), typed: stateOf(f, 'typed'), value: stateOf(f, 'value'), type: w => change(f, 'typed', w), enter: w => change(f, 'value', w ?? stateOf(f, 'typed')) }),
    lists: f => {
      const d = dataOf(f), c = f.c;
      return { is: 'list', name: f.name, title: words(f.o, c.title), status: d.status, total: d.total, groups: d.groups, items: d.items.map(item), ...(d.items.length ? {} : { empty: words(f.o, c.empty), offers: c.offers && offer(f.o, c.offers) }) };
    },
    actions: f => ({ is: 'action', name: f.name, label: words(f.o, f.c.label), do: () => {} }),
    pages: f => ({ is: 'action', name: f.name, label: words(root, f.c.title), do: () => {} })
  };
  const show = (o, name) => fill[find(o, name).part](find(o, name));
  // an option named as something to do: “place.search”. One that would change nothing isn't there
  const offer = (o, path) => { const [a, b] = path.split('.'), x = show(o, a), y = x.options.find(q => q.value === b); return y.selected ? undefined : { is: 'action', name: path, label: y.label, do: y.pick }; };
  const typeOf = t => { const x = A.types[t], b = x.like ? typeOf(x.like) : {}; return { ...b, ...x, actions: { ...b.actions, ...x.actions }, links: { ...b.links, ...x.links } }; };
  function item(d) {
    const t = typeOf(d.type), around = { id: d.id, has: {}, up: null }, say2 = w => typeof w === 'string' ? (w[0] === '$' ? d[w.slice(1)] : say(w, {})) : say(w.text, Object.fromEntries(list(w.args).map(([k, v]) => [k, String(v)[0] === '$' ? d[v.slice(1)] : v])));
    return { is: 'item', ...d, name: d.type, opens: t.opens, actions: d.can.filter(a => t.actions[a]).map(a => ({ is: 'action', name: a, label: say2(t.actions[a].label), do: () => {} })), press: () => {} };
  }
  const layer = (o, which) => o.has[which] && { is: which, name: which, title: words(o, o.has[which].title), shows: o.has[which].shows.map(n => show(o, n)) };
  function page(name) {
    const o = pageOf(name), f = layerOf(o);
    return { is: 'page', name, title: words(o, o.has.title), open: stateOf(f, 'open'), scroll: stateOf(f, 'scroll'), back: layer(o, 'back'), front: layer(o, 'front'),
      toggleOpen: { is: 'action', name: 'toggleOpen', do: () => change(f, 'open', !stateOf(f, 'open')) } };
  }
  return {
    app: () => ({ is: 'app', name: 'app', title: words(root, A.title), choices: { place: show(root, 'place') }, shows: A.navigation.shows.map(n => show(root, n)), over: A.over.map(n => show(root, n)), page: page(read(root, 'place')) }),
    read: (path, p) => read(p ? pageOf(p) : root, path)
  };
}
