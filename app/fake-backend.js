// Backdrop Nav — FAKE BACKEND + TEST FIXTURES for app/app-config.json
// The app itself is app/app-config.json (AppConfig, plain JSON). This file only fakes the backend: a small media catalog (app/catalog.js)
// (music, audiobooks, podcasts), the data sources the config names, and the pages items open. bind(config) → { config, data, fixtures }

import * as CAT from './catalog.js';
import { browseRows } from './auralis/browse.js';
const { MUSIC, BOOKS, SHOWS, SERIES, PLAYLISTS, BEGUN_BOOKS, BEGUN_EPISODES, plain } = CAT;
const OUTSIDE = [...CAT.OUTSIDE, ...CAT.SUGGESTIONS, ...CAT.FEATURED.map(([t, who, day, , art]) => ['book', t, who, +day.slice(0, 4), art])];

// ── where things stand (facts of an item, by its title) ──
const SERIES_OF = {};   // book → [its series' name, its number in it]
SERIES.forEach(x => x.books.forEach((b, i) => { SERIES_OF[b] = [x.name, i + 1]; }));
// not here to play (no tracks of theirs exist): asked for, or not in the library at all
const MISSING = new Set([...CAT.ABSENT, ...CAT.REQUESTED.filter(r => r.status !== 'done').map(r => r.id)]);
// what was asked for, the newest first: how it stands (searching · downloading · importing · failed · done) and, failed, why
let REQUESTS = CAT.REQUESTED;
const DROPPED = new Map();   // requests taken off the list, with their place, to be put back
const requestOf = id => REQUESTS.find(r => r.id === id);
const badge = (tone, icon, id, args, short) => ({ tone, icon, label: { text: id, ...(args ? { args } : {}) }, ...(short ? { short: { text: short, ...(args ? { args } : {}) } } : {}) });
const BADGES = {
  searching: () => badge('busy', 'search', 'badge.searching'),
  downloading: r => badge('busy', 'downloading', 'badge.downloading', { percent: r.percent }, 'badge.percent'),
  importing: () => badge('busy', 'downloading', 'badge.importing'),
  failed: () => badge('error', 'error', 'badge.failed'),
  absent: () => badge('absent', 'cloud_off', 'badge.absent', undefined, 'badge.absentShort')
};
// neither here nor asked for: not in the library, so not listed there
const absent = id => MISSING.has(id) && !requestOf(id);
// what browsing lists: everything but what only a search finds, until it is asked for
// (a song that only streams is not in the library either)
const listed = x => !x.streams && !(x.outside && absent(x.id));
// what an item says while it is not here: its badge, why it cannot be played, and what can be done: a show is
// subscribed to (followable), anything else asked for (requestable), and a request has its own actions
function standing(id) {
  if (!MISSING.has(id)) return {};
  const r = requestOf(id), state = r ? r.status : 'absent', x = byId(id), show = x.domain === 'podcasts';
  return { badge: BADGES[state](r), dimmed: true, reason: r && r.why === 'notFound' ? 'notFound' : state, ...(r ? { request: state === 'failed' ? 'failed' : 'progress' } : { requestable: !show, followable: show }) };
}
// the changes a request can see (DataSource.send)
const CHANGES = {
  request: id => { if (MISSING.has(id) && !requestOf(id)) REQUESTS = [{ id, status: 'searching' }, ...REQUESTS]; },
  keep: id => { const x = byId(id); if (x) x.streams = false; },   // a song that streams is in the library from now on
  retryRequest: id => { REQUESTS = REQUESTS.map(r => r.id === id ? { id, status: 'searching' } : r); },
  removeRequest: id => { const at = REQUESTS.findIndex(r => r.id === id); if (at < 0) return; DROPPED.set(id, { at, request: REQUESTS[at] }); REQUESTS = REQUESTS.filter(r => r.id !== id); },
  // a playlist's song takes another's place; the order lasts while the app runs
  move: (id, { list, over }) => {
    const songs = (C.playlists.find(p => p.id === list) || {}).songs; if (!songs || !songs.includes(id) || !songs.includes(over)) return;
    const to = songs.indexOf(over); songs.splice(songs.indexOf(id), 1); songs.splice(to, 0, id);
  },
  removeDownloads: () => { removedDownloads = true; },
  restoreRequest: id => { const x = DROPPED.get(id); if (!x || requestOf(id)) return; DROPPED.delete(id); REQUESTS = [...REQUESTS.slice(0, x.at), x.request, ...REQUESTS.slice(x.at)]; }
};
const NEW_EPISODES = new Set(CAT.NEW_EPISODES);
const FACTS = {};   // item id → what it says of its state (ItemData: subtitle, progress, badge, dot, dimmed, done)
const fact = (id, o) => { FACTS[id] = { ...FACTS[id], ...o }; };
const note = (id, args) => ({ text: id, ...(args ? { args } : {}) });
const timeLeft = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? note('item.minutesLeft', { minutes: m }) : note('item.hoursLeft', { hours: Math.floor(m / 60), minutes: m % 60 }); };
const lengthOf = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? note('length.minutes', { minutes: m }) : note('length.hours', { hours: Math.floor(m / 60), minutes: m % 60 }); };
const dateOf = iso => { const [y, m, d] = iso.split('-'); return note('date.day', { day: +d, month: 'm' + +m, year: y }); };
// what a detail page says beside the catalog's own: who reads a book, show notes
const NARRATORS = ['Ada Quill', 'Jonas Vale', 'Ruth Amari', 'Theo Marsh', 'Sanna Heikki'];
const FINISHED = new Set(CAT.FINISHED);
const OPENINGS = ['A short question turns into a long afternoon.', 'We start with a listener’s letter and end somewhere else.', 'Something small happened, and nobody could let it go.', 'This one took three weeks and two wrong turns.'];
const MIDDLES = ['We talk to the people who were there, check what they remember against what was written down, and find that the two rarely agree.', 'A researcher walks us through the evidence, the part that surprised her, and the part she still cannot explain.', 'There is a detour through an archive, a phone call that goes unanswered and a recording we had not planned to play.'];
const notesFor = id => { const own = CAT.NOTES[id.split(' · ')[0]]; if (own) return own; const n = hash(id); return OPENINGS[n % OPENINGS.length] + ' ' + MIDDLES[(n >>> 3) % MIDDLES.length] + ' Also: what we got wrong last time, and what to listen for next week.'; };
const hash = id => [...id].reduce((n, ch) => n * 31 + ch.charCodeAt(0) >>> 0, 0);

