// Backdrop Nav — FAKE BACKEND + TEST FIXTURES for app/app.json
// The app itself is app/app.json (AppConfig, plain JSON). This file only fakes the backend: a small media catalog
// (music, audiobooks, podcasts), the data sources the config names, and the pages items open. bind(config) → { config, data, fixtures }

// ── catalog (mock data) ────────────────────────────────────
const MUSIC = [
  ['Maren Holt', 'Pop', [['Paper Satellites', 2023, ['Orbit', 'Paper Hearts', 'Lowlight', 'Signal Fire', 'Afterglow']], ['Northbound', 2019, ['Northbound', 'Tidal', 'Cold Coffee', 'Aurora']]]],
  ['The Lumen Tide', 'Rock', [['High Water', 2021, ['Undertow', 'High Water', 'Breakwater', 'Salt']], ['Static Bloom', 2014, ['Static Bloom', 'Voltage', 'Faultline']]]],
  ['Kofi Asante', 'Jazz', [['Blue Hours', 2022, ['Blue Hours', 'Late Train', 'Rain on Brass', 'Quiet Room']], ['Lagos Nights', 2008, ['Harbour', 'Lagos Nights', 'Ember']]]],
  ['Velvet Arcade', 'Electronic', [['Neon Weather', 2024, ['Neon Weather', 'Pixel Rain', 'Night Drive', 'Echo Park', 'Glass']], ['Arcadia', 2012, ['Arcadia', 'Coin Op', 'Hi-Score']]]],
  ['Ines Duarte', 'Folk', [['Small Fires', 2020, ['Small Fires', 'Riverbed', 'Linen', 'Grandmother Song']]]],
  ['North Atlas', 'Hip-hop', [['Compass', 2023, ['Compass', 'True North', 'Block Party', 'Atlas']], ['First Draft', 2005, ['Intro', 'First Draft', 'Corner Store']]]],
  ['Juno Park', 'Pop', [['Soft Focus', 2018, ['Soft Focus', 'Polaroid', 'Summer Static']]]],
  ['Saltwater Choir', 'Folk', [['Harbour Hymns', 2016, ['Lantern', 'Harbour Hymns', 'Fog Bell']]]]
];
const BOOKS = [
  ['Edda Lindqvist', 'Mystery', [['The Glass Orchard', 2022, 9], ['A Quiet Murder', 2017, 7]]],
  ['Tomas Reyes', 'Science', [['Small Stars', 2023, 12]]],
  ['Priya Nair', 'Fiction', [['The Salt Road', 2021, 10], ['Monsoon Letters', 2011, 8]]],
  ['Arthur Bell', 'History', [['Empires of Ice', 2019, 14]]],
  ['Lena Okafor', 'Biography', [['Running Uphill', 2024, 6]]],
  ['Henrik Moss', 'Fiction', [['The Last Lighthouse', 2002, 11]]]
];
const SHOWS = [
  ['Mira Castell', 'Science', [['Curious Minds', ['Why we dream', 'The octopus question', 'Light from dead stars', 'Gut feelings']]]],
  ['Dev & Sam', 'Comedy', [['Two Mics', ['The wedding episode', 'Bad advice', 'Live from Lisbon']]]],
  ['Noor Haddad', 'News', [['The Daily Brief', ['Monday briefing', 'Election week', 'Markets wrap', 'Weekend read']]]],
  ['Oskar Wren', 'True crime', [['Cold Files', ['The lake house', 'Missing at midnight', 'A forger’s confession']]]],
  ['Ada Moreau', 'Culture', [['Slow Culture', ['On boredom', 'The museum at night', 'Why we collect']]]]
];
// ── generated filler (deterministic) so lists are long enough to test scrolling: more artists / albums / songs, authors / books, hosts / shows / episodes
const W1 = ['Silver', 'Hollow', 'Quiet', 'Golden', 'Paper', 'Electric', 'Velvet', 'Wild', 'Broken', 'Distant', 'Crimson', 'Lucky', 'Midnight', 'Open', 'Slow', 'Northern', 'Glass', 'Restless', 'Sunday', 'Little'];
const W2 = ['River', 'Engine', 'Garden', 'Signal', 'Harbor', 'Window', 'Season', 'Lantern', 'Mirror', 'Highway', 'Orchard', 'Comet', 'Letter', 'Island', 'Machine', 'Meadow', 'Station', 'Weather', 'Echo', 'Parade'];
const FIRST = ['Ari', 'Bea', 'Cato', 'Dara', 'Eli', 'Fen', 'Gia', 'Hugo', 'Ilse', 'Jonah', 'Kira', 'Luca', 'Mina', 'Nils', 'Odette', 'Pavel', 'Rosa', 'Sven', 'Tove', 'Uma'];
const LAST = ['Varga', 'Lund', 'Okoro', 'Brandt', 'Sato', 'Moreno', 'Kask', 'Doyle', 'Haas', 'Nakamura', 'Ferreira', 'Holm', 'Quist', 'Adeyemi', 'Roux', 'Petrov', 'Tan', 'Wilde', 'Yilmaz', 'Zeller'];
const wordPair = (i, j) => W1[(i * 7 + j * 3) % W1.length] + ' ' + W2[(i * 5 + j * 11) % W2.length];
const used = new Set();
const uniq = t => { let x = t, n = 2; while (used.has(x)) x = t + ' ' + (n++); used.add(x); return x; };
[MUSIC, BOOKS, SHOWS].forEach(L => L.forEach(([, , cs]) => cs.forEach(c => { used.add(c[0]); if (Array.isArray(c[2])) c[2].forEach(x => used.add(x)); })));
const MUSIC_GENRES = ['Pop', 'Rock', 'Jazz', 'Electronic', 'Folk', 'Hip-hop'];
const songsFor = (i, j, n) => Array.from({ length: n }, (_, k) => W1[(i + j * 3 + k * 7) % W1.length] + ' ' + W2[(i * 3 + k * 5 + j) % W2.length]);
MUSIC.forEach(([, , albums], i) => { for (let j = 0; j < 4; j++) albums.push([uniq(wordPair(i + 3, j)), 2001 + (i * 3 + j * 5) % 24, songsFor(i, j, 10 + (i + j) % 5)]); albums.forEach(a => { while (a[2].length < 10) a[2].push(W2[(a[2].length * 7 + a[0].length) % W2.length] + ' ' + (a[2].length + 1)); }); });
for (let i = 0; i < 20; i++) {
  const name = uniq(FIRST[i] + ' ' + LAST[(i * 7) % LAST.length]);
  MUSIC.push([name, MUSIC_GENRES[i % MUSIC_GENRES.length], Array.from({ length: 3 + i % 4 }, (_, j) => [uniq(wordPair(i + 20, j)), 1998 + (i * 5 + j * 4) % 27, songsFor(i + 20, j, 9 + (i * j) % 6)])]);
}
const BOOK_GENRES = ['Fiction', 'Mystery', 'Science', 'History', 'Biography'];
BOOKS.forEach(([, , books], i) => { for (let j = 0; j < 3; j++) books.push([uniq('The ' + wordPair(i + 40, j)), 1995 + (i * 4 + j * 6) % 30, 8 + (i + j) % 10]); });
for (let i = 0; i < 12; i++) BOOKS.push([uniq(FIRST[(i + 5) % FIRST.length] + ' ' + LAST[(i * 3 + 2) % LAST.length]), BOOK_GENRES[i % BOOK_GENRES.length], Array.from({ length: 2 + i % 3 }, (_, j) => [uniq('The ' + wordPair(i + 60, j)), 1990 + (i * 7 + j * 3) % 35, 6 + (i + j * 2) % 12])]);
const SHOW_GENRES = ['News', 'Comedy', 'Science', 'True crime', 'Culture'];
const episodes = (i, n) => Array.from({ length: n }, (_, k) => 'On ' + (W1[(i + k * 3) % W1.length] + ' ' + W2[(i * 2 + k * 7) % W2.length]).toLowerCase());
SHOWS.forEach(([, , shows], i) => shows.forEach(sh => { sh[1] = [...sh[1], ...episodes(i, 16)]; }));
for (let i = 0; i < 10; i++) SHOWS.push([uniq(FIRST[(i + 11) % FIRST.length] + ' ' + LAST[(i * 9 + 4) % LAST.length]), SHOW_GENRES[i % SHOW_GENRES.length], [[uniq(wordPair(i + 80, 0) + ' Hour'), episodes(i + 80, 12 + i % 8)]]]);
// ── where things stand (facts of an item, by its title) ──
// begun: how far a book or an episode has been listened to, 0 to 1
const BEGUN_BOOKS = { 'The Glass Orchard': 0.38, 'Running Uphill': 0.7, 'Empires of Ice': 0.12 };
const BEGUN_EPISODES = { 'Why we dream · Curious Minds': 0.4, 'Monday briefing · The Daily Brief': 0.65 };
// series, in reading order: its author and which of that author's books it holds (their places in BOOKS)
const SERIES = [['The Orchard Quartet', 0, [2, 0, 1, 3]], ['Night Sky', 1, [0, 1, 2]], ['The Salt Road Cycle', 2, [0, 2, 3]], ['Cold Ages', 3, [0, 1, 2, 3]], ['The Lighthouse Keepers', 5, [1, 0, 2]]]
  .map(([name, a, places]) => ({ name, author: BOOKS[a][0], genre: BOOKS[a][1], books: places.map(k => BOOKS[a][2][k][0]) }));
