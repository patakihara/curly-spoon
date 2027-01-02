// app.json → the form of ../like, which ../like/today.mjs turns into today's config: so today's core runs every scene from app.json. For the run only.
// The three rules of schemas.ts are written out here as conditions, by rule and not by page. What today's data calls otherwise stands in FIELDS and TYPES.
import { readFileSync } from 'node:fs';
import { whole, look, map, appScope, playerScope, typeScope, pageScope } from './names.mjs'; import { TEXTS } from './texts.mjs';
const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url))), isObj = o => !!o && typeof o === 'object' && !Array.isArray(o), clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)), J = JSON.stringify;
const eq = (path, equals) => ({ path, equals }), not = c => ({ not: c }), all = l => l.length > 1 ? { all: l } : l[0], when = (l, it) => l.length ? { if: all(l), then: it } : it;

// ── today's data, where it has another name for a field, or says in another way that it is there
const some = p => not(eq(p, null));
const FIELDS = {
  songs: { as: 'tracks', there: e => [not(eq(e + '.dimmed', true)), some(e + '.tracks.0')] }, startAt: { as: 'resumeAt' }, startMs: { as: 'resumeMs' },
  missing: { as: 'id', there: e => [eq(e + '.requestable', true)] }, waiting: { as: 'id', there: e => [eq(e + '.request', 'progress')] }, failed: { as: 'id', there: e => [eq(e + '.request', 'failed')] },
  outside: { as: 'id', there: e => [eq(e + '.keepable', true)] }, author: { there: e => [some(e + '.author'), not(eq(e + '.domain', 'music'))] } };
const TYPES = { podcast: e => [some(e + '.host')], playable: e => [some(e + '.domain'), eq(e + '.entries', null)] };   // how to tell one, where a rule needs it
const NAMES = { browse: { category: 'f' }, search: { query: 'q', category: 'kind' }, person: { tab: 'section' } }, ACTS = { play: 'playNow', copyLink: 'link' }, OFFERED = { allCategories: 'clearKind' };
const SOURCES = { home: 'content:browse', library: 'content:library', search: 'content:search', suggestions: 'suggest', recent: 'layer:nowPlaying:recent', saved: 'layer:nowPlaying:saved', downloads: 'layer:Dedede:downloads', queue: 'nowPlaying', lyrics: 'nowPlaying', related: 'nowPlaying' };
const VERBS = { jumpTo: 'playIndex', undo: 'undoRemove', addLast: 'enqueue', playThese: 'playQueue' };