const decade = y => y >= 2020 ? '2020s' : y >= 2010 ? '2010s' : y >= 2000 ? '2000s' : 'older';
const age = y => y >= 2022 ? 'new' : 'classic';
const pad = n => String(n).padStart(2, '0');
const C = { people: [], collections: [], tracks: [], series: [], playlists: [], hosts: {} };   // hosts: show → who makes it
const add = (bucket, o) => { C[bucket].push(Object.assign(o, { title: plain(o.title), sub: plain(o.sub), ...(o.said ? { said: o.said.map(plain) } : {}) })); return o; };
// the picture of a thing: its own, else its album's, book's or show's; a made-up one (mockArt) where there is none
const PICTURES = { ...CAT.PEOPLE_ART };
MUSIC.forEach(([, , xs]) => xs.forEach(x => { PICTURES[x[0]] = x[2]; }));
[BOOKS, SHOWS].forEach(L => L.forEach(([, , xs]) => xs.forEach(x => { PICTURES[x[0]] = x[x.length - 1]; })));
OUTSIDE.forEach(x => { PICTURES[x[1]] = x[4]; });
const pic = id => { const name = PICTURES[id] || PICTURES[String(id).split(' · ').pop()]; return name ? 'art/' + name + '.jpg' : 'mock:' + id; };
MUSIC.forEach(([name, genre, albums]) => {
  const a = add('people', { id: name, title: name, domain: 'music', genre, sub: 'Artist · ' + genre, said: [note('kind.artist'), genre], year: Math.max(...albums.map(x => x[1])) });
  albums.forEach(([t, y, , songs]) => {
    const al = add('collections', { id: t, title: t, domain: 'music', genre, year: y, by: a.id, sub: name + ' · ' + y });
    if (MISSING.has(t)) return;
    songs.forEach((s, i) => add('tracks', { id: s + ' · ' + t, title: s, domain: 'music', genre, year: y, of: al.id, by: a.id, sub: name + ' · ' + t, ms: (150 + ((i * 37 + t.length * 11) % 130)) * 1000 }));
  });
});
BOOKS.forEach(([name, genre, books]) => {
  const a = add('people', { id: name, title: name, domain: 'audiobooks', genre, sub: 'Author · ' + genre, said: [note('kind.author'), genre], year: Math.max(...books.map(x => x[1])) });
  books.forEach(([t, y, parts]) => {
    const names = Array.isArray(parts) ? parts : Array.from({ length: parts }, (_, i) => 'Chapter ' + (i + 1)), n = names.length;
    const b = add('collections', { id: t, title: t, domain: 'audiobooks', genre, year: y, by: a.id, sub: name + ' · ' + n + ' chapters', said: [name, note('count.chapters', { count: n })] });
    if (!MISSING.has(t)) for (let i = 1; i <= n; i++) add('tracks', { id: names[i - 1] + ' · ' + t, title: names[i - 1], domain: 'audiobooks', genre, year: y, of: b.id, by: a.id, sub: t, ms: (1500 + i * 97) * 1000 });
  });
});
SHOWS.forEach(([name, genre, shows], k) => {
  const a = { id: name };   // hosts aren't in the catalog (no data source for them)
  shows.forEach(([t, eps]) => {
    C.hosts[t] = name;
    const sh = add('collections', { id: t, title: t, domain: 'podcasts', genre, year: 2024, by: a.id, sub: name + ' · ' + eps.length + ' episodes', said: [name, note('count.episodes', { count: eps.length })] });
    if (!MISSING.has(t)) eps.forEach((e, i) => add('tracks', { id: e + ' · ' + t, title: e, domain: 'podcasts', genre, year: 2024, fresh: i < 2 ? 'week' : 'month', published: new Date(Date.UTC(2026, 11, 27) - (i * (i < 2 ? 3 : 11) + k) * 864e5).toISOString().slice(0, 10), of: sh.id, by: a.id, sub: t + ' · Ep. ' + (eps.length - i), said: [t, note('episode.number', { number: eps.length - i })], ms: (1800 + i * 240 + k * 60) * 1000 }));
  });
});
const collection = id => C.collections.find(x => x.id === id);
OUTSIDE.forEach(([kind, t, who, year, , genre]) => {
  MISSING.add(t);
  const by = C.people.find(x => x.id === who), base = { id: t, title: t, year, by: who, outside: true };
  if (kind === 'show') { C.hosts[t] = who; add('collections', { ...base, domain: 'podcasts', genre, sub: who }); }
  else add(kind === 'song' ? 'tracks' : 'collections', { ...base, domain: by.domain, genre: by.genre, sub: who + ' · ' + year, ...(kind === 'song' ? { ms: (170 + t.length * 3) * 1000 } : {}) });
});
CAT.STREAMED.forEach(([t, album]) => {
  const al = collection(album), id = t + ' · ' + album;
  add('tracks', { id, title: t, domain: 'music', genre: al.genre, year: al.year, of: album, by: al.by, sub: C.people.find(p => p.id === al.by).title + ' · ' + album, ms: (150 + t.length * 5) * 1000, streams: true });
});
// a book's length, whether or not it is here to play
const chapterCount = id => { const c = BOOKS.flatMap(a => a[2]).find(b => b[0] === id)[2]; return Array.isArray(c) ? c.length : c; };
const bookMs = n => Array.from({ length: n }, (_, i) => (1500 + (i + 1) * 97) * 1000).reduce((a, b) => a + b, 0);
SERIES.forEach(x => {
  const books = x.books.map(collection);
  add('series', { id: 'series:' + x.name, title: x.name, domain: 'audiobooks', genre: x.genre, year: Math.max(...books.map(b => b.year)), by: x.author, sub: x.author, books: x.books, ms: x.books.reduce((n, id) => n + bookMs(chapterCount(id)), 0) });
});
PLAYLISTS.forEach(([name, genre, picks]) => {
  const songs = picks.map(([album, k]) => C.tracks.filter(t => t.of === album)[k]);
  add('playlists', { id: 'playlist:' + name, title: name, domain: 'music', genre, year: Math.max(...songs.map(t => t.year)), sub: '', songs: songs.map(t => t.id), albums: [...new Set(songs.map(t => t.of))] });
});
// the first book of the first series is finished
[SERIES[0].books[0]].forEach(b => { fact(b, { done: true }); C.tracks.filter(t => t.of === b).forEach(t => fact(t.id, { done: true })); });
NEW_EPISODES.forEach(id => fact(id, { dot: note('item.newEpisodes') }));
// a new show's two latest episodes are new, unless heard
NEW_EPISODES.forEach(id => C.tracks.filter(x => x.of === id).slice(0, 2).forEach(e => { if (!FINISHED.has(e.id)) fact(e.id, { dot: note('item.newEpisode') }); }));
FINISHED.forEach(id => fact(id, { done: true }));
// a begun book: its own progress and time left, and the chapter it is in
Object.entries(BEGUN_BOOKS).forEach(([t, done]) => {
  const b = C.collections.find(x => x.id === t), chapters = C.tracks.filter(x => x.of === t);
  const total = chapters.reduce((n, x) => n + x.ms, 0), at = done * total;
  let start = 0, k = 0;
  while (k < chapters.length - 1 && start + chapters[k].ms <= at) start += chapters[k++].ms;
  const author = C.people.find(x => x.id === b.by).title;
  // where it is taken up again: the chapter and the place in it
  fact(t, { progress: done, subtitle: [author, timeLeft(total - at)], begun: true, leftMs: total - at, resumeAt: k, resumeMs: Math.round(at - start) });
  const inside = (at - start) / chapters[k].ms;
  chapters.slice(0, k).forEach(x => fact(x.id, { done: true }));
  fact(chapters[k].id, { progress: Math.round(inside * 100) / 100, subtitle: [t, timeLeft(start + chapters[k].ms - at)], leftMs: start + chapters[k].ms - at });
});
// a begun episode
Object.entries(BEGUN_EPISODES).forEach(([id, done]) => {
  const e = C.tracks.find(x => x.id === id);
  fact(id, { progress: done, subtitle: [e.of, timeLeft(e.ms * (1 - done))], begun: true, leftMs: e.ms * (1 - done), resumeAt: 0, resumeMs: Math.round(e.ms * done) });
});

