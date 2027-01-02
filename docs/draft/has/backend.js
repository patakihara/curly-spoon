// Today's made-up backend, answering in the new shape: which filters there are, what an item is and what can be done with it, its groups and its total.
// A real backend would say these itself. `old` is today's data source, `say` words a text in the app's language.
import { groupKey } from '../../../core/navigation.js';
export function backendOf(old, say, few) {
  const word = t => t == null ? t : typeof t === 'string' ? t : Array.isArray(t) ? t.map(word).filter(Boolean).join(' · ') : say(t.text, t.args || {});
  const get = (s, p) => old.get(s, p), opts = (s, p) => get(s, p).items.map(o => ({ value: o.value, label: word(o.label) }));
  const optionsOf = (name, tab) => { const r = old.get('options:library.' + name, { tab }); return (r.items || r).map(o => ({ value: o.value, label: word(o.label) })); };
  const typeOf = i => i.opens?.template === 'person' ? 'person' : i.opens?.template === 'episode' ? 'episode' : !i.opens ? 'song' : i.kind === 'series' ? 'series' : i.kind === 'playlist' ? 'playlist' : i.domain === 'podcasts' ? 'podcast' : i.domain === 'audiobooks' ? 'book' : 'album';
  const can = (i, t) => [i.tracks && !i.dimmed && ['play', 'playNext', 'playLast'], i.requestable && 'request', i.request === 'failed' && 'retryRequest', i.request && 'removeRequest', i.followable && 'subscribe', i.keepable && 'keep', 'copyLink'].flat().filter(Boolean);
  const item = i => { const type = typeOf(i); return { type, id: i.id, title: word(i.title), subtitle: word(i.subtitle), image: i.image, domain: i.domain, year: i.year, progress: i.progress, dot: word(i.dot), songs: i.tracks || (i.track && [i.track]), can: can(i, type), away: !!i.dimmed,
    badge: i.badge && { tone: i.badge.tone, icon: i.badge.icon, label: word(i.badge.label), short: i.badge.short ? word(i.badge.short) : null } }; };
  // items stand in the order of their groups
  const key = (i, tab, sort) => tab === 'requests' ? word(i.group) : sort === 'name' ? groupKey(i.title, 'initial') : sort === 'year' ? groupKey(i.year, 'decade') : null;
  function grouped(items, f) {
    if (f(items[0] || {}) === null || !items.length) return { items };
    const m = new Map(); items.forEach(i => { const k = f(i); m.has(k) ? m.get(k).push(i) : m.set(k, [i]); });
    return { items: [...m.values()].flat(), groups: [...m].map(([title, x]) => ({ title, count: x.length })) };
  }
  const SOURCES = {
    libraryFilters({ tab, picked }) {
      const o = (...v) => v.map(([value, id]) => ({ value, label: say(id, {}) }));
      if (tab === 'requests') return { filters: [{ name: 'from', label: say('library.show', {}), options: o(['all', 'browse.all'], ['music', 'library.music'], ['audiobooks', 'library.audiobooks'], ['podcasts', 'library.podcasts']), default: 'all', narrows: false }] };
      const kind = picked.kind ?? 'collections', plain = kind !== 'playlists' && kind !== 'series';
      return { filters: [
        { name: 'kind', label: say('library.show', {}), options: optionsOf('kind', tab), default: 'collections', narrows: false },
        { name: 'sort', label: say('panel.sort', {}), options: o(['name', 'sort.name'], ['year', 'sort.year'], ['added', 'sort.added']), default: 'name', narrows: false },
        ...(plain ? [{ name: 'genre', label: say('library.genre', {}), options: optionsOf('genre', tab), several: true, default: [], narrows: true },
          { name: 'year', label: say(tab === 'music' ? 'library.year' : 'library.when', {}), options: optionsOf('year', tab), default: 'any', narrows: true }] : []),
        ...(plain && picked.year === 'range' ? [tab === 'podcasts' ? { name: 'published', label: '', range: ['', ''], default: ['', ''], narrows: false } : { name: 'years', label: '', range: [1950, 2026], default: [2000, 2026], narrows: false }] : []),
        { name: 'downloaded', label: say('library.downloaded', {}), default: false, narrows: true }] };
    },
    library({ tab, filters, everyone }) {
      const r = get('content:library', { kind: 'collections', genre: [], year: 'any', years: [2000, 2026], published: ['', ''], downloaded: false, sort: 'name', from: 'all', ...filters, tab, everyone });
      const g = grouped(few(r.items), i => key(i, tab, filters.sort));
      return { status: r.status, total: r.total ?? r.items.length, items: g.items.map(item), groups: g.groups };
    }
  };
  return { get(from, given) { if (!SOURCES[from]) throw Error('no source ' + from); return SOURCES[from](given); } };
}
