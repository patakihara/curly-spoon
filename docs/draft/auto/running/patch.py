import re,json,glob,sys
p='repo/core/contracts.js';s=open(p).read()
def r(a,b,n=1):
    global s
    assert s.count(a)>=1,a[:90]; s=s.replace(a,b)
# needs: found in the nearest thing around that offers them
r("  function node(contract, key, ctx, gifts, entity, fill = () => ({}), extra = {}) {\n    const X = SCHEMAS[contract], needs = {};\n    for (const k of Object.keys(X.needs)) { const name = k.replace('?', ''); if (gifts[name] !== undefined) needs[name] = gifts[name]; }\n",
"""  const around = [];   // what each thing around the one being made offers, outermost first
  const offersOf = Object.fromEntries(Object.keys(SCHEMAS).map(id => [id, offered(id)]));
  function node(contract, key, ctx, entity, fill = () => ({}), extra = {}) {
    const X = SCHEMAS[contract], needs = {};
    for (const [name, type] of Object.entries(X.needs)) { const by = around.findLast(o => name in o); needs[name] = (by && by[name]) ?? (type === 'number' ? 0 : null); }
""")
r("value = (p, held) => answer(read(src, p, held), on, extra.scope);","value = p => answer(read(src, p), on, extra.scope);")
r("    const give = (slot, held) => Object.fromEntries(Object.entries(X.contract.slots[slot].gives).map(([k, p]) => [k, value(p, held)]));\n","")
r("""      const { from, while: when } = X.contract.slots[slot];
      return when && !read(src, when) ? null : buttonNode(read(src, from), slotKey(at, slot), bctx, here);""","""      return buttonNode(read(src, X.contract.slots[slot].from), slotKey(at, slot), bctx, here);""")
r("    const slots = Object.fromEntries(Object.entries(fill(give, press)).filter(([, v]) => v));\n","""    around.push(Object.fromEntries(Object.entries(offersOf[contract]).map(([k, p]) => [k, value(p)])));
    const slots = Object.fromEntries(Object.entries(fill(press)).filter(([, v]) => v));
    around.pop();
""")
r("const SCHEMAS = resolvedSchemas();\n","const SCHEMAS = resolvedSchemas();\nconst offered = id => ({ ...(RAW[id].extends ? offered(RAW[id].extends) : {}), ...RAW[id].offers });\n")
r("import { resolvedSchemas } from","import { SCHEMAS as RAW, resolvedSchemas } from")
r("""// held: the config of the thing a slot gives to — $key reads the entry it names, from the first path whose key it has
const read = (src, paths, held = {}) => {
  const path = [].concat(paths).find(p => !p.includes('$') || held[p.split('$')[1]] != null);
  return path && path.split('.').reduce((x, k) => x == null ? x : x[k[0] === '$' ? held[k.slice(1)] : k], src);
};""","const read = (src, path) => [].concat(path)[0].split('.').reduce((x, k) => x == null ? x : x[k], src);")
# nobody hands anything on
s=re.sub(r"\bgive => ",  "() => ", s); s=s.replace("(give, press) => ","press => ")
s=re.sub(r",? ?it => give\('items', it\)","",s)
s=re.sub(r", give\('\w+'(, [\w.]+)?\)","",s)
s=s.replace("give('navigation')","").replace("give('destinations')","").replace("give('entries'), ","").replace("give('items'), ","")
s=re.sub(r"(const \w+ = \((?:[^()]*?)), gifts\)",r"\1)",s)
s=re.sub(r"(function \w+\((?:[^()]*?)), gifts(?=[,)])",r"\1",s)
s=s.replace("function navigationNode(gifts)","function navigationNode()").replace(", gifts, ",", ").replace(", gifts)",")")
s=re.sub(r"node\('(\w+)', (key|'splash'|'nav'|'app'), (\{ within: \[\], page: null \}|ctx), \{\}, ",r"node('\1', \2, \3, ",s)
s=s.replace("node(pc, key, ctx, {}, ","node(pc, key, ctx, ").replace("node(kind, key, { within: [], page: null }, {}, ","node(kind, key, { within: [], page: null }, ").replace("buttonKey(key, cfg.name), ctx, {}, ","buttonKey(key, cfg.name), ctx, ")
open(p,'w').write(s)
s=open(p).read()
r("n.needs.itemAction","n.needs.action",2)
r("itemNode(it, key, ctx, typeof gifts === 'function' ? gifts(it) : gifts)","itemNode(it, key, ctx)")
r("ctx, { title: null, progress: 0, ...gifts }, {","ctx, {")
r("(gifts.openMore || [])","(page.back.openMore || [])")
r("wctx, given, placeholder = false","wctx, placeholder = false")
r("node('item', k, wctx, given, {","node('item', k, wctx, {")
r("(given.itemActions || [])","(around.at(-1).actions && it ? around.findLast(o => 'actions' in o).actions || [] : around.findLast(o => 'actions' in o).actions || [])")
r("(around.at(-1).actions && it ? around.findLast(o => 'actions' in o).actions || [] : around.findLast(o => 'actions' in o).actions || [])","(around.findLast(o => 'actions' in o).actions || [])")
r("          move: press(","          move: !it.movable ? null : press(")
r("...itemWords(it) } }","...itemWords(it), opens: it.opens ? it.opens.kind : null } }")
r("(slot, notice, give) => node('contentState', key + '.' + slot, w, give(slot), { computed: {} },","(slot, notice) => node('contentState', key + '.' + slot, w, { data: notice, computed: {} },")
r("computed.state, give)","computed.state)"); r("computed.banner, give)","computed.banner)")
r("state: st ? { state: st, retry: st !== 'empty' && !!view.retry,","state: st ? { state: st, text: answer(C.empty, page), retry: st !== 'empty' && view.retry ? C.retry : undefined,")
r("{ state: 'offlineStale', retry: !!view.retry }","{ state: 'offlineStale', text: answer(C.empty, page), retry: view.retry ? C.retry : undefined }")
r("k, w, gifts,","k, w,",2)
r("gifts.expanded ?","page.back.expanded ?")
r("gifts.activeDeck","s.activeDeck")
r("press('openMore'","cfg.more && press('openMore'")
r("apply: press('apply'","apply: waiting.length && press('apply'"); r("cancel: press('cancel'","cancel: waiting.length && press('cancel'")
r("computed: { value: String(paramOf(page, it.param) ?? '') } },\n          press","computed: { open: findOpen(page, [it]), value: String(paramOf(page, it.param) ?? '') } },\n          press")
r("const entity = { config: cfg, computed };","const entity = { config: cfg, spec, computed };")
r("deck: given.deck","deck: config.id",2)
s=re.sub(r"destinations: c\.decks\.map\(.*?\),\n","decks: c.decks.map(destinationNode),\n",s)
r("{ config: o, state: entry }","{ config: { ...o, ...o.texts }, state: entry }")
open(p,'w').write(s)
# the two names that differ from their field
for f in glob.glob('repo/app/hires/*/*.json'):
    t=open(f).read(); u=t
    if '"contract": "destination"' in t: u=t.replace('"from": "deck"','"from": "id"')
    if '"contract": "navigation"' in t: u=t.replace('"from": "destinations"','"from": "decks"')
    if u!=t: open(f,'w').write(u)