const byId = id => [C.people, C.collections, C.tracks, C.series, C.playlists].flatMap(b => b.filter(x => x.id === id))[0];
// artwork for mock content (the fake backend has no images): an image reference 'mock:<id>' is two colours from the id.
// imageCss(ref) → a CSS background for any image reference (the web platform draws it); mockArt(id) → the gradient itself
export const mockArt = id => { let x = 0; for (const ch of String(id || '')) x = (x * 31 + ch.charCodeAt(0)) >>> 0; const h1 = x % 360, h2 = (h1 + 40 + (x >> 9) % 80) % 360; return 'linear-gradient(135deg, oklch(0.62 0.13 ' + h1 + '), oklch(0.42 0.11 ' + h2 + '))'; };
// a list of references: a cover of four cells, or the first one's picture where there are fewer
// (built into one file, the page holds the pictures of app/art as style variables)
const art = x => String(x).startsWith('mock:') ? mockArt(String(x).slice(5)) : !String(x).startsWith('art/') ? 'url("' + x + '")' : globalThis.__bn ? 'var(--' + String(x).replace(/[/.]/g, '-') + ')' : 'url("app/' + x + '")';
const CELLS = ['left top', 'right top', 'left bottom', 'right bottom'];
export const imageCss = x => Array.isArray(x) ? (x.length < 4 ? imageCss(x[0]) : CELLS.map((at, i) => art(x[i]) + ' ' + at + ' / 50% 50% no-repeat').join(', '))
  : !x ? 'transparent' : String(x).startsWith('mock:') ? art(x) : 'center / cover no-repeat ' + art(x);
// what a track says of itself: speech or not, what one of them is called, and who made it
const UNITS = { music: 'song', audiobooks: 'chapter', podcasts: 'episode' };
export const track = t => ({ id: t.id, title: t.title, subtitle: t.sub, image: pic(t.of || t.id), durationMs: t.ms, source: 'audio:' + encodeURIComponent(t.id),
  spoken: t.domain !== 'music', unit: UNITS[t.domain], about: aboutOf(t) });
// the card about a track's maker: a song's artist, a book's author, an episode's show
// two lines of a few each, by what the maker is: [who they are, what their work is like]
const ABOUT_LINES = {
  artist: [['Writes slowly and records at night, with the window open.', 'Started out in a friend’s kitchen and never quite left.', 'Keeps a notebook of overheard sentences and works from it.', 'Spent some years doing something else entirely before this.', 'Prefers small rooms, long takes and very little advertising.'],
    ['The newer work is quieter and takes its time.', 'Each new piece begins where the last one stopped.', 'There is usually a river in it somewhere.', 'Friends turn up in the credits again and again.', 'Much of it is about leaving places and coming back.']],
  author: [['Writes in the mornings and walks in the afternoons.', 'Was an archivist before the first book, and still checks every date.', 'Keeps a notebook of overheard sentences and works from it.', 'Rewrites each opening chapter until it stops sounding clever.', 'Came to writing late, after years of teaching.'],
    ['The later books are shorter and stranger.', 'Each story begins where someone decides not to leave.', 'There is usually a river in it somewhere.', 'Minor characters have a way of returning.', 'Much of it is about what families do not say.']],
  show: [['Made at a kitchen table with two microphones and a lot of tea.', 'Began as a side project between colleagues and outgrew it.', 'Every episode starts from a question a listener sent in.', 'Recorded in one take whenever the guests allow it.', 'A small team that reads far too much before it says anything.'],
    ['New episodes follow one idea further than they planned to.', 'The best ones end somewhere else than they began.', 'Old guests drop back in to say what changed.', 'It takes its time and does not shout.', 'Corrections come first, the next week, without fuss.']]
};
const ABOUT = {};
function aboutOf(t) {
  const kind = t.domain === 'music' ? 'artist' : t.domain === 'audiobooks' ? 'author' : 'show', id = kind === 'show' ? t.of : t.by;
  if (!ABOUT[id]) {
    const x = byId(id), n = hash(id), image = pic(id);
    ABOUT[id] = { heading: { text: 'about.' + kind }, name: x.title, image, go: { text: 'action.goTo' + kind[0].toUpperCase() + kind.slice(1) },
      text: ABOUT_LINES[kind][0][n % 5] + ' ' + ABOUT_LINES[kind][1][(n >>> 3) % 5],
      // enough of its item to open its page; the page asks for the rest
      item: { id, title: x.title, subtitle: x.said || x.sub, image, domain: x.domain, year: x.year, shape: kind === 'show' ? 'square' : 'circle', current: false, opens: { kind: 'page', template: kind === 'show' ? 'collection' : 'person' } } };
  }
  return ABOUT[id];
}
// the tracks of each collection, looked up once (again when the catalog has grown)
let trackIndex = null, trackCount = -1;
const tracksOf = c => {
  if (trackCount !== C.tracks.length) { trackIndex = new Map(); trackCount = C.tracks.length; C.tracks.forEach(t => { const l = trackIndex.get(t.of); if (l) l.push(t); else trackIndex.set(t.of, [t]); }); }
  return trackIndex.get(c.id) || [];
};
const fmtMs = ms => Math.floor(ms / 60000) + ':' + pad(Math.round(ms / 1000) % 60);
const clock = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60); };

// labels the engine shows for each domain: the app's words, by text id
const ref = id => ({ text: id }), kinds = o => Object.fromEntries(Object.entries(o).map(([k, id]) => [k, ref(id)]));
const whenWord = v => /^\d/.test(v) ? note('when.decade', { year: parseInt(v, 10) }) : ref('when.' + v);
const YEARS = { any: ref('when.anyYear'), '2020s': whenWord('2020s'), '2010s': whenWord('2010s'), '2000s': whenWord('2000s'), older: ref('when.older'), range: ref('when.range') };
const TIMES = v => Object.fromEntries(['any', ...v, 'range'].map(k => [k, ref(k === 'any' ? 'when.anyTime' : 'when.' + k)]));
const DOMAIN = {
  music: { ...kinds({ people: 'search.kind.artists', collections: 'search.kind.albums', tracks: 'search.kind.songs', playlists: 'search.kind.playlists' }), genres: ['Pop', 'Rock', 'Jazz', 'Electronic', 'Folk', 'Acoustic'], when: ['any', '2020s', '2010s', '2000s', 'older', 'range'], whenLabel: YEARS },
  audiobooks: { ...kinds({ people: 'library.kind.authors', collections: 'library.kind.books', tracks: 'library.kind.chapters', series: 'library.kind.series' }), genres: ['Fiction', 'Mystery', 'Science', 'History', 'Biography'], when: ['any', 'new', 'classic', 'range'], whenLabel: TIMES(['new', 'classic']) },
  podcasts: { ...kinds({ people: 'library.kind.hosts', collections: 'library.kind.shows', tracks: 'library.kind.episodes' }), genres: ['Culture', 'Science', 'Music', 'True crime', 'Nature'], when: ['any', 'week', 'month', 'range'], whenLabel: TIMES(['week', 'month']) }
};
// every third thing counts as downloaded (by its id, so it stays the same), until the downloads are removed
let removedDownloads = false;
const downloaded = x => !removedDownloads && hash(x.id) % 3 === 0;
// what the downloads hold and the room they take
const usage = () => {
  const xs = C.collections.filter(x => downloaded(x) && !MISSING.has(x.id)), ms = xs.reduce((n, x) => n + totalMs(tracksOf(x)), 0);
  return [{ id: 'usage', title: '', opens: null, count: xs.length, size: Math.round(ms / 3600000 * 6) / 100 }];
};
// every fourth thing was requested or added by someone else
const byOthers = id => hash(id) % 4 === 1;
// a podcast item's episodes: itself, a show's, a host's. A from - to filter keeps what has one published inside it ('': open)
const publishedIn = (x, [from, to]) => (x.published ? [x] : C.tracks.filter(t => t.of === x.id || t.by === x.id)).some(e => (!from || e.published >= from) && (!to || e.published <= to));
const whenOf = (x, d) => d === 'music' ? decade(x.year) : d === 'audiobooks' ? age(x.year) : (x.fresh || 'month');
const daysAgo = n => new Date(Date.UTC(2026, 11, 27) - n * 864e5).toISOString().slice(0, 10);   // from the mock's today
const SINCE = { week: daysAgo(7), month: daysAgo(30) };   // "This week" / "This month" on what has no date of its own