export function form(A0, looks, backend, like) {
  const W = whole(A0), app = appScope(W), player = playerScope(W, app);
  // ── names and values. cx: { s: scope, e: the item ('$entry', '$about'), page }
  const own = (cx, n) => (NAMES[cx.page] || {})[n] || n;
  const field = (e, n) => e + '.' + (FIELDS[n]?.as || n);
  function path(p, cx) {
    const [a, b, ...r] = p.slice(1).split('.'), rest = [b, ...r].filter(Boolean).map(x => '.' + x).join('');
    if (['index', 'more'].includes(a)) return '$entry.' + a; if (a === 'moved') return '$entry' + rest; if (a === 'over' && b) return '$move.over' + rest;
    const x = look(cx.s, a); if (!x) throw Error(cx.page + ': ' + p);
    if (x.is === 'choice') { const at = a in W.choices ? '$app.' : a in W.player.choices ? '$player.' : '$'; return at + (at === '$' ? own(cx, a) : a) + (b === 'label' ? '.words' : rest); }
    if (x.is === 'list') return b === 'total' ? '$total' : '$entries.items.0' + rest;
    if (x.is === 'filters') return '$' + b + (r[0] === 'label' ? '.words' : '');
    if (x.is === 'tab') return '$' + own(cx, 'tab'); if (x.is === 'title') return x.in?.of === 'page' ? `$${own(cx, 'tab')}.words` : '$title';
    if (x.is === 'current') return '$player.current' + rest; if (a === 'minutesLeft') return '$player.sleepMinutes';
    return field(cx.e, a) + rest;
  }
  const val = (v, cx) => typeof v === 'string' && v[0] === '$' ? path(v, cx) : v;
  const PLAYING = { any: [eq('$player.status', 'playing'), eq('$player.status', 'loading')] };
  function words(w, cx) {
    if (w === undefined) return undefined; if (typeof w === 'string') return w[0] === '$' ? path(w, cx) : { text: w };
    const text = TEXTS.en[w.text];
    return { text: w.text, args: map(w.args, (v, k) => {
      if (v === '$playing') return { if: PLAYING, then: 'true', else: 'false' }; if (v === '$expanded') return { if: eq('$bar.expanded', true), then: 'true', else: 'false' };
      if (v === '$subscribed') return { if: eq(cx.e + '.subscribed', true), then: 'true', else: 'false' };
      const p = val(v, cx); return text.includes(`{${k}, select, none {`) ? { if: p === '$player.current.id' ? eq('$player.status', 'idle') : eq(p, ''), then: 'none', else: p } : p; }) };
  }
  // ── what an action does, and (rules 2 and 3) what must be there for it and when it would change nothing
  const says = (m, cx) => m && clean({ say: words(m.say, cx), offer: m.undo ? { label: { text: 'common.undo' }, does: does(m.undo, cx) } : m.offers ? { label: words(m.offers.label, cx), does: does(m.offers.does, cx) } : undefined });
  function does(d, cx) {
    if (d.do) {
      const w = map(d.with, v => val(v, cx)), skip = { skipBack: -1000, skipForward: 1000 }[d.do], it = clean({ do: '$player.' + (skip ? 'seekBy' : d.do === 'addNext' ? 'enqueue' : VERBS[d.do] || d.do),
        with: skip ? { ms: skip, times: w.seconds } : w.these ? clean({ ...(d.do === 'addNext' ? { next: true } : {}), tracks: w.these, start: w.start, positionMs: w.position }) : d.with ? w : undefined });
      return d.done ? [it, says(d.done, cx)] : it;
    }
    if (d.send) return clean({ send: d.send, with: d.with && d.send !== 'removeDownloads' ? map(d.with, v => val(v, cx)) : undefined, done: says(d.done, cx), failed: says(d.failed, cx) });
    if (d.copyLink) return { copyLink: cx.e, done: says(d.done, cx), failed: says(d.failed, cx) };
    if (d.toggle) return { toggle: cx.e + '.' + d.toggle };
    if (d.open) return clean({ open: d.open === 'player' ? 'nowPlaying' : d.open, at: d.open === 'search' ? '$q' : undefined, set: d.set });
    if (d.back) return { leave: true };
    const [k, v] = Object.entries(d.set)[0]; if (k === 'position') return { do: '$player.seek', with: { positionMs: val(v, cx) } };
    if (k.endsWith('passed')) return { set: { ['$app.' + { signIn: 'signedIn', welcome: 'onboarded' }[k.split('.')[1] ? k.split('.')[0] : cx.page]]: v } };
    return { set: { [own(cx, k)]: val(v, cx) } };
  }
  function there(d, cx) {
    const out = [];
    for (const v of Object.values(d.with || {})) if (v[0] === '$') { const [a, b] = v.slice(1).split('.'), x = look(cx.s, a); if (x?.is === 'field' && x.maybe) out.push(...(FIELDS[a]?.there || (e => [some(e + '.' + a)]))(cx.e)); if (x?.is === 'list' && b === 'items') out.push(not(eq('$entries.items.0.count', 0))); }
    if (['jumpTo', 'moveNext'].includes(d.do)) out.push(not(eq('$entry.current', true)));
    if (d.toggle) out.push(...TYPES.podcast(cx.e));
    if (d.copyLink) out.push(...TYPES.playable(cx.e));
    for (const [k, v] of Object.entries(d.set || {})) if (look(cx.s, k)?.is === 'choice' && k !== 'position') out.push(v === '$more' ? some('$entry.more') : not(eq('$' + own(cx, k), v)));
    return out;
  }
  const action = (a, cx) => clean({ label: words(a.label, cx), short: words(a.short, cx), on: a.does.toggle ? cx.e + '.' + a.does.toggle : undefined,
    does: a.asks ? { ask: { title: words(a.asks.title, cx), text: words(a.asks.text, cx), confirm: { label: words(a.asks.confirm, cx), does: does(a.does, cx) } } } : does(a.does, cx) });
  const act = (a, cx, more = []) => when([...more, ...there(a.does, cx)], action(a, cx));
  const option = (c, cx) => Array.isArray(c.options) ? c.options.map(o => ({ value: String(o), label: words({ ...c.option, args: map(c.option.args, v => v === '$option' ? o : v) }, cx) })) : Object.entries(c.options).map(([value, l]) => ({ value, label: words(l, cx) }));
  const choice = (n, c, cx, at = '$') => clean({ value: at + (at === '$' ? own(cx, n) : n), label: words(c.label, cx), placeholder: words(c.hint, cx), description: words(c.about, cx), options: c.options && option(c, cx), min: c.range?.[0], max: c.range?.[1], step: c.step });

  // ── state policies
  const ON = (o, cx) => o === 'leave' ? ['deckSwitch'] : o === 'anything' ? ['scrollTop', 'deckSwitch', 'reselectDeck', 'open', 'back', 'setParams', 'toggleParam', 'pressed'] : o === 'open' ? ['layerOpen'] : typeof o === 'string' ? [o]
    : o.again === 'place' ? ['reselect'] : o.again ? [{ pressedAgain: '$' + own(cx, o.again) }] : o.type ? [{ typing: '$' + own(cx, o.type), editing: true }, { typed: '$' + own(cx, o.type) }]
      : look(cx.s, o.change)?.it?.statePolicy?.value?.waits ? ['applyParams', { setParams: { apply: true } }] : [{ changed: '$' + own(cx, o.change) }];
  const changes = (l, cx) => (l || []).flatMap(r => ON(r.on, cx).map(on => ({ on, set: r.set })));
  const valued = (c, cx, tabs) => { const p = c.statePolicy.value, d = p.default; return clean({ default: typeof d === 'string' && d[0] === '$' ? path(d, cx) : d, per: tabs ? '$' + own(cx, 'tab') : undefined, waits: p.waits, back: p.inHistory ? 'undoesIt' : undefined, changes: p.reactions && changes(p.reactions, cx) }); };
  const revealed = (p, cx) => { const o = p.statePolicy?.backOpen || {}, b = W.statePolicy.backOpen; return { default: o.default ?? b.default, changes: [...changes(b.reactions, cx), ...changes(o.reactions, cx), { on: 'pressed', set: 'toggle' }] }; };   // rule 1, for each reaction

  // ── looks: a choice by a value → a condition on each
  const BY = { width: v => eq('$app.wide', v === 'wide'), $type: (v, cx) => v === 'podcast' ? eq(cx.e + '.domain', 'podcasts') : eq(cx.e + '.kind', v), $queued: (v, cx) => eq(cx.e + '.queued', v === 'nothing' ? 'nothingIs' : v), $featured: (v, cx) => eq(cx.e + '.featured', true), $reason: (v, cx) => eq(cx.e + '.followable', true), '$filters.narrowing': v => eq('$filters.picked', +v), '$query.typing': v => eq('$q.typing', v === 'true') };
  const test = (by, v, cx) => (BY[by] || (v => eq(by === '$tab' ? '$tab' : '$' + own(cx, by.slice(1)), { true: true, false: false }[v] ?? v)))(v, cx);
  function flat(l, cx, c = []) {   // → [{ use, if, … }]
    return (l || []).flatMap(u => { if (!u.by) return [{ ...(typeof u === 'string' ? { use: u } : u), ...(c.length ? { if: c } : {}) }];
      const ks = Object.keys(u.is).filter(k => k !== 'otherwise'); return Object.entries(u.is).flatMap(([k, x]) => flat(x, cx, [...c, ...(k === 'otherwise' ? ks.map(v => not(test(u.by, v, cx))) : [test(u.by, k, cx)])])); });
  }

  // ── a page, its tabs taken together: what only some tabs have is there for those
  function page(p, up, key, e, out) {
    const cx = { s: pageScope(p, up), e, page: key }, tabs = Object.entries(p.tabs || {}).map(([n, t]) => ({ n, t, cx: { ...cx, s: pageScope(t, cx.s) } })), T = '$' + own(cx, 'tab');
    const parts = tabs.length ? [{ t: { ...p, tabs: 0 }, cx }, ...tabs] : [{ t: p, cx }], w = looks.pages[key], fs = backend[key] || [];
    const only = ns => { const miss = tabs.filter(x => !ns.includes(x.n)); return !tabs.length || !miss.length ? [] : ns.length < miss.length ? [{ any: ns.map(n => eq(T, n)) }] : miss.map(x => not(eq(T, x.n))); };
    const each = f => { const m = new Map(); for (const x of parts) for (const [n, v] of Object.entries(x.t[f] || {})) m.has(n) ? m.get(n).in.push(x.n) : m.set(n, { v, cx: x.cx, in: [x.n], tab: !!x.n }); return m; };
    // the same for all tabs, or one for each
    const pick = f => { const g = new Map(); for (const x of tabs.length ? tabs : parts) { const v = f(x.t, x.cx); if (v === undefined) continue; const k = J(v).replaceAll(/,"kind":"\$kind"/g, ''); g.has(k) ? g.get(k).in.push(x.n) : g.set(k, { v, in: [x.n] }); } const l = [...g.values()].sort((a, b) => a.in.length - b.in.length); const last = l.pop(); return l.reduce((z, x) => ({ if: eq(T, x.in[0]), then: x.v, else: z }), last?.v); };
    const SP = {}, back = { controls: {}, actions: {} }, front = { controls: {}, actions: {} };
    if (tabs.length) { SP[own(cx, 'tab')] = { default: p.statePolicy.tab.default }; if (key !== 'player') back.controls[own(cx, 'tab')] = { value: T, options: tabs.map(x => ({ value: x.n, label: words(x.t.title, cx) })) }; }
    for (const [n, x] of each('choices')) { const c = choice(n, x.v, x.cx); if (x.v.data) { back.controls.suggestions = { value: c.value, label: c.label, options: '$suggestions' }; } (['view'].includes(n) && key === 'search' || n === 'find' && key !== 'collection' ? front : back).controls[own(cx, n)] = when(x.tab ? only(x.in) : [], c); SP[own(cx, n)] = valued(x.v, x.cx, x.tab && tabs.length); }
    for (const f of fs) if (f.own) { const { name, own: o, default: d, url, if: q, ...c } = f; back.controls[name] = when(q ? [q] : [], { value: '$' + name, ...c }); SP[name] = clean({ default: d, per: key === 'library' ? '$tab' : undefined, url }); }
    const filters = parts.some(x => x.t.filters) && fs.some(f => !f.own); if (filters) { back.filters = '$filters'; SP.picked = clean({ default: {}, per: key === 'library' ? '$tab' : undefined, url: key === 'library' || undefined }); }
    if (key === 'library') back.actions.clearFilters = when([not(eq('$filters.picked', 0))], { label: { text: 'filters.clear' }, does: { reset: ['$picked'] } });
    for (const [n, x] of each('actions')) if (n !== 'goSearch' && n !== 'allCategories') front.actions[n] = act(x.v, x.cx);
    if (p.statePolicy?.backOpen || w.drawn === 'backdrop') SP.backOpen = key === 'player' ? { default: p.statePolicy.backOpen.default, changes: changes(p.statePolicy.backOpen.reactions, cx) } : revealed(p, cx);
    if (key === 'person') { for (const n of ['findOpened', 'findClosed']) SP[n] = { default: false, changes: [{ on: 'scrollTop', set: 'default' }, { on: { changed: T }, set: 'default' }] }; SP.scroll = { default: 0, per: T, changes: [{ on: 'changed', set: 'default' }, { on: 'reselect', set: 'default' }] }; }
    // its list
    const lists = tabs.length ? tabs.map(x => [x.n, ...(Object.entries(x.t.lists || {})[0] || []), x.cx]) : Object.entries(p.lists || {}).slice(0, 1).map(([n, l]) => [n, n, l, cx]);
    const listOf = (l, lx) => clean({ empty: words(l.empty, lx), emptyAction: l.offers ? offered(l.offers, lx) : undefined, groupAction: l.groupActions ? map(l.groupActions, a => act(a, lx)) : key === 'player' && l.each ? { clearUpNext: when([eq('$entry.section', 'next'), not(eq('$entry.note', true))], action(W.player.actions.clearNext, lx)) } : undefined,
      press: l.each ? does(l.each.actions[l.each.press].does, lx) : key === 'player' && l.data.from === 'lyrics' ? [does(W.types.line.actions.jump.does, { ...lx, s: typeScope(W.types.line, player), e: '$entry' }), { set: { following: true } }] : undefined,
      move: l.move && does(l.move, lx), follow: key === 'player' && l.data.from === 'lyrics' ? { label: { text: 'player.follow' }, does: { set: { following: true } } } : undefined });
    function offered(n, lx) { const a = look(lx.s, n).it; return { [OFFERED[n] || n]: act(a, lx) }; }
    if (lists.length && lists[0][2]) {
      const from = lists[0][2].data.from, src = SOURCES[from] || (/^[A-Z]/.test(from) ? 'layer:Dedede:' + from : from), ask = e === '$about' ? { from: src, with: { id: '$about.id' } } : key === 'player' ? { from: src, with: { queue: '$player.queue', index: '$player.index', order: '$player.order' } } : src;
      out.data = { entries: ask, total: 0, ...(key === 'search' ? { suggestions: { from: 'suggest', with: { prefix: '$q.typed' } } } : {}) };
      const ls = lists.map(([n, , l, lx]) => [n, listOf(l, lx)]), same = new Set(ls.map(x => J(x[1]))).size === 1;
      front.list = { of: '$entries', ...(same ? ls[0][1] : { by: T, is: Object.fromEntries(ls), empty: { if: eq('$player.status', 'idle'), then: { text: 'player.nothing' }, else: { if: eq(T, 'lyrics'), then: { text: 'player.noLyrics', args: { playing: 'yes' } }, else: { text: 'player.nothing' } } } }) };
      const rows = flat(w.front.list.rows, { ...cx, e: '$entry' }); if (rows.length) front.list.actions = Object.fromEntries(rows.map(r => { const n = r.name || ACTS[r.use] || r.use; return [n, '$entry.' + n]; }));
    }
    front.title = pick((t, tx) => words(t.front?.title, tx)) ?? words(p.front?.title, cx);
    out.title = p.title ? words(p.title, cx) : '$about.title'; out.statePolicy = Object.fromEntries(Object.entries(SP).filter(([k, v]) => !(k === 'backOpen' && J(v) === J(revealed({}, cx)))));
    if (W.places[key]) for (const k of Object.keys(out.statePolicy)) if (!(k in { backOpen: 1 })) out.statePolicy[k].url = true;   // an address holds all that is chosen in a place
    return Object.assign(out, { back, front });
  }
  // what a page's looks add: the places of things, as ../like's where.json has them
  function where(key, pg, cx) {
    const w = JSON.parse(J(looks.pages[key])), c1 = { ...cx, page: key }, B = pg.back, F = pg.front, all2 = l => l.length ? all(l) : undefined;
    const USE = { navigation: '$app.menu', search: '$app.search', account: '$app.account', 'tab.label': '$tab.words', menu: '$about.menu', 'filters.rest': 'filters', 'filters.clear': 'clearFilters', 'filters.narrowing': 'text', reveal: 'filter', 'query.options': 'suggestions', title: 'title' };
    const PLAY = { play: 'playNow', playNext: 'playNext', playLast: 'playLast', request: 'request', subscribe: 'subscribe' };
    const put = (l, rows) => { const seen = new Map(); flat(l, c1).forEach(u => { const n = u.use; if (n in PLAY && cx.e === '$about') { const k = PLAY[n]; seen.has(k) ? seen.get(k).cs.push(u.if || []) : seen.set(k, { cs: [u.if || []], k, n }); } });
      const done = new Set(), l2 = flat(l, c1); return l2.flatMap(u => { const n = u.use;
        if (n in PLAY && cx.e === '$about') { const k = PLAY[n]; if (done.has(k)) return []; done.add(k); const cs = seen.get(k).cs.filter(c => c.length), or = cs.length ? [cs.length > 1 ? { any: cs.map(all) } : all(cs[0])] : [], t = W.types[n === 'subscribe' ? 'podcast' : 'collection'].actions[n];
          B.actions[k] = when([...or, ...(n === 'subscribe' ? [] : there(t.does, { s: typeScope(W.types.collection, app), e: '$about' }))], '$about.' + k); return [k]; }
        let m = USE[n] ?? (n.startsWith('filters.') ? n.slice(8) : own(c1, n)); 
        if (m === 'text') { (F.texts ||= {}).text = when(u.if, { text: 'filters.summary', args: { count: '$filters.picked' } }); return [m]; }
        if (m === 'filter') { F.actions.filter = when(u.if, { label: { text: 'filters.open' }, does: { toggle: '$backOpen' } }); return [m]; }
        const again = l2.filter(y => y.use === n && !y.name); if (again.length > 1 && again[0] !== u) return []; if (again.length > 1) u = { ...u, if: [{ any: again.map(y => all(y.if)) }] };
        const { if: q, use, name, words: ws, ...more } = u, o = clean({ use: m, name: name || (m === 'suggestions' ? 'q' : undefined), if: q && all2(q), ...more }); return [Object.keys(o).length > 1 || rows ? o : m]; }); };
    const rs = l => put(l, true);
    if (w.back.header) w.back.header = put(w.back.header); for (const k of ['controls', 'panel']) if (w.back[k]) w.back[k] = rs(w.back[k]); for (const k of ['actions', 'panelActions', 'body']) if (w.back[k]) w.back[k] = put(w.back[k]);
    if (w.front.header) w.front.header = put(w.front.header); if (w.front.controls) w.front.controls = rs(w.front.controls); if (w.front.body) w.front.body = w.front.body.map(u => u.use?.startsWith('filters.') ? { ...u, use: u.use.slice(8) } : u);
    if (w.front.collapse?.by) w.front.collapse = { if: { env: 'layout', equals: 'compact' }, then: 'full', else: 'partial' };
    const l = w.front.list; if (l?.by) w.front.list = key === 'library' ? { shows: { by: '$view', is: l.is.otherwise.is, when: { if: eq('$tab', 'requests'), then: 'list' } }, noPress: l.noPress } : { shows: { by: '$' + own(c1, l.by.slice(1)), is: l.is }, noPress: l.noPress };
    return w;
  }

  // ── the app
  const WH = { pages: {}, layers: { ...looks.layers }, menu: { leaves: ['playTop', ...looks.menu.besides] } }, pages = {}, mk = (key, p, up, e = '$entry') => { const o = page(p, up, key, e, {}); WH.pages[key] = where(key, o, { s: pageScope(p, up), e }); return o; };
  const decks = map(W.places, (p, k) => clean({ label: words(p.title, { s: app }), page: mk(k, p, app), statePolicy: p.statePolicy?.stack && { stack: { changes: changes(p.statePolicy.stack.reactions, { s: app }) } } }));
  const S = W.over.settings, typed = { shelfPage: 'shelf', person: 'person', collection: 'collection', episode: 'episode' };
  for (const [k, t] of Object.entries(typed)) pages[k] = mk(k, W.types[t].page, typeScope(W.types[t], app), '$about');
  const settingsScope = pageScope(S, app);
  for (const [k, p] of Object.entries(S.pages)) pages[k] = mk(k, p, settingsScope); for (const [k, p] of Object.entries(W.player.page.pages)) pages[k] = mk(k, p, pageScope(W.player.page, player));
  for (const k of ['playback', 'downloads', 'librarySettings', 'appearance']) pages[k].front.controls = Object.fromEntries(S.pages[k].front.shows.filter(n => n in W.choices).map(n => [n, choice(n, W.choices[n], { s: app }, '$app.')]));
  pages.downloads.front.texts = { used: words(S.pages.downloads.lists.kept.title, { s: pageScope(S.pages.downloads, settingsScope) }) };
  Object.assign(pages.person.back, { texts: { counts: words(W.types.person.page.summary, { s: typeScope(W.types.person, app), e: '$about' }) }, entries: { about: '$about' } });
  for (const k of ['collection', 'episode']) pages[k].back.entries = { about: '$about' };
  Object.assign(pages.episode.front, { texts: { notesTitle: { text: 'episode.notes' }, notes: { if: eq('$notes', 'full'), then: '$about.notes', else: '$about.notesShort' }, moreTitle: words(W.types.episode.page.lists.more.title, { s: app }) }, controls: { notes: like.pages.episode.front.controls.notes } }); pages.episode.statePolicy.notes = { default: 'short' };   // the app component folds the notes
  const settings = mk('settings', { ...S, pages: 0 }, app); settings.data = { entries: 'layer:Dedede:home' };
  settings.front = { list: { of: '$entries' }, actions: Object.fromEntries(['playback', 'downloads', 'librarySettings', 'appearance'].map(k => [k === 'librarySettings' ? 'library' : k, { label: words(S.pages[k].title, { s: app }), detail: words(S.pages[k].summary, { s: app }), does: { open: k } }])) };
  const account = mk('account', W.over.account, app); account.front.entries = { person: { title: { text: 'account.name' }, subtitle: { text: 'account.email' }, image: 'mock:account' } }; account.front.texts = { text: { text: 'account.plan' } };   // what the source “me” would say
  // the player: what of it goes with a song, and with what is spoken
  const P = W.player, pcx = { s: player, e: '$entry', page: 'player' }, now = mk('player', P.page, player), IN = { song: W.types.song.playing, spoken: W.types.spoken.playing }, sp = n => IN.song.includes(n) && IN.spoken.includes(n) ? [] : [IN.spoken.includes(n) ? eq('$player.current.spoken', true) : not(eq('$player.current.spoken', true))], AS = { skipBack: 'rewind', skipForward: 'forward' };
  const figure = { speed: { text: 'player.speedValue', args: { speed: '$player.speed' } }, sleep: { if: eq('$player.sleep', 'timer'), then: { text: 'sleep.left', args: { minutes: '$player.sleepMinutes' } }, else: '' } };
  const pc = (n, c) => ({ ...choice(n, c, pcx, '$player.'), ...(figure[n] ? { figure: figure[n] } : {}) }), num = o => o.map(x => ({ ...x, value: isNaN(x.value) ? x.value : +x.value, ...(x.value === 'off' ? { if: not(eq('$player.sleep', 'off')) } : {}) }));
  const ctl = { position: { value: '$player.position', label: words(P.choices.position.label, pcx) }, shuffle: when(sp('shuffle'), pc('shuffle', P.choices.shuffle)), speed: when(sp('speed'), { ...pc('speed', W.choices.speed), label: { text: 'player.speedLabel', args: { speed: '$player.speed' } } }), repeat: when(sp('repeat'), { ...pc('repeat', P.choices.repeat), options: Object.keys(P.choices.repeat.options) }), sleep: when([eq('$player.current.spoken', true)], pc('sleep', P.choices.sleep)) };
  ctl.speed.then.options = num(ctl.speed.then.options); ctl.sleep.then.options = num(ctl.sleep.then.options);
  const PA = map(P.actions, (a, n) => when(IN.song.includes(n) || IN.spoken.includes(n) ? sp(n) : [], { ...action(a, pcx), ...(AS[n] ? { figure: '$app.skipSeconds' } : {}) })), actions = Object.fromEntries(Object.entries(PA).filter(([n]) => n !== 'clearNext').map(([n, a]) => [AS[n] || n, a]));
  const lab = k => ({ label: words(P.page.pages[k].title, pcx), does: { open: k } });
  Object.assign(now.back, { controls: ctl, entries: { track: '$player.current', about: '$player.current.about' }, actions: { more: { label: { text: 'action.more' }, does: { offer: { recent: lab('recent'), saved: lab('saved'), sleep: { if: { all: [not(eq('$player.status', 'idle')), not(eq('$player.current.spoken', true))] }, then: '$back.sleep' } } } }, ...map(actions, (a, n) => '$player.' + n) } });
  now.front.controls = { tab: { value: '$tab', options: Object.entries(P.page.tabs).map(([n, t]) => { const need = (Object.values(t.lists)[0].data.with || []).map(x => x.split('.')).filter(([a, b]) => a === 'current' && b !== 'id' && !(b in (W.types.spoken.fields || {}))); return clean({ value: n, label: words(t.title, pcx), if: need.length ? not(eq('$player.current.spoken', true)) : undefined }); }) } };
  const over = o => ({ default: false, back: 'undoesIt', changes: [...changes(W.statePolicy.over.reactions.filter(r => r.on === 'leave'), { s: app }), { on: 'reselectDeck', set: 'default' }, { on: { opened: o }, set: 'default' }] });   // one at a time
  const D = looks.drawer, menu = { title: { text: D.title }, front: { actions: Object.fromEntries(D.shows.map(x => { const n = x.use || x, open = { open: n }, close = { close: 'menu' }; return [x.name || n, { label: { text: x.words || (W.places[n] || W.over[n]).title }, does: W.places[n] ? [open, close] : [close, open] }]; })) } }; WH.pages.menu = looks.pages.menu;
  const layers = {
    nowPlaying: { label: words(P.page.title, pcx), page: now, statePolicy: { open: { default: P.statePolicy.open.default, changes: Object.keys(W.places).map(p => ({ on: { focused: p }, set: 'default', side: 'auto' })) }, stack: { changes: changes(P.statePolicy.stack.reactions, pcx), opensOn: '$' + P.opensIn } } },
    settings: { label: words(S.title, { s: app }), page: settings, statePolicy: { open: over('account') } },
    menu: { label: { text: 'layer.menu' }, page: menu, statePolicy: { open: { default: false, changes: [{ on: 'deckSwitch', set: 'default' }] }, stack: { changes: [{ on: 'layerOpen', set: 'default' }] } } },
    account: { label: words(W.over.account.title, { s: app }), page: account, statePolicy: { open: over('settings'), stack: { changes: [{ on: 'layerOpen', set: 'default' }] } } } };
  const gates = map(W.gates, (g, k) => { const o = page(g, app, k, '$entry', {}); WH.pages[k] = looks.pages[k]; const a = Object.entries(g.actions)[0]; return { if: eq('$app.' + { signIn: 'signedIn', welcome: 'onboarded' }[k], false), page: { title: o.title, front: { texts: { message: words(g.summary, { s: app }) }, actions: { gateAction: action(a[1], { s: app, page: k }) } } } }; });
  // ── what can be done with an entry: every type's actions together, each where what it needs is there
  const acts = {}, E = '$entry', each = P.page.tabs.queue.lists.queue.each.actions, inQueue = some(E + '.index'), add = (n, a, cx, more = []) => { acts[n] ??= act(a, cx, more); };
  for (const [tn, t] of Object.entries(W.types)) { if (t.fields?.at) continue; const cx = { s: typeScope(t, app), e: E, page: 'entry' };
    for (const [n, a] of Object.entries(t.actions || {})) { add(ACTS[n] || n, a, cx, n in each ? [eq(E + '.index', null)] : []); if (n in each) add({ play: 'queuePlay', playNext: 'queueNext' }[n], each[n], { ...cx, s: pageScope(P.page, player) }, [inQueue]); if (n === 'playNext') add('removeQueued', each.remove, { ...cx, s: pageScope(P.page, player) }, [inQueue]); }
    for (const [n, l] of Object.entries(t.links || {})) acts['go' + n[0].toUpperCase() + n.slice(1)] ??= when([...(FIELDS[n]?.there || (e => [some(e + '.' + n)]))(E), not(eq(`${E}.${n}.id`, '$about.id'))], { label: words(l.label, cx), does: { open: `${E}.${n}` } }); }
  const top = acts.playNow, rows = flat(looks.pages.search.front.list.rows, { s: app, e: E });
  acts.playTop = { if: all([...rows.find(r => r.name === 'playTop').if, top.if]), then: { ...top.then, label: { text: 'search.playItem', args: { title: E + '.title' } } } };
  const order = ['playNow', 'queuePlay', 'playNext', 'queueNext', 'removeQueued', 'playLast', 'cancelRequest', 'retryRequest', 'removeRequest', 'goAlbum', 'goArtist', 'goAuthor', 'goBook', 'goSeries', 'goShow', 'link'];
  const entry = { press: like.entry.press, actions: Object.fromEntries([...order, ...Object.keys(acts).filter(n => !order.includes(n))].filter(n => acts[n]).map(n => [n, acts[n]])) };
  const N = W.navigation, title = (n, t) => ({ label: { text: t }, does: n === 'menu' ? { open: 'menu' } : clean({ open: n, at: n === 'search' ? '$q' : undefined }) });
  const app2 = { name: { text: W.title }, start: '$' + W.statePolicy.place.default, languages: { default: W.choices.locale.statePolicy.value.default, supported: Object.entries(W.languages).map(([id, dir]) => ({ id, dir })) }, keys: map(W.shortcuts, d => does(d, { s: app })),
    statePolicy: { ...map(W.choices, c => ({ default: c.statePolicy.value.default, kept: true })), signedIn: { default: W.gates.signIn.statePolicy.passed.default, kept: true }, onboarded: { default: W.gates.welcome.statePolicy.passed.default, kept: true }, subscribed: { default: [], kept: true } },
    actions: { menu: title('menu', 'drawer.open'), search: title('search', W.places.search.title), account: title('account', W.over.account.title) }, decks,
    bar: { statePolicy: { expanded: { default: N.statePolicy.expanded.default, changes: [{ on: 'toggleNavigation', set: 'toggle' }] }, labelsHidden: { default: N.statePolicy.labelsHidden.default, changes: changes(N.statePolicy.labelsHidden.reactions, { s: app }) } },
      actions: { labels: { label: { if: eq('$bar.expanded', true), then: { text: 'drawer.close' }, else: { text: 'drawer.open' } }, does: { toggle: '$bar.expanded' } }, settings: title('settings', S.title), account: title('account', W.over.account.title) } },
    pages, layers, gates, entry, player: { statePolicy: {}, actions: Object.fromEntries(Object.entries(actions)) }, notice: W.notice, splash: W.splash, pageStatePolicy: { ...like.pageStatePolicy, backOpen: revealed({}, { s: app }) }, types: like.types, sources: like.sources };
  return { A: app2, WH, BE: map(backend, v => Array.isArray(v) ? v.filter(f => !f.own) : v) };
}
export const files = () => [json('app.json'), json('looks.json'), json('backend.json'), json('../like/app.json')];