const SERIES_OF = {};   // book → [its series' name, its number in it]
SERIES.forEach(x => x.books.forEach((b, i) => { SERIES_OF[b] = [x.name, i + 1]; }));
// playlists: name, genre, and the songs as [album, its song's place]
const PLAYLISTS = [
  ['Late walks', 'Folk', [['Small Fires', 0], ['Harbour Hymns', 0], ['Blue Hours', 3], ['Northbound', 2], ['Small Fires', 2], ['Harbour Hymns', 2], ['Blue Hours', 1], ['Paper Satellites', 2], ['Small Fires', 1]]],
  ['Sunday kitchen', 'Jazz', [['Blue Hours', 0], ['Lagos Nights', 0], ['Soft Focus', 1], ['Blue Hours', 2], ['Small Fires', 3], ['Lagos Nights', 2], ['Northbound', 3], ['Soft Focus', 0]]],
  ['Night drive', 'Electronic', [['Neon Weather', 2], ['Paper Satellites', 0], ['Static Bloom', 1], ['Neon Weather', 0], ['High Water', 0], ['Neon Weather', 3], ['Compass', 1], ['Static Bloom', 0], ['Paper Satellites', 3], ['Neon Weather', 1]]],
  ['Loud mornings', 'Rock', [['High Water', 1], ['Static Bloom', 2], ['High Water', 3], ['Compass', 2], ['First Draft', 1], ['Northbound', 0], ['High Water', 2]]],
  ['Block party', 'Hip-hop', [['Compass', 2], ['First Draft', 0], ['Compass', 0], ['First Draft', 2], ['Paper Satellites', 4], ['Compass', 3], ['Neon Weather', 4]]],
  ['Singalong', 'Pop', [['Paper Satellites', 1], ['Soft Focus', 2], ['Northbound', 1], ['Soft Focus', 0], ['Paper Satellites', 4], ['Northbound', 3]]],
  ['Two records', 'Pop', [['Northbound', 0], ['Soft Focus', 1], ['Northbound', 3], ['Soft Focus', 2]]]
];
// what only a search finds, as it is not in the library: [kind, title, whose (a creator or, a show's, its host), year]
const OUTSIDE = [
  ['album', 'Salt and Static', 'Velvet Arcade', 2025], ['album', 'Salt Flats', 'North Atlas', 2024], ['album', 'Paper Moons', 'Maren Holt', 2025], ['album', 'Northern Lights', 'Juno Park', 2023],
  ['song', 'Salt Water', 'The Lumen Tide', 2025], ['song', 'Paper Boats', 'Ines Duarte', 2024], ['song', 'Harbour Lights', 'Saltwater Choir', 2022], ['song', 'Blue Static', 'Kofi Asante', 2025],
  ['book', 'Salt Year', 'Priya Nair', 2025], ['book', 'The Glass Harbour', 'Edda Lindqvist', 2024], ['book', 'Night Ferry', 'Tomas Reyes', 2022],
  ['show', 'Salt and Smoke', 'Mira Castell', 2024], ['show', 'Glass Half Full', 'Dev & Sam', 2025], ['show', 'Night Desk', 'Noor Haddad', 2025]
];
// not here to play (no tracks of theirs exist): asked for, or not in the library at all
const MISSING = new Set(['A Quiet Murder', 'Arcadia', 'Cold Files', 'Golden Comet', 'The Quiet Orchard', 'The Last Lighthouse', SERIES[0].books[3]]);
// what was asked for, the newest first: how it stands (searching · downloading · importing · failed · done) and, failed, why
let REQUESTS = [
  { id: 'Cold Files', status: 'searching' },
  { id: 'A Quiet Murder', status: 'downloading', percent: 64 },
  { id: 'Golden Comet', status: 'importing' },
  { id: 'Arcadia', status: 'failed', why: 'download' },
  { id: 'The Quiet Orchard', status: 'failed', why: 'notFound' },
  { id: 'Blue Hours', status: 'done' },
  { id: 'Small Stars', status: 'done' },
  { id: 'Slow Culture', status: 'done' }
];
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
const listed = x => !(x.outside && absent(x.id));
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
const NEW_EPISODES = new Set(['Curious Minds', 'Two Mics', 'The Daily Brief']);
const FACTS = {};   // item id → what it says of its state (ItemData: subtitle, progress, badge, dot, dimmed, done)
const fact = (id, o) => { FACTS[id] = { ...FACTS[id], ...o }; };
const note = (id, args) => ({ text: id, ...(args ? { args } : {}) });
const timeLeft = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? note('item.minutesLeft', { minutes: m }) : note('item.hoursLeft', { hours: Math.floor(m / 60), minutes: m % 60 }); };
const lengthOf = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? note('length.minutes', { minutes: m }) : note('length.hours', { hours: Math.floor(m / 60), minutes: m % 60 }); };
const dateOf = iso => { const [y, m, d] = iso.split('-'); return note('date.day', { day: +d, month: 'm' + +m, year: y }); };
// what a detail page says beside the catalog's own: who reads a book, show notes
const NARRATORS = ['Ada Quill', 'Jonas Vale', 'Ruth Amari', 'Theo Marsh', 'Sanna Heikki'];
const FINISHED = new Set(['The octopus question · Curious Minds', 'Light from dead stars · Curious Minds', 'Election week · The Daily Brief', 'Bad advice · Two Mics']);
const OPENINGS = ['A short question turns into a long afternoon.', 'We start with a listener’s letter and end somewhere else.', 'Something small happened, and nobody could let it go.', 'This one took three weeks and two wrong turns.'];
const MIDDLES = ['We talk to the people who were there, check what they remember against what was written down, and find that the two rarely agree.', 'A researcher walks us through the evidence, the part that surprised her, and the part she still cannot explain.', 'There is a detour through an archive, a phone call that goes unanswered and a recording we had not planned to play.'];
const notesFor = id => { const n = hash(id); return OPENINGS[n % OPENINGS.length] + ' ' + MIDDLES[(n >>> 3) % MIDDLES.length] + ' Also: what we got wrong last time, and what to listen for next week.'; };
const hash = id => [...id].reduce((n, ch) => n * 31 + ch.charCodeAt(0) >>> 0, 0);