// an item of the catalog as the engine sees it
function toItem(x) {
  if (C.series.includes(x)) return seriesItem(x);
  if (C.playlists.includes(x)) return playlistItem(x);
  const isP = C.people.includes(x), isC = C.collections.includes(x), isT = C.tracks.includes(x), isE = isT && x.domain === 'podcasts';
  const here = isT && !MISSING.has(x.id);   // a song only a search finds has nothing to play, and opens a page of its own
  const o = { id: x.id, title: x.title, subtitle: x.said ? [...x.said, ...(isT ? [fmtMs(x.ms)] : [])] : x.sub + (isT ? ' · ' + fmtMs(x.ms) : ''), image: pic(x.id), domain: x.domain, year: x.year, shape: isP ? 'circle' : 'square', opens: isP ? { template: 'person' } : isC || isT && !here ? { template: 'collection' } : isE ? { template: 'episode' } : null, resumeAt: 0, resumeMs: 0 };
  if (here) o.track = track(x);
  if (x.streams) o.keepable = true;   // it plays, and can be added to the library
  if (here) o.tracks = [track(x)];   // what its menu, or its own page, plays and queues
  if (here) Object.assign(o, linksOf(x));
  if (isC) o.tracks = tracksOf(x).map(track);
  if (isP) { const songs = C.tracks.filter(t => t.by === x.id && !MISSING.has(t.id) && !t.streams); o.tracks = songs.map(track); o.collectionCount = C.collections.filter(c => c.by === x.id && listed(c)).length; o.trackCount = songs.length; }
  const it = { ...o, ...FACTS[x.id], ...standing(x.id) };
  return isC || isE || isT && !here ? { ...it, ...detailOf(x, it) } : it;
}
const cover = ids => ids.length < 4 ? pic(ids[0]) : ids.slice(0, 4).map(pic);
const totalMs = tracks => tracks.reduce((n, t) => n + t.ms, 0);
// what series and playlists share: they open a collection's page
const listItem = (x, o) => ({ id: x.id, title: x.title, domain: x.domain, year: x.year, shape: 'square', opens: { template: 'collection' }, resumeAt: 0, resumeMs: 0, ...o });
function playlistItem(x) {
  const songs = x.songs.map(byId), facts = [note('count.songs', { count: songs.length }), lengthOf(totalMs(songs))];
  return listItem(x, { kind: 'playlist', subtitle: facts, facts, image: cover(x.albums), tracks: songs.map(track) });
}
// a series plays the book you are in: the begun one, else the first not finished, among those that are here
function seriesItem(x) {
  const books = x.books.map(collection), here = books.filter(b => !MISSING.has(b.id));
  const now = here.find(b => (FACTS[b.id] || {}).begun) || here.find(b => !(FACTS[b.id] || {}).done) || here[0];
  const at = (now && FACTS[now.id]) || {}, finished = books.filter(b => (FACTS[b.id] || {}).done).length;
  const count = note('count.books', { count: books.length }), author = linked(x.by);
  return listItem(x, { kind: 'series', subtitle: [author.title, count], image: cover(x.books), author,
    facts: [count, ...(finished ? [note('count.finished', { count: finished })] : []), lengthOf(x.ms)],
    ...(now ? { tracks: tracksOf(now).map(track), begun: !!at.begun, resumeAt: at.resumeAt || 0, resumeMs: at.resumeMs || 0 } : {}) });
}
// another item as one of an item's links ($item.album, $item.show …), made once
const LINKED = new Map();
const linked = id => LINKED.get(id) || LINKED.set(id, toData(toItem(byId(id)))).get(id);
// where a track can be gone to from
const linksOf = t => t.domain === 'music' ? { album: linked(t.of), artist: linked(t.by) }
  : t.domain === 'audiobooks' ? { book: linked(t.of), author: linked(t.by) } : { show: linked(t.of) };
