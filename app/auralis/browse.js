// The data handshake of Browse: Auralis's answers in, our shelves out. Nothing here is made up: a shelf is one of Auralis's rows
// (HomeRowId), in the order Auralis gives them, and a card says only what Auralis says of it.
// browseRows({ home, feed, shelves, top, books, podcasts }, kind) → [{ id, heading, layout, all, mixed, cards: [{ ref, kind, title, sub, art, progress, status }] }]
//   home GET /api/feed/home · feed GET /api/feed · shelves GET /api/feed/shelves · top GET /api/feed/top · books, podcasts GET /api/library/{medium}
//   ref: a MediaRef (it is here, or streams) or a RequestRef (it can be asked for) · all: it opens as a page of its own · mixed: it holds more than one kind, so each says which it is · a featured card has description and reason too

const text = (id, args) => ({ text: id, ...(args ? { args } : {}) });
const DOMAINS = { album: 'music', song: 'music', book: 'audiobooks', show: 'podcasts', episode: 'podcasts' };
export const domainOf = card => DOMAINS[card.kind];

const plain = x => ({ ref: x.ref, kind: x.kind, title: x.title, sub: x.sub, art: x.art, progress: x.progress, status: x.availability ? x.availability.status || null : null });
const song = x => ({ ref: x.ref, kind: 'song', title: x.title, sub: x.artists.join(', '), art: x.art, progress: null, status: null });
const found = (kind, sub) => x => ({ ref: x.item || x.ref, kind, title: x.title, sub: x[sub] ?? null, art: x.art, progress: null, status: x.status || null });
const album = found('album', 'artist'), book = found('book', 'author'), show = found('show', 'host');
const why = b => text(b.heard ? 'shelf.because' : 'shelf.like', { title: b.title });
const length = seconds => { const m = Math.max(1, Math.round(seconds / 60)); return m < 60 ? text('length.minutes', { minutes: m }) : text('length.hours', { hours: Math.floor(m / 60), minutes: m % 60 }); };
// a book to look at closer: with its facts, what it is about and why it is here
const feature = x => ({ ...book(x), sub: [x.author, x.year && String(x.year), length(x.duration)].filter(Boolean), description: x.description, reason: why(x.because) });
const cardsOf = s => [...s.songs.map(song), ...s.albums.map(album), ...s.books.map(book), ...s.shows.map(show)];

const shelf = (id, heading) => A => A.shelves.shelves.filter(s => s.id === id).map(s => ({ id, heading: text(heading), cards: cardsOf(s), all: true }));
const own = (id, list, heading) => A => [{ id, heading: text(heading), cards: A[list].items.map(plain), all: true }];
// each of Auralis's rows, as the shelves it becomes
export const ROWS = {
  quickPlay: A => [{ id: 'quickPlay', heading: text('browse.jumpBack'), layout: 'tiles', cards: A.home.quick.map(plain) }],
  // begun and not finished, but what is in Jump back in already
  continue: A => {
    const there = new Set(A.home.quick.map(x => JSON.stringify(x.ref)));
    return [{ id: 'continue', heading: text('browse.continue'), cards: [...A.books.items, ...A.podcasts.items].filter(x => x.progress > 0 && x.progress < 1 && !there.has(JSON.stringify(x.ref))).map(plain) }];
  },
  forgotten: A => [{ id: 'forgotten', heading: text('shelf.forgotten'), cards: A.home.forgotten.map(plain), all: true }],
  'quick-picks': shelf('quick-picks', 'shelf.quickPicks'),
  features1: A => features(A, 1), features2: A => features(A, 2), features3: A => features(A, 3),
  // a shelf for one thing listened to: a song's here, a book's and a show's with their own kind
  because: A => because(A, s => s.songs.length),
  topSongs: A => [{ id: 'topSongs', heading: text('shelf.topSongs'), cards: A.top.songs.filter(x => x.ref).map(song), all: true }],
  albums: shelf('albums', 'shelf.albumsForYou'),
  topAlbums: A => [{ id: 'topAlbums', heading: text('shelf.topAlbums'), cards: A.top.albums.filter(x => x.ref).map(x => ({ ref: x.ref, kind: 'album', title: x.title, sub: x.artist, art: x.art, progress: null, status: null })), all: true }],
  upNext: A => A.feed.shelves.filter(s => s.id === 'up-next').map(s => ({ id: 'upNext', heading: text('browse.upNext'), cards: s.items.map(plain) })),
  ownBooks: own('ownBooks', 'books', 'shelf.ownBooks'),
  ownShows: own('ownShows', 'podcasts', 'shelf.ownShows'),
  books: A => [...shelf('books', 'shelf.moreBooks')(A), ...because(A, s => s.books.length)],
  podcasts: A => [...shelf('podcasts', 'shelf.podcastsForYou')(A), ...because(A, s => s.shows.length)],
  lucky: shelf('lucky', 'shelf.lucky')
};
// two of the featured books each
const features = (A, k) => [{ id: 'features' + k, heading: text('shelf.booksForYou'), layout: 'features', cards: A.shelves.features.slice(2 * k - 2, 2 * k).map(feature) }];
const because = (A, of) => A.shelves.shelves.filter(s => s.id === 'because' && of(s)).map(s => ({ id: 'because:' + s.because.title, heading: why(s.because), cards: cardsOf(s), all: true }));
// and those that are not drawn, with why. A row of Auralis's that is in neither list fails the rules
export const NOT_DRAWN = {
  pinned: 'nothing can be pinned here',
  added: 'the library’s answer does not say when something was added'
};
export function browseRows(A, kind) {
  const all = !kind || kind === 'all';
  return A.shelves.rows.flatMap(id => ROWS[id] ? ROWS[id](A) : [])
    .map(r => ({ layout: 'row', all: false, ...r, cards: r.cards.filter(c => all || domainOf(c) === kind) })).filter(r => r.cards.length)
    .map(r => ({ ...r, mixed: new Set(r.cards.map(c => c.kind)).size > 1 }))
    .map(r => r.cards.every(c => c.kind === 'song') ? { ...r, layout: 'rows' } : r);   // songs alone are rows, never a carousel (Sofia)
}