const decade = y => y >= 2020 ? '2020s' : y >= 2010 ? '2010s' : y >= 2000 ? '2000s' : 'older';
const age = y => y >= 2022 ? 'new' : 'classic';
const pad = n => String(n).padStart(2, '0');
const C = { people: [], collections: [], tracks: [], series: [], playlists: [], hosts: {} };   // hosts: show → who makes it
const add = (bucket, o) => { C[bucket].push(o); return o; };
MUSIC.forEach(([name, genre, albums]) => {
  const a = add('people', { id: name, title: name, domain: 'music', genre, sub: 'Artist · ' + genre, said: [note('kind.artist'), genre], year: Math.max(...albums.map(x => x[1])) });
  albums.forEach(([t, y, songs]) => {
    const al = add('collections', { id: t, title: t, domain: 'music', genre, year: y, by: a.id, sub: name + ' · ' + y });
    if (MISSING.has(t)) return;
    songs.forEach((s, i) => add('tracks', { id: s + ' · ' + t, title: s, domain: 'music', genre, year: y, of: al.id, by: a.id, sub: name + ' · ' + t, ms: (150 + ((i * 37 + t.length * 11) % 130)) * 1000 }));
  });
});
BOOKS.forEach(([name, genre, books]) => {
  const a = add('people', { id: name, title: name, domain: 'audiobooks', genre, sub: 'Author · ' + genre, said: [note('kind.author'), genre], year: Math.max(...books.map(x => x[1])) });
  books.forEach(([t, y, n]) => {
    const b = add('collections', { id: t, title: t, domain: 'audiobooks', genre, year: y, by: a.id, sub: name + ' · ' + n + ' chapters', said: [name, note('count.chapters', { count: n })] });
    if (!MISSING.has(t)) for (let i = 1; i <= n; i++) add('tracks', { id: 'Chapter ' + i + ' · ' + t, title: 'Chapter ' + i, domain: 'audiobooks', genre, year: y, of: b.id, by: a.id, sub: t, ms: (1500 + i * 97) * 1000 });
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
OUTSIDE.forEach(([kind, t, who, year]) => {
  MISSING.add(t);
  const by = C.people.find(x => x.id === who), base = { id: t, title: t, year, by: who, outside: true };
  if (kind === 'show') { C.hosts[t] = who; add('collections', { ...base, domain: 'podcasts', genre: SHOWS.find(x => x[0] === who)[1], sub: who }); }
  else add(kind === 'song' ? 'tracks' : 'collections', { ...base, domain: by.domain, genre: by.genre, sub: who + ' · ' + year, ...(kind === 'song' ? { ms: (170 + t.length * 3) * 1000 } : {}) });
});
// a book's length, whether or not it is here to play
const bookMs = n => Array.from({ length: n }, (_, i) => (1500 + (i + 1) * 97) * 1000).reduce((a, b) => a + b, 0);
SERIES.forEach(x => {
  const books = x.books.map(collection);
  add('series', { id: 'series:' + x.name, title: x.name, domain: 'audiobooks', genre: x.genre, year: Math.max(...books.map(b => b.year)), by: x.author, sub: x.author, books: x.books, ms: x.books.reduce((n, id) => n + bookMs(BOOKS.flatMap(a => a[2]).find(b => b[0] === id)[2]), 0) });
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
// a begun book: its own progress and time left, the chapter it is in, and the next chapter
const nextUp = [];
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
  if (chapters[k + 1]) nextUp.push(chapters[k + 1]);
});
// a begun episode, and the one after it in its show
Object.entries(BEGUN_EPISODES).forEach(([id, done]) => {
  const e = C.tracks.find(x => x.id === id), eps = C.tracks.filter(x => x.of === e.of), next = eps[eps.indexOf(e) + 1];
  fact(id, { progress: done, subtitle: [e.of, timeLeft(e.ms * (1 - done))], begun: true, leftMs: e.ms * (1 - done), resumeAt: 0, resumeMs: Math.round(e.ms * done) });
  if (next) nextUp.push(next);
});

const byId = id => [C.people, C.collections, C.tracks, C.series, C.playlists].flatMap(b => b.filter(x => x.id === id))[0];
// artwork for mock content (the fake backend has no images): an image reference 'mock:<id>' is two colours from the id.
// imageCss(ref) → a CSS background for any image reference (the web platform draws it); mockArt(id) → the gradient itself
export const mockArt = id => { let x = 0; for (const ch of String(id || '')) x = (x * 31 + ch.charCodeAt(0)) >>> 0; const h1 = x % 360, h2 = (h1 + 40 + (x >> 9) % 80) % 360; return 'linear-gradient(135deg, oklch(0.62 0.13 ' + h1 + '), oklch(0.42 0.11 ' + h2 + '))'; };
// a list of references: a cover of four cells, or the first one's picture where there are fewer
const art = x => String(x).startsWith('mock:') ? mockArt(String(x).slice(5)) : 'url("' + x + '")';
const CELLS = ['left top', 'right top', 'left bottom', 'right bottom'];
export const imageCss = x => Array.isArray(x) ? (x.length < 4 ? imageCss(x[0]) : CELLS.map((at, i) => art(x[i]) + ' ' + at + ' / 50% 50% no-repeat').join(', '))
  : !x ? 'transparent' : String(x).startsWith('mock:') ? art(x) : 'center / cover no-repeat ' + art(x);
// what a track says of itself: speech or not, what one of them is called, and who made it
const UNITS = { music: 'song', audiobooks: 'chapter', podcasts: 'episode' };
export const track = t => ({ id: t.id, title: t.title, subtitle: t.sub, image: 'mock:' + (t.domain === 'podcasts' ? t.id : t.of || t.id), durationMs: t.ms, source: 'audio:' + encodeURIComponent(t.id),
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
    const x = byId(id), n = hash(id), image = 'mock:' + id;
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
  music: { ...kinds({ people: 'search.kind.artists', collections: 'search.kind.albums', tracks: 'search.kind.songs', playlists: 'search.kind.playlists' }), genres: ['Pop', 'Rock', 'Jazz', 'Electronic', 'Folk', 'Hip-hop'], when: ['any', '2020s', '2010s', '2000s', 'older', 'range'], whenLabel: YEARS },
  audiobooks: { ...kinds({ people: 'library.kind.authors', collections: 'library.kind.books', tracks: 'library.kind.chapters', series: 'library.kind.series' }), genres: ['Fiction', 'Mystery', 'Science', 'History', 'Biography'], when: ['any', 'new', 'classic', 'range'], whenLabel: TIMES(['new', 'classic']) },
  podcasts: { ...kinds({ people: 'library.kind.hosts', collections: 'library.kind.shows', tracks: 'library.kind.episodes' }), genres: ['News', 'Comedy', 'Science', 'True crime', 'Culture'], when: ['any', 'week', 'month', 'range'], whenLabel: TIMES(['week', 'month']) }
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
  const o = { id: x.id, title: x.title, subtitle: x.said ? [...x.said, ...(isT ? [fmtMs(x.ms)] : [])] : x.sub + (isT ? ' · ' + fmtMs(x.ms) : ''), image: 'mock:' + x.id, domain: x.domain, year: x.year, shape: isP ? 'circle' : 'square', opens: isP ? { template: 'person' } : isC || isT && !here ? { template: 'collection' } : isE ? { template: 'episode' } : null, resumeAt: 0, resumeMs: 0 };
  if (here) o.track = track(x);
  if (here) o.tracks = [track(x)];   // what its menu, or its own page, plays and queues
  if (here) Object.assign(o, linksOf(x));
  if (isC) o.tracks = tracksOf(x).map(track);
  if (isP) { const songs = C.tracks.filter(t => t.by === x.id && !MISSING.has(t.id)); o.tracks = songs.map(track); o.collectionCount = C.collections.filter(c => c.by === x.id && listed(c)).length; o.trackCount = songs.length; }
  const it = { ...o, ...FACTS[x.id], ...standing(x.id) };
  return isC || isE || isT && !here ? { ...it, ...detailOf(x, it) } : it;
}
const cover = ids => ids.length < 4 ? 'mock:' + ids[0] : ids.slice(0, 4).map(id => 'mock:' + id);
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
  if (C.playlists.includes(c)) return c.songs.map(byId).map(t => ({ ...toItem(t), movable: true, image: 'mock:' + t.of, subtitle: toData(toItem(byId(t.by))).title + ' · ' + fmtMs(t.ms) }));
  if (C.series.includes(c)) return c.books.map(collection).map((b, i) => {
    const it = toItem(b), tail = it.done ? note('item.finished') : it.begun ? timeLeft(it.leftMs) : lengthOf(bookMs(BOOKS.flatMap(a => a[2]).find(x => x[0] === b.id)[2]));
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
// Browse's top. Jump back in: what was last listened to, a small tile each (book or episode begun, album left part way)
const JUMP = ['The Glass Orchard', 'Why we dream · Curious Minds', 'Blue Hours', 'Running Uphill', 'Monday briefing · The Daily Brief', 'Empires of Ice'];
const jumpTile = x => {
  const i = toItem(x);
  return { ...i, subtitle: x.domain === 'music' ? note('item.tracksLeft', { count: 3 }) : timeLeft(i.leftMs) };   // no kind: a tile has no room
};
const TOP = [
  { id: 'jumpBack', layout: 'tiles', heading: 'browse.jumpBack', pick: () => JUMP.map(byId), limit: 4, item: jumpTile },
  { id: 'upNext', layout: 'detailed', heading: 'browse.upNext', pick: () => nextUp, limit: 10, item: x => ({ ...toItem(x), subtitle: x.of, opens: x.domain === 'podcasts' ? { template: 'episode' } : null }) }
];
// those of the chip's kind; a row left with nothing is left out
const topShelves = f => TOP.map(s => ({ s, xs: s.pick().filter(x => !f || f === 'all' || x.domain === f).slice(0, s.limit) })).filter(t => t.xs.length)
  .map(({ s, xs }) => ({ id: s.id, title: note(s.heading), subtitle: '', domain: f || 'all', layout: s.layout, entries: xs.map(s.item), opens: null }));
// shelves (Browse carousels): each opens the shelf template with its full list
const SHELVES = [
  { id: 'Artists to know', heading: 'shelf.artistsToKnow', domain: 'music', pick: () => C.people.filter(x => x.domain === 'music') },
  { id: 'New music', heading: 'shelf.newMusic', domain: 'music', pick: () => C.collections.filter(x => x.domain === 'music').sort((a, b) => b.year - a.year) },
  { id: 'Popular audiobooks', heading: 'shelf.popularAudiobooks', domain: 'audiobooks', pick: () => C.collections.filter(x => x.domain === 'audiobooks') },
  { id: 'Authors', heading: 'shelf.authors', domain: 'audiobooks', pick: () => C.people.filter(x => x.domain === 'audiobooks') },
  { id: 'Podcasts to try', heading: 'shelf.podcastsToTry', domain: 'podcasts', pick: () => C.collections.filter(x => x.domain === 'podcasts') },
  { id: 'Fresh episodes', heading: 'shelf.freshEpisodes', domain: 'podcasts', pick: () => C.tracks.filter(x => x.domain === 'podcasts' && x.fresh === 'week') },
  { id: 'Jazz & folk', heading: 'shelf.jazzFolk', domain: 'music', pick: () => C.collections.filter(x => x.genre === 'Jazz' || x.genre === 'Folk') }
];
const sorted = (xs, sort) => sort === 'new' ? [...xs].sort((a, b) => (b.year || 0) - (a.year || 0)) : xs;
// title and subtitle (what the shelf holds, e.g. '8 artists') in the app's words
const bucketOf = x => C.people.includes(x) ? 'people' : C.collections.includes(x) ? 'collections' : 'tracks';
const COUNTS = { music: { people: 'count.artists', collections: 'count.albums' }, audiobooks: { people: 'count.authors', collections: 'count.books' }, podcasts: { collections: 'count.shows', tracks: 'count.episodes' } };
const shelfItem = (s, sort) => { const xs = sorted(s.pick().filter(listed), sort); return { id: s.id, title: note(s.heading), subtitle: xs.length ? note(COUNTS[s.domain][bucketOf(xs[0])], { count: xs.length }) : '', domain: s.domain, entries: xs.slice(0, 10).map(toItem), opens: { template: 'shelfPage' } }; };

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
  'content:browse': p => [...topShelves(p.f), ...SHELVES.filter(s => !p.f || p.f === 'all' || s.domain === p.f).map(s => shelfItem(s, p.sort))],
  shelf: p => { const s = SHELVES.find(x => x.id === p.id); if (!s) return []; let xs = sorted(s.pick().filter(listed), p.sort); if (Array.isArray(p.genre) && p.genre.length) xs = xs.filter(x => p.genre.includes(x.genre)); return xs.map(toItem); },
  'options:shelf.genre': p => { const s = SHELVES.find(x => x.id === p.id); return s ? [...new Set(s.pick().map(x => x.genre))].map(g => ({ value: g, label: g })) : []; },
  'options:person.when': p => { const x = byId(p.id); if (!x) return []; const ys = [...new Set(C.collections.filter(c => c.by === x.id && listed(c)).map(c => decade(c.year)))]; return [{ value: 'any', label: ref(x.domain === 'music' ? 'when.anyYear' : 'when.anyTime') }, ...ys.map(y => ({ value: y, label: whenWord(y) }))]; },
  collection: p => { const c = byId(p.id); return c ? rowsOf(c, p.order) : []; },
  episode: p => { const e = byId(p.id); return e ? C.tracks.filter(t => t.of === e.of && t.id !== e.id).slice(0, 5).map(episodeRow) : []; },
  person: p => { const x = byId(p.id); if (!x) return []; if (p.section === 'related') return C.people.filter(y => y.domain === x.domain && y.id !== x.id).slice(0, 6).map(toItem); let xs = (p.section === 'tracks' ? C.tracks : C.collections).filter(y => y.by === x.id && listed(y)); if (p.when && p.when !== 'any') xs = xs.filter(y => decade(y.year) === p.when); xs = p.sort === 'name' ? [...xs].sort((a, b) => a.title.localeCompare(b.title)) : [...xs].sort((a, b) => (b.year || 0) - (a.year || 0)); return xs.map(y => x.domain !== 'music' ? toItem(y) : { ...toItem(y), subtitle: C.tracks.includes(y) ? byId(y.of).title + ' · ' + fmtMs(y.ms) : String(y.year) }); },   // whose they are goes without saying here
  'options:person.section': p => { const x = byId(p.id), D = DOMAIN[(x && x.domain) || 'music']; return [{ value: 'collections', label: D.collections }, { value: 'tracks', label: D.tracks }, { value: 'related', label: ref('person.similar') }]; },
  'content:library': (p, id) => {
    if (p.tab === 'requests') return requests(p.from, p.everyone);
    const d = p.tab || 'music', kind = p.kind || 'collections';
    let xs = (C[kind] || []).filter(x => x.domain === d && !absent(x.id) && (p.everyone || !byOthers(x.id)));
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
    const found = q ? pool.map(t => [t, rankOf(t, '', q)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]).map(x => x[0]) : kind === 'all' ? ['Velvet Arcade', 'Blue Hours', 'The Glass Orchard', 'Curious Minds', 'Maren Holt'] : popular(kind).map(x => x.title);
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
const WORDLESS = new Set(['Tidal', 'Rain on Brass', 'Lowlight']);
function lyricsOf(t) {
  if (WORDLESS.has(t.title)) return [];
  const n = hash(t.id), ms = t.durationMs || 200000, intro = Math.min(8000, ms / 10), each = (ms - intro) / 21;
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
  ...i, subtitle: i.subtitle ?? null, image: i.image ?? null, shape: i.shape || 'square', current: !!i.current,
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
  return { config, data, fixtures };
}