// what an item's own page shows: its links and the facts line under them
function detailOf(x, it) {
  if (C.tracks.includes(x) && x.outside) { const author = linked(x.by); return { author, artist: author, facts: [String(x.year), lengthOf(x.ms)] }; }
  if (C.tracks.includes(x)) return { facts: [dateOf(x.published), lengthOf(x.ms), ...(it.done ? [note('item.finished')] : it.begun ? [timeLeft(it.leftMs)] : [])], notes: notesFor(x.id), notesShort: notesFor(x.id).slice(0, 110).replace(/\s+\S*$/, '') + '…' };
  const tracks = tracksOf(x), total = tracks.reduce((n, t) => n + t.ms, 0), length = total ? [lengthOf(total)] : [];
  if (x.domain === 'podcasts') {
    const heard = tracks.filter(t => (FACTS[t.id] || {}).done).length;
    return { author: null, host: C.hosts[x.id], facts: tracks.length ? [note('count.episodes', { count: tracks.length }), note('count.unplayed', { count: tracks.length - heard })] : [] };
  }
  const author = linked(x.by);
  if (x.domain === 'music') return { author, artist: author, facts: [String(x.year), ...(tracks.length ? [note('count.tracks', { count: tracks.length }), ...length] : [])] };
  const n = hash(x.id), series = SERIES_OF[x.id];
  return { author, ...(series ? { series: linked('series:' + series[0]), seriesLine: note('series.book', { series: series[0], number: series[1] }) } : {}),
    facts: [note('book.readBy', { name: NARRATORS[n % NARRATORS.length] }), ...length, ...(it.begun ? [timeLeft(it.leftMs)] : []), note('book.rating', { score: (39 + n % 11) / 10, count: 300 + n % 17000 })] };
}
// the rows of a collection's own page: numbered tracks and chapters, a show's episodes with their date
const rowsOf = (c, order) => {
  if (C.playlists.includes(c)) return c.songs.map(byId).map(t => ({ ...toItem(t), movable: true, image: pic(t.of), subtitle: toData(toItem(byId(t.by))).title + ' · ' + fmtMs(t.ms) }));
  if (C.series.includes(c)) return c.books.map(collection).map((b, i) => {
    const it = toItem(b), tail = it.done ? note('item.finished') : it.begun ? timeLeft(it.leftMs) : lengthOf(bookMs(chapterCount(b.id)));
    return { ...it, subtitle: [note('series.number', { number: i + 1 }), tail] };
  });
  const tracks = tracksOf(c);
  if (c.domain === 'podcasts') return (order === 'old' ? [...tracks].reverse() : tracks).map(episodeRow);
  let start = 0;
  return tracks.map((t, i) => {
    const it = toItem(t), from = start;
    start += t.ms;
    const tail = it.done ? note('item.finished') : it.leftMs ? timeLeft(it.leftMs) : fmtMs(t.ms);
    return { ...it, number: i + 1, subtitle: c.domain === 'music' ? fmtMs(t.ms) : [clock(from), tail] };
  });
};
const episodeRow = t => { const it = toItem(t); return { ...it, subtitle: it.facts }; };
// ── what Auralis answers (Browse). The same addresses and shapes as Auralis's own API, held to app/auralis/openapi.json by tools/rules.mjs ──
const KIND = x => C.tracks.includes(x) ? (x.domain === 'podcasts' ? 'episode' : 'song') : ({ music: 'album', audiobooks: 'book', podcasts: 'show' })[x.domain];
const slug = id => id.replace(/[^\w-]+/g, '-').slice(0, 64), IDS = {};   // Auralis's id of a thing → the catalog's
const mediaRef = x => { IDS[slug(x.id)] = x.id; return { source: x.streams ? 'ytmusic' : x.domain === 'music' ? 'jellyfin' : 'abs', id: slug(x.id) }; };
const makerOf = x => x.domain === 'podcasts' ? (C.tracks.includes(x) ? collection(x.of).title : C.hosts[x.id]) : byId(x.by).title;
const requestRef = x => { const kind = KIND(x), medium = kind === 'show' ? 'podcast' : kind; IDS[medium + ':' + x.title] = x.id; return { medium, target: { title: x.title, creator: makerOf(x), ids: {} } }; };
const idOf = ref => IDS[ref.target ? ref.medium + ':' + ref.target.title : ref.id];
const artOf = x => '/api/' + (MISSING.has(x.id) ? 'search/' + KIND(x) + 's/' + slug(x.id) : 'media/' + slug(x.of && x.domain !== 'podcasts' ? x.of : x.id)) + '/art';
const STATUS = { searching: 'searching', downloading: 'downloading', importing: 'importing', failed: 'failed' };
const statusOf = x => { const r = MISSING.has(x.id) && requestOf(x.id); return { status: r ? STATUS[r.status] : null, progress: r && r.status === 'downloading' ? r.percent / 100 : null }; };
const availability = x => { const { status, progress } = statusOf(x); return x.streams ? { kind: 'streamable' } : !MISSING.has(x.id) ? { kind: 'owned' } : status ? { kind: 'requested', status, ...(progress === null ? {} : { progress }) } : { kind: 'external', requestable: true }; };
const heardOf = x => (FACTS[x.id] || {}).progress ?? null;
const card = x => ({ ref: mediaRef(x), kind: KIND(x), title: x.title, sub: makerOf(x), art: artOf(x), progress: heardOf(x) });
const libraryCard = x => ({ ...card(x), availability: availability(x) });
const songOf = x => ({ ref: mediaRef(x), title: x.title, artists: [byId(x.by).title], album: collection(x.of).title, duration: x.ms / 1000, art: artOf(x) });
const because = x => { const of = C.people.find(p => p.id === x.by) && C.collections.find(c => c.by === x.by && !MISSING.has(c.id)); return { title: of ? of.title : 'The Long Read', heard: true }; };
const candidate = x => ({ ref: requestRef(x), title: x.title, art: artOf(x), ...statusOf(x), item: MISSING.has(x.id) ? null : mediaRef(x), because: because(x) });
const CANDIDATE = {
  song: x => ({ ...songOf(x), availability: availability(x), because: because(x) }),
  album: x => ({ ...candidate(x), artist: makerOf(x), year: x.year, type: 'album', kept: 0 }),
  book: x => ({ ...candidate(x), author: makerOf(x), narrator: null, year: x.year }),
  show: x => { const { progress, ...o } = candidate(x); return { ...o, host: makerOf(x), episodes: null, following: false }; }
};
const feedShelf = (id, xs, why = null) => { const of = k => xs.filter(x => KIND(x) === k).map(CANDIDATE[k]); return { id, because: why, songs: of('song'), albums: of('album'), books: of('book'), shows: of('show') }; };
// no thing is in two shelves: the last of each kind is the lucky one
const suggested = () => { const of = k => CAT.SUGGESTIONS.filter(x => x[0] === k).map(x => collection(x[1])), songs = CAT.STREAMED.map(([t, a]) => byId(t + ' · ' + a)); return { songs, albums: of('album'), books: of('book'), shows: of('show') }; };
const HOME_ROWS = ['pinned', 'quickPlay', 'continue', 'forgotten', 'quick-picks', 'features1', 'because', 'topSongs', 'albums', 'features2', 'topAlbums', 'upNext', 'added', 'features3', 'ownBooks', 'ownShows', 'books', 'podcasts', 'lucky'];
const ofLibrary = domain => () => ({ items: C.collections.filter(x => x.domain === domain && !MISSING.has(x.id)).sort((a, b) => hash(a.id) - hash(b.id)).map(libraryCard), requested: [], sort: 'random', seed: 1 });
const AURALIS = {
  '/api/feed/home': () => ({ quick: CAT.HOME.quick.map(byId).map(card), forgotten: CAT.HOME.forgotten.map(byId).map(card) }),
  '/api/feed': () => ({ shelves: [{ id: 'up-next', items: CAT.HOME.upNext.map(byId).map(libraryCard) }, { id: 'second-recent', items: [byId(CAT.HOME.quick[4])].map(libraryCard) }] }),
  '/api/feed/shelves': () => {
    const { songs, albums, books, shows } = suggested();
    return { features: CAT.FEATURED.map(([t, , released, minutes, , description]) => ({ ...CANDIDATE.book(collection(t)), description, released, duration: minutes * 60 })), rows: HOME_ROWS, shelves: [feedShelf('quick-picks', songs.slice(0, 6)), feedShelf('because', songs.slice(7), { title: CAT.HOME.because, heard: true }), feedShelf('albums', albums),
      feedShelf('books', books.slice(0, -1)), feedShelf('podcasts', shows.slice(0, -1)), feedShelf('lucky', [songs[6], books[books.length - 1], shows[shows.length - 1]])] };
  },
  '/api/feed/top': ({ period = 'halfYear' }) => ({ songs: CAT.HOME.topSongs[period].map(byId).map((x, i) => ({ ...songOf(x), plays: 90 - i * 7 })), albums: CAT.HOME.topAlbums[period].map(byId).map((x, i) => ({ ref: mediaRef(x), title: x.title, artist: makerOf(x), art: artOf(x), plays: 210 - i * 23 })) }),
  '/api/library/books': ofLibrary('audiobooks'),
  '/api/library/podcasts': ofLibrary('podcasts')
};
const auralis = (path, params = {}) => AURALIS[path] && AURALIS[path](params);
// a card as an item: what Auralis says of it, and from the catalog what its page, menu and player need. A suggestion is not
// marked as missing: the whole shelf is
function cardItem(c, mixed) {
  const it = toItem(byId(idOf(c.ref)));
  if (it.tracks && !it.tracks.length) delete it.tracks;   // nothing of it to play or queue
  return { ...it, title: c.title, subtitle: mixed ? [note('kind.' + c.kind), c.sub] : c.sub, progress: c.progress ?? undefined, ...(c.description ? { description: c.description, reason: c.reason } : {}), ...(c.status ? {} : { badge: undefined, dimmed: false }) };
}
const COUNT = { album: 'count.albums', song: 'count.songs', book: 'count.books', show: 'count.shows' };
const browseShelves = p => browseRows({ home: auralis('/api/feed/home'), feed: auralis('/api/feed'), shelves: auralis('/api/feed/shelves'), top: auralis('/api/feed/top', { period: p.period }), books: auralis('/api/library/books'), podcasts: auralis('/api/library/podcasts') }, p.f);
const shelfItem = r => {
  const kinds = [...new Set(r.cards.map(c => c.kind))], entries = r.cards.map(c => cardItem(c, r.mixed && r.layout !== 'tiles'));   // a tile has no room for the kind
  return { id: r.id, title: r.heading, subtitle: r.all && kinds.length === 1 ? note(COUNT[kinds[0]], { count: entries.length }) : '', domain: 'all', layout: r.layout, entries, opens: r.all ? { template: 'shelfPage' } : null };
};

// ── the Requests list ─────────────────────────────────────
const GROUPS = { progress: 'requests.inProgress', failed: 'requests.failed', done: 'requests.done' };
const KINDS = { music: 'kind.album', audiobooks: 'kind.book', podcasts: 'kind.show' };
const kindName = x => C.tracks.includes(x) ? 'kind.song' : KINDS[x.domain];
const WHY = { download: 'request.downloadFailed', notFound: 'request.notFound' };
const requestItem = r => {
  const x = byId(r.id), { progress, dot, ...it } = toItem(x), group = r.status === 'done' ? 'done' : r.status === 'failed' ? 'failed' : 'progress';
  const creator = x.domain === 'podcasts' ? C.hosts[x.id] : byId(x.by).title;
  return { ...it, subtitle: [...(r.why ? [note(WHY[r.why])] : []), note(kindName(x)), creator], group: note(GROUPS[group]) };
};
const requests = (from, everyone) => Object.values(GROUPS).flatMap(g => REQUESTS.filter(r => (everyone || !byOthers(r.id)) && (!from || from === 'all' || byId(r.id).domain === from)).map(requestItem).filter(i => i.group.text === g));

// ── search ────────────────────────────────────────────────
// the kinds search tells apart, in the order equal matches come: [kind, its items]
const POOL = () => [
  ['albums', C.collections.filter(x => x.domain === 'music')],
  ['artists', C.people.filter(x => x.domain === 'music')],
  ['audiobooks', [...C.collections, ...C.series, ...C.people].filter(x => x.domain === 'audiobooks')],
  ['podcasts', [...C.collections, ...C.tracks].filter(x => x.domain === 'podcasts')],
  ['playlists', C.playlists],
  ['songs', C.tracks.filter(x => x.domain === 'music')]
];
// how well a title and the line under it match: the title itself, its start, inside it, the line; -1: not at all
const rankOf = (title, line, q) => { const t = title.toLowerCase(); return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : line.toLowerCase().includes(q) ? 3 : -1; };
// what a result says it is, and whose
function resultLine(x, it) {
  if (C.playlists.includes(x)) return [note('kind.playlist'), note('count.songs', { count: x.songs.length })];
  if (C.series.includes(x)) return [note('kind.series'), x.by];
  if (C.people.includes(x)) return [note(x.domain === 'music' ? 'kind.artist' : 'kind.author'), x.genre];
  if (x.domain === 'podcasts') return C.tracks.includes(x) ? [note('kind.episode'), x.of] : [note('kind.show'), C.hosts[x.id]];
  return [note(C.tracks.includes(x) ? 'kind.song' : x.domain === 'music' ? 'kind.album' : 'kind.book'), byId(x.by).title];
}
// how many each section lists: of one kind (in the library, and not), and of each kind with every kind shown
const MANY = 30, FEW = 2;
function searchResults(q, only) {
  if (!q) return popular(only).map(toItem);   // nothing typed: what's popular
  const all = only === 'all';
  const found = POOL().filter(([kind]) => all || kind === only).flatMap(([kind, xs], at) => xs.map(x => ({ x, kind, at, rank: rankOf(x.title, x.sub, q) })))
    .filter(m => m.rank >= 0).sort((a, b) => a.rank - b.rank || MISSING.has(a.x.id) - MISSING.has(b.x.id) || a.at - b.at);
  const top = all ? found[0] : null, rest = found.filter(m => m !== top);
  // a result under its heading
  const result = (m, heading) => { const it = toItem(m.x); return { ...it, subtitle: resultLine(m.x, it), group: note(heading) }; };
  // the row's Request says that it is not here, and so does the heading where it says it: then a badge is left to a request
  const unbadged = it => ({ ...it, badge: it.badge && it.badge.tone === 'absent' ? undefined : it.badge });
  const lead = top ? [{ ...unbadged(result(top, 'search.top')), featured: true }] : [];
  // every kind: a section each, the best match's first, what is here before what is not; more: the kind that shows the rest
  if (all) return [...lead, ...[...new Set(rest.map(m => m.kind))].flatMap(kind => {
    const xs = rest.filter(m => m.kind === kind).sort((a, b) => MISSING.has(a.x.id) - MISSING.has(b.x.id));
    return xs.slice(0, FEW).map(m => ({ ...result(m, 'search.kind.' + kind), ...(xs.length > FEW ? { more: kind } : {}) }));
  })];
  const section = (outside, heading) => rest.filter(m => MISSING.has(m.x.id) === outside).slice(0, MANY).map(m => unbadged(result(m, heading)));
  return [...section(false, 'search.inLibrary'), ...section(true, 'search.notInLibrary')];
}

// ── data sources ──────────────────────────────────────────
const featured = () => { const c = C.collections.filter(x => !x.outside).filter((x, k) => k % 3 === 0), p = C.people.filter((x, k) => k % 3 === 0), out = []; for (let k = 0; out.length < 24 && (k < c.length || k < p.length); k++) { if (p[k]) out.push(p[k]); if (c[k]) out.push(c[k]); } return out; };
// what is popular, of every kind or of one
const popular = kind => kind === 'all' ? featured() : POOL().find(([k]) => k === kind)[1].filter((x, i) => listed(x) && i % 3 === 0).slice(0, 24);
const SOURCES = {
  // Settings' first page: the real pages, each with what is set there (worded by the app), then the made-up ones
  'layer:Dedede:home': p => [...SETTINGS.map(n => ({ ...toPage(n, n), title: p[n + 'Title'], subtitle: p[n] })), ...DEDEDE.map(n => toPage(n, n))],
  'layer:Dedede:downloads': usage,
  'content:browse': p => browseShelves(p).map(shelfItem),
  // a shelf's own page: the same shelf, all of it, in Auralis's order or by name (Auralis sorts no shelf: this is done here)
  shelf: p => { const r = browseShelves({}).find(x => x.id === p.id), xs = r ? r.cards.map(c => cardItem(c, r.mixed)) : []; return p.sort === 'name' ? [...xs].sort((a, b) => a.title.localeCompare(b.title)) : xs; },
  'options:person.when': p => { const x = byId(p.id); if (!x) return []; const ys = [...new Set(C.collections.filter(c => c.by === x.id && listed(c)).map(c => decade(c.year)))]; return [{ value: 'any', label: ref(x.domain === 'music' ? 'when.anyYear' : 'when.anyTime') }, ...ys.map(y => ({ value: y, label: whenWord(y) }))]; },
  collection: p => { const c = byId(p.id); return c ? rowsOf(c, p.order) : []; },
  episode: p => { const e = byId(p.id); return e ? C.tracks.filter(t => t.of === e.of && t.id !== e.id).slice(0, 5).map(episodeRow) : []; },
  person: p => { const x = byId(p.id); if (!x) return []; if (p.section === 'related') return C.people.filter(y => y.domain === x.domain && y.id !== x.id).slice(0, 6).map(toItem); let xs = (p.section === 'tracks' ? C.tracks : C.collections).filter(y => y.by === x.id && listed(y)); if (p.when && p.when !== 'any') xs = xs.filter(y => decade(y.year) === p.when); xs = p.sort === 'name' ? [...xs].sort((a, b) => a.title.localeCompare(b.title)) : [...xs].sort((a, b) => (b.year || 0) - (a.year || 0)); return xs.map(y => x.domain !== 'music' ? toItem(y) : { ...toItem(y), subtitle: C.tracks.includes(y) ? byId(y.of).title + ' · ' + fmtMs(y.ms) : String(y.year) }); },   // whose they are goes without saying here
  'options:person.section': p => { const x = byId(p.id), D = DOMAIN[(x && x.domain) || 'music']; return [{ value: 'collections', label: D.collections }, { value: 'tracks', label: D.tracks }, { value: 'related', label: ref('person.similar') }]; },
  'content:library': (p, id) => {
    if (p.tab === 'requests') return requests(p.from, p.everyone);
    const d = p.tab || 'music', kind = p.kind || 'collections';
    let xs = (C[kind] || []).filter(x => x.domain === d && !x.streams && !absent(x.id) && (p.everyone || !byOthers(x.id)));
    const dated = kind !== 'playlists' && kind !== 'series';   // those two have no genre or year of their own to pick by
    if (!dated) p = { ...p, genre: [], year: 'any' };
    if (Array.isArray(p.genre) && p.genre.length) xs = xs.filter(x => p.genre.includes(x.genre));
    if (p.downloaded) xs = xs.filter(downloaded);
    if (p.year === 'range' && d === 'podcasts') { if (Array.isArray(p.published) && (p.published[0] || p.published[1])) xs = xs.filter(x => publishedIn(x, p.published)); }
    else if (p.year === 'range') { if (Array.isArray(p.years)) xs = xs.filter(x => x.year >= p.years[0] && x.year <= p.years[1]); }
    else if (p.year && p.year !== 'any') xs = xs.filter(x => d === 'podcasts' && !x.published ? publishedIn(x, [SINCE[p.year], '']) : whenOf(x, d) === p.year);   // a show: by its newest episode
    if (p.sort === 'name') xs = [...xs].sort((a, b) => a.title.localeCompare(b.title));
    if (p.sort === 'year') xs = [...xs].sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
    if (p.sort === 'added') xs = [...xs].reverse();
    return xs.map(toItem);
  },
  'content:search': p => searchResults(String(p.q || '').trim().toLowerCase(), p.kind || 'all'),
  suggest: p => {
    const q = String(p.prefix || '').trim().toLowerCase();
    const kind = p.kind || 'all', pool = (kind === 'all' ? [...C.people, ...C.collections, ...C.series, ...C.playlists, ...C.tracks.filter(t => t.outside)] : POOL().find(([k]) => k === kind)[1]).map(x => x.title);
    const found = q ? pool.map(t => [t, rankOf(t, '', q)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]).map(x => x[0]) : kind === 'all' ? CAT.SUGGESTED : popular(kind).map(x => x.title);
    return [...new Set(found)].slice(0, 5).map(t => ({ value: t, label: t }));   // options for the query param, one per text
  },
  // Now playing sheet: the queue (from the player, passed as params), lyrics and related of the current track
  nowPlaying: p => {
    const q = Array.isArray(p.queue) ? p.queue : [], cur = q[p.index];
    if (p.tab === 'lyrics') return cur ? lyricsOf(cur) : [];
    if (p.tab === 'related') { const t = cur && C.tracks.find(x => x.id === cur.id); return t ? C.collections.filter(c => c.domain === t.domain && c.id !== t.of).slice(0, 6).map(toItem) : []; }
    if (!cur) return [];
    // in play order, in three parts; a track's id is it and which of its turns in the queue this is, so it stays put
    const order = p.order || q.map((_, i) => i), at = order.indexOf(p.index), next = order.slice(at + 1);
    const turn = i => q[i].id + '#' + q.slice(0, i).filter(t => t.id === q[i].id).length;
    const upNext = next.length ? note('queue.upNext', { count: next.length, minutes: Math.round(next.reduce((n, i) => n + (q[i].durationMs || 0), 0) / 60000) }) : note('player.upNext');
    const entry = (i, section) => {
      const t = q[i], x = C.tracks.find(y => y.id === t.id);
      return { ...(x ? { domain: x.domain, ...linksOf(x) } : {}), id: turn(i), title: t.title, subtitle: t.subtitle, image: t.image, tracks: [t], index: i, current: section === 'current', opens: null, section,
        group: section === 'next' ? upNext : note(section === 'played' ? 'queue.played' : 'layer.nowPlaying'),
        ...(section === 'played' ? { past: true } : {}), ...(section === 'next' ? { movable: true } : {}) };
    };
    return [...order.slice(0, at).map(i => entry(i, 'played')), entry(p.index, 'current'),
      ...(next.length ? next.map(i => entry(i, 'next')) : [{ id: 'queue:end', title: note('queue.nothingNext'), note: true, section: 'next', group: upNext, opens: null }])];
  },
  'options:library.kind': p => (({ music: ['people', 'collections', 'tracks', 'playlists'], audiobooks: ['people', 'collections', 'tracks', 'series'], podcasts: ['collections', 'tracks'] })[p.tab || 'music'] || []).map(v => ({ value: v, label: DOMAIN[p.tab || 'music'][v] })),
  'options:library.genre': p => ((DOMAIN[p.tab || 'music'] || {}).genres || []).map(g => ({ value: g, label: g })),
  'options:library.year': p => { const D = DOMAIN[p.tab || 'music'] || { when: [] }; return D.when.map(v => ({ value: v, label: D.whenLabel[v] })); }
};
// made-up words, a song's twenty lines picked from these by its name; a few songs have none
const LINES = [
  'The kettle hums a tune it made itself', 'I left the porch light talking to the moths', 'You drew a map of streets we never walked', 'The morning came in wearing borrowed shoes',
  'We counted windows till we lost the number', 'There is a ladder leaning on the evening', 'I keep your postcard where the spoons are', 'The buses sigh and fold their doors to sleep',
  'Somebody painted rain along the fence', 'My pockets full of buttons and old tickets', 'The harbour wears its lamps like loose change', 'I learned your laugh by heart, then lost the middle',
  'A paper crane is waiting on the sill', 'The radio forgets the second verse', 'We planted pennies, hoping for a tram', 'The stairwell keeps the echo of your keys',
  'Tonight the clouds are moving furniture', 'I wrote your name in flour on the table', 'The dogs next door debate the colour blue', 'Some doors stay open just to hear the street',
  'You said the hills were only sleeping cats', 'I fold the quiet, put it in a drawer', 'The orchard drops its letters one by one', 'We borrowed summer and returned it late',
  'A yellow scarf is running down the platform', 'The clock upstairs is practising its patience', 'I saved a chair for whatever comes next', 'The river tries on every bridge in turn',
  'Your bicycle still dreams against the wall', 'We traded secrets for a bag of plums', 'The streetlamp bows to let the fog go past', 'I hum the part where no one knows the words',
  'Leave the window, let the night come in', 'And if it rains, we will be made of rain', 'Carry me the long way round the square', 'There is room enough for both of us in this'
];
const WORDLESS = new Set(CAT.WORDLESS);
function lyricsOf(t) {
  if (WORDLESS.has(t.title)) return [];
  const own = CAT.LYRICS[t.title], n = hash(t.id), ms = t.durationMs || 200000, intro = Math.min(8000, ms / 10), each = (ms - intro) / 21;
  if (own) return Array.from({ length: 20 }, (_, i) => ({ id: 'line ' + i + ' ' + t.id, title: own[i % own.length], opens: null, at: Math.round(intro + i * each) }));
  // 7 and the count of lines share no factor: twenty different ones
  return Array.from({ length: 20 }, (_, i) => ({ id: 'line ' + i + ' ' + t.id, title: LINES[(n + i * 7) % LINES.length], opens: null, at: Math.round(intro + i * each) }));
}
const LAYER = {
  'layer:nowPlaying:recent': id => [C.collections[3], C.collections[12], C.people[8]].map(toItem),
  'layer:nowPlaying:saved': id => [C.collections[0], C.collections[16], C.people[0]].map(toItem),
  ...Object.fromEntries(['Fliboo', 'Granto', 'Pesquil', 'Wumbel', 'Zorrit', 'Quimbo'].map(n => ['layer:Dedede:' + n, () => ['Brimble', 'Snorf', 'Twaddle', 'Quonk'].map(x => ({ id: x, title: x, image: 'mock:' + x, opens: null }))]))
};
const SETTINGS = ['playback', 'downloads', 'library', 'appearance'];
const DEDEDE = ['Fliboo', 'Granto', 'Pesquil', 'Wumbel', 'Zorrit', 'Quimbo'];
const toPage = (label, page) => ({ id: label, title: label, image: 'mock:' + label, opens: { kind: 'layerPage', page } });
// the handshake: the backend's answer as ours, every field of an item there (null: no subtitle, image or link)
const toData = i => ({
  ...i, title: plain(i.title), subtitle: (Array.isArray(i.subtitle) ? i.subtitle.map(plain) : plain(i.subtitle)) ?? null, image: i.image ?? null, shape: i.shape || 'square', current: !!i.current,
  opens: i.opens ? { kind: 'page', ...i.opens } : null, ...(i.entries ? { entries: i.entries.map(toData) } : {})
});
export const data = {
  get(dataSource, params = {}) {
    let items = SOURCES[dataSource] ? SOURCES[dataSource](params) : LAYER[dataSource] ? LAYER[dataSource]() : null;
    if (!items) return { status: 'error', items: [] };
    const q = String(params.find || '').trim().toLowerCase();   // local search (the page's 'find' param)
    if (q) items = items.filter(i => [i.title, ...[].concat(i.subtitle || [])].some(x => typeof x === 'string' && x.toLowerCase().includes(q)));
    return { status: 'ready', items: items.map(toData) };
  },
  item(id) { const x = byId(id); return x && toData(toItem(x)); },
  send(name, params = {}) {
    if (!CHANGES[name]) return Promise.reject(new Error('unknown action ' + name));
    CHANGES[name](params.id, params);
    LINKED.clear();   // an item linked to says how it stands too
    return Promise.resolve();
  }
};

// the mockup's simulated audio: a load is ready after 200 ms and what plays moves on once a second, both reported to the player.
// run(commands): the player's commands. changed(): something to draw again.
export function simulateAudio(player, changed) {
  let speed = 1;
  const run = commands => {
    commands.forEach(c => {
      if (c.speed != null) speed = c.speed;
      if (c.type === 'load') setTimeout(() => { player.dispatch({ type: 'reported', fact: { kind: 'ready' } }); if (!c.autoplay) player.dispatch({ type: 'pause' }); changed(); }, 200);
    });
    changed();
  };
  const tick = setInterval(() => {
    if (player.getState().sleep === 'timer') run(player.dispatch({ type: 'reported', fact: { kind: 'time' } }));
    const s = player.getState(), t = player.current();
    if (s.status !== 'playing' || !t) return;
    const pos = s.positionMs + 1000 * speed;
    if (t.durationMs && pos >= t.durationMs) run(player.dispatch({ type: 'reported', fact: { kind: 'ended' } }));
    else { player.dispatch({ type: 'reported', fact: { kind: 'position', ms: pos } }); changed(); }
  }, 1000);
  return { run, stop: () => clearInterval(tick) };
}

// the mockup's simulated data layer over `data`: offline · slow · failing (the harness toggles `flags`). Offline, only what
// was loaded before is there; a query whose filters leave none of those saved items answers empty, not unsaved.
// changed(): a slow load has finished.
const FILTERS = ['genre', 'year', 'years', 'downloaded', 'published', 'find'];
export function simulate(changed) {
  const flags = { offline: false, slow: false, fail: false }, loaded = new Set(), pending = new Set(), cache = {}, saved = {};
  const keyOf = (ref, params) => ref + JSON.stringify(params);
  const unfiltered = (ref, params) => keyOf(ref, Object.fromEntries(Object.entries(params).filter(([k]) => !FILTERS.includes(k))));
  return {
    flags,
    get offline() { return flags.offline; },
    item: id => flags.offline || flags.fail ? undefined : data.item(id),
    send: (name, params) => flags.offline || flags.fail ? Promise.reject(new Error('Offline')) : data.send(name, params),
    get(ref, params = {}) {
      const key = keyOf(ref, params);
      if (flags.fail) return { status: 'error', items: [], error: { message: 'Server error', retryable: true } };
      if (flags.offline) {
        if (cache[key]) return { status: 'ready', items: cache[key], stale: true };
        const all = saved[unfiltered(ref, params)];
        if (all && !data.get(ref, params).items.some(i => all.has(i.id))) return { status: 'ready', items: [], stale: true };
        return { status: 'error', items: [], error: { message: 'Offline', retryable: false } };
      }
      if (flags.slow && !loaded.has(key)) {
        if (!pending.has(key)) { pending.add(key); setTimeout(() => { pending.delete(key); loaded.add(key); changed(); }, 900); }
        return { status: 'loading', items: [] };
      }
      const d = data.get(ref, params), base = unfiltered(ref, params);
      loaded.add(key); cache[key] = d.items;
      saved[base] = new Set([...(saved[base] || []), ...d.items.map(i => i.id)]);
      return d;
    },
    forget(ref, params = {}) { loaded.delete(keyOf(ref, params)); },   // a retry: load again
    reload() { loaded.clear(); }
  };
}


// ── invariant fixtures (roles are discovered from config; only devices + item access here)
export function bind(config) {
  const fixtures = {
  config,
  data,
  devices: [
    { width: 360, touch: true },
    { width: 720, touch: true },
    { width: 720, touch: false },
    { width: 1100, touch: false }
  ],
  // a navigable item of that kind in the under page's content, under the current params or any option of a choice param (sections)
  item(m, kind) {
    const s = m.getState(), u = m.query.underPage(s), base = m.query.contentParams(u), ds = u.config.front.content.dataSource, P = u.config.params || {};
    const variants = [base, ...Object.keys(P).filter(k => P[k].type === 'choice').flatMap(k => m.query.paramOptions(s, m.config, u, k).map(o => ({ ...base, [k]: o.value })))];
    const kindOf = i => !i.opens ? null : i.opens.kind === 'layerPage' ? 'layerPage' : ((config.pages || {})[i.opens.template] || {}).kind;
    for (const v of variants) { const it = data.get(ds, v).items.find(i => kindOf(i) === kind); if (it) return it; }
    return undefined;
  },
  tracks(n = 4) { return C.tracks.slice(0, n).map(track); },
  sampleDialog: { id: 'confirm', kind: 'dialog', texts: { title: 'Sure?' }, blocking: true,
    confirm: { kind: 'button', name: 'confirm', label: { text: 'common.ok' }, action: { nav: { type: 'closeOverlay', id: 'confirm', result: 'ok' } } },
    cancel: { kind: 'button', name: 'cancel', label: { text: 'common.cancel' }, action: { nav: { type: 'closeOverlay', id: 'confirm', result: 'cancel' } } } },
  sampleSnackbar: { id: 'toast', kind: 'snackbar', texts: { text: { text: 'menu.copied' } }, blocking: false, timeoutMs: 4000,
    action: { kind: 'button', name: 'dismiss', label: { text: 'common.dismiss' }, action: { nav: { type: 'closeOverlay', id: 'toast' } } } },
  link(m, layerId) {
    const L = config.layers.find(l => l.id === layerId);
    for (const pg of L.pages.set) { if (!pg.content) continue; const it = data.get(pg.content.dataSource).items.find(i => i.opens && i.opens.kind !== 'layerPage'); if (it) return it; }
    return undefined;
  }
  };
  return { config, data, fixtures, auralis };
}
